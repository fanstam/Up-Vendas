import crypto from 'crypto';
import { Router } from 'express';
import { type AuthenticatedRequest, hashPassword, requireAuth, requireReseller } from '../auth.js';
import {
  FULL_PERMISSIONS,
  db,
  defaultNicheForSegment,
  ensureCompanyInternalNotesColumn,
  ensureCompanyLogoColumn,
  ensureCompanyResellerColumn,
  ensureResellerCreditsSchema,
  logAudit,
  mapPlanRow,
  mapResellerCommissionRow,
  mapResellerCreditOrderRow,
  mapResellerCreditPackageRow,
  mapResellerCreditTransactionRow,
  mapResellerRow,
} from '../db.js';
import { createRateLimiter } from '../middleware/security.js';
import { createResellerPixPayment, MercadoPagoError } from '../services/mercadoPagoService.js';
import { settleResellerCreditPayment } from '../services/resellerCreditOrders.js';
import {
  type BusinessSegment,
  DEFAULT_SIDEBAR_ORDER,
  RESELLER_CREDIT_PLANS,
  type ResellerCreditPlanSlug,
  SEGMENT_LABELS,
  resolveResellerCreditPlan,
} from '../../src/types/pos.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { isValidEmail, safeLogError, safeLogWarn } from '../utils/safeLog.js';

const pixCheckoutLimiter = createRateLimiter({
  name: 'reseller_pix_checkout',
  windowMs: 60_000,
  maxRequests: 15,
});

const createCompanyLimiter = createRateLimiter({
  name: 'reseller_create_company',
  windowMs: 60_000,
  maxRequests: 15,
});

const VALID_SEGMENTS = new Set<BusinessSegment>(Object.keys(SEGMENT_LABELS) as BusinessSegment[]);

const CREDIT_PLAN_TO_DB_PLAN_ID: Record<ResellerCreditPlanSlug, string> = {
  essencial: 'plan_essencial',
  pro: 'plan_profissional',
  completo: 'plan_enterprise',
};

function defaultCategoriesForSegment(
  segment: BusinessSegment
): Array<{ name: string; type: 'product' | 'service'; color: string }> {
  switch (segment) {
    case 'supermercado':
    case 'mercadinho':
      return [
        { name: 'Mercearia', type: 'product', color: '#0f766e' },
        { name: 'Bebidas', type: 'product', color: '#0284c7' },
        { name: 'Hortifruti', type: 'product', color: '#16a34a' },
      ];
    case 'hortifruti':
      return [
        { name: 'Frutas', type: 'product', color: '#16a34a' },
        { name: 'Verduras e Legumes', type: 'product', color: '#15803d' },
        { name: 'Temperos', type: 'product', color: '#d97706' },
      ];
    case 'peixaria':
      return [
        { name: 'Peixes', type: 'product', color: '#0284c7' },
        { name: 'Frutos do Mar', type: 'product', color: '#0369a1' },
        { name: 'Congelados', type: 'product', color: '#475569' },
      ];
    case 'acougue':
    case 'casa_de_carnes':
      return [
        { name: 'Bovinos', type: 'product', color: '#dc2626' },
        { name: 'Suínos e Aves', type: 'product', color: '#d97706' },
        { name: 'Embutidos e Churrasco', type: 'product', color: '#7c3aed' },
      ];
    case 'farmacia':
    case 'drogaria':
      return [
        { name: 'Medicamentos', type: 'product', color: '#2563eb' },
        { name: 'Higiene e Beleza', type: 'product', color: '#0d9488' },
        { name: 'Serviços Farmacêuticos', type: 'service', color: '#7c3aed' },
      ];
    case 'otica':
      return [
        { name: 'Armações e Óculos', type: 'product', color: '#0f766e' },
        { name: 'Lentes', type: 'product', color: '#0284c7' },
        { name: 'Ajustes e Manutenção', type: 'service', color: '#7c3aed' },
      ];
    case 'suplementos':
      return [
        { name: 'Proteínas e Creatina', type: 'product', color: '#dc2626' },
        { name: 'Vitaminas', type: 'product', color: '#0d9488' },
        { name: 'Acessórios', type: 'product', color: '#475569' },
      ];
    case 'barbearia':
    case 'salao_beleza':
      return [
        { name: 'Cortes e Serviços', type: 'service', color: '#0f766e' },
        { name: 'Produtos de Beleza', type: 'product', color: '#db2777' },
        { name: 'Pacotes', type: 'service', color: '#7c3aed' },
      ];
    case 'cosmeticos':
    case 'perfumaria':
      return [
        { name: 'Maquiagem', type: 'product', color: '#db2777' },
        { name: 'Perfumes', type: 'product', color: '#7c3aed' },
        { name: 'Cuidados Pessoais', type: 'product', color: '#0d9488' },
      ];
    case 'vestuario':
      return [
        { name: 'Moda Feminina', type: 'product', color: '#db2777' },
        { name: 'Moda Masculina', type: 'product', color: '#1d4ed8' },
        { name: 'Acessórios', type: 'product', color: '#0f766e' },
      ];
    case 'calcados':
      return [
        { name: 'Calçados Femininos', type: 'product', color: '#db2777' },
        { name: 'Calçados Masculinos', type: 'product', color: '#1d4ed8' },
        { name: 'Calçados Infantis', type: 'product', color: '#0f766e' },
      ];
    case 'bijuterias':
      return [
        { name: 'Brincos e Colares', type: 'product', color: '#db2777' },
        { name: 'Pulseiras e Anéis', type: 'product', color: '#d97706' },
        { name: 'Acessórios', type: 'product', color: '#0f766e' },
      ];
    case 'acaiteria':
      return [
        { name: 'Açaí', type: 'product', color: '#7c3aed' },
        { name: 'Adicionais', type: 'product', color: '#db2777' },
        { name: 'Sorvetes', type: 'product', color: '#0284c7' },
        { name: 'Bebidas', type: 'product', color: '#0f766e' },
      ];
    case 'sorveteria':
      return [
        { name: 'Sorvetes e Picolés', type: 'product', color: '#0284c7' },
        { name: 'Açaí', type: 'product', color: '#7c3aed' },
        { name: 'Milk-shakes', type: 'product', color: '#db2777' },
        { name: 'Bebidas', type: 'product', color: '#0f766e' },
      ];
    case 'restaurante':
    case 'lanchonete':
    case 'hamburgueria':
    case 'pizzaria':
    case 'marmitaria':
      return [
        { name: 'Pratos e Lanches', type: 'product', color: '#d97706' },
        { name: 'Bebidas', type: 'product', color: '#0284c7' },
        { name: 'Taxas e Serviços', type: 'service', color: '#475569' },
      ];
    case 'bar':
    case 'adega':
    case 'distribuidora_bebidas':
      return [
        { name: 'Cervejas e Bebidas', type: 'product', color: '#d97706' },
        { name: 'Destilados e Vinhos', type: 'product', color: '#7c3aed' },
        { name: 'Gelo e Conveniência', type: 'product', color: '#0284c7' },
      ];
    case 'padaria':
      return [
        { name: 'Pães', type: 'product', color: '#d97706' },
        { name: 'Bolos e Confeitaria', type: 'product', color: '#db2777' },
        { name: 'Salgados', type: 'product', color: '#ea580c' },
        { name: 'Bebidas', type: 'product', color: '#0284c7' },
      ];
    case 'confeitaria':
    case 'doceria':
      return [
        { name: 'Bolos', type: 'product', color: '#db2777' },
        { name: 'Doces', type: 'product', color: '#d97706' },
        { name: 'Tortas', type: 'product', color: '#ea580c' },
        { name: 'Bebidas', type: 'product', color: '#0284c7' },
      ];
    case 'cafeteria':
      return [
        { name: 'Cafés e Bebidas', type: 'product', color: '#92400e' },
        { name: 'Salgados', type: 'product', color: '#ea580c' },
        { name: 'Doces e Bolos', type: 'product', color: '#db2777' },
      ];
    case 'lava_jato':
    case 'estetica_automotiva':
      return [
        { name: 'Lavagens', type: 'service', color: '#0284c7' },
        { name: 'Higienização e Polimento', type: 'service', color: '#0f766e' },
        { name: 'Produtos Automotivos', type: 'product', color: '#475569' },
      ];
    case 'oficina_mecanica':
    case 'borracharia':
      return [
        { name: 'Serviços Mecânicos', type: 'service', color: '#0f766e' },
        { name: 'Peças', type: 'product', color: '#475569' },
        { name: 'Óleos e Pneus', type: 'product', color: '#d97706' },
      ];
    case 'autopecas':
      return [
        { name: 'Peças', type: 'product', color: '#475569' },
        { name: 'Óleos e Fluidos', type: 'product', color: '#d97706' },
        { name: 'Acessórios Automotivos', type: 'product', color: '#0284c7' },
      ];
    case 'eletronicos':
    case 'loja_celulares':
    case 'informatica':
      return [
        { name: 'Smartphones e Tablets', type: 'product', color: '#2563eb' },
        { name: 'Acessórios e Cabos', type: 'product', color: '#0f766e' },
        { name: 'Eletrônicos', type: 'product', color: '#475569' },
      ];
    case 'assistencia_tecnica':
      return [
        { name: 'Assistência Técnica', type: 'service', color: '#7c3aed' },
        { name: 'Peças e Componentes', type: 'product', color: '#2563eb' },
        { name: 'Acessórios', type: 'product', color: '#0f766e' },
      ];
    case 'pet_shop':
    case 'agropecuaria':
      return [
        { name: 'Rações e Nutrição', type: 'product', color: '#d97706' },
        { name: 'Higiene e Acessórios', type: 'product', color: '#0d9488' },
        { name: 'Banho e Tosa', type: 'service', color: '#7c3aed' },
      ];
    case 'material_construcao':
    case 'ferragens':
      return [
        { name: 'Materiais Básicos', type: 'product', color: '#475569' },
        { name: 'Ferramentas', type: 'product', color: '#d97706' },
        { name: 'Elétrica e Hidráulica', type: 'product', color: '#0284c7' },
      ];
    case 'floricultura':
      return [
        { name: 'Flores e Plantas', type: 'product', color: '#16a34a' },
        { name: 'Arranjos e Buquês', type: 'product', color: '#db2777' },
        { name: 'Vasos e Presentes', type: 'product', color: '#d97706' },
      ];
    case 'papelaria':
      return [
        { name: 'Material Escolar', type: 'product', color: '#0284c7' },
        { name: 'Escritório', type: 'product', color: '#475569' },
        { name: 'Impressões e Serviços', type: 'service', color: '#7c3aed' },
      ];
    case 'grafica':
      return [
        { name: 'Impressões e Banners', type: 'service', color: '#0284c7' },
        { name: 'Brindes e Papelaria', type: 'product', color: '#db2777' },
        { name: 'Artes Gráficas', type: 'service', color: '#7c3aed' },
      ];
    case 'tabacaria':
      return [
        { name: 'Essências e Cigarros', type: 'product', color: '#475569' },
        { name: 'Acessórios', type: 'product', color: '#d97706' },
        { name: 'Bebidas', type: 'product', color: '#0284c7' },
      ];
    case 'lavanderia':
      return [
        { name: 'Lavagem de Roupas', type: 'service', color: '#0284c7' },
        { name: 'Passadoria', type: 'service', color: '#0f766e' },
        { name: 'Produtos', type: 'product', color: '#475569' },
      ];
    case 'servicos':
      return [
        { name: 'Serviços Especializados', type: 'service', color: '#0f766e' },
        { name: 'Materiais e Insumos', type: 'product', color: '#475569' },
      ];
    default:
      return [
        { name: 'Geral', type: 'product', color: '#0f766e' },
        { name: 'Utilidades', type: 'product', color: '#0284c7' },
        { name: 'Serviços', type: 'service', color: '#7c3aed' },
      ];
  }
}

export const resellerRouter = Router();
resellerRouter.use(requireAuth, requireReseller);

class ResellerRenewError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

resellerRouter.get(
  '/dashboard',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const reseller = req.reseller!;
    await ensureCompanyResellerColumn();
    await ensureResellerCreditsSchema();

    const [companyRows, commissionRows, packageRows, txRows] = await Promise.all([
      db.all<Record<string, unknown>>(
        `SELECT c.id, c.trade_name, c.name, c.segment, c.status,
                c.subscription_status, c.subscription_expires_at, c.created_at,
                c.credit_plan, c.created_by_reseller_id,
                p.name as plan_name
         FROM companies c
         LEFT JOIN plans p ON c.plan_id = p.id
         WHERE c.reseller_id = ?
         ORDER BY c.created_at DESC`,
        reseller.id
      ),
      db.all<Record<string, unknown>>(
        `SELECT rc.*, c.trade_name as company_name
         FROM reseller_commissions rc
         LEFT JOIN companies c ON rc.company_id = c.id
         WHERE rc.reseller_id = ?
         ORDER BY rc.competencia DESC, rc.created_at DESC`,
        reseller.id
      ),
      db.all<Record<string, unknown>>(
        `SELECT * FROM reseller_credit_packages
         WHERE active = 1
         ORDER BY sort_order ASC, credits ASC`
      ),
      db.all<Record<string, unknown>>(
        `SELECT t.*, c.trade_name as company_name, p.name as package_name
         FROM reseller_credit_transactions t
         LEFT JOIN companies c ON t.company_id = c.id
         LEFT JOIN reseller_credit_packages p ON t.package_id = p.id
         WHERE t.reseller_id = ?
         ORDER BY t.created_at DESC
         LIMIT 100`,
        reseller.id
      ),
    ]);

    const commissions = commissionRows.map(mapResellerCommissionRow);
    const activeCompanies = companyRows.filter((r) => String(r.status || '') === 'active').length;
    const pendingTotal = commissions
      .filter((c) => c.status === 'pendente')
      .reduce((acc, c) => acc + c.valor_comissao, 0);
    const paidTotal = commissions
      .filter((c) => c.status === 'pago')
      .reduce((acc, c) => acc + c.valor_comissao, 0);

    res.json({
      reseller,
      summary: {
        total_companies: companyRows.length,
        active_companies: activeCompanies,
        pending_commission_total: Number(pendingTotal.toFixed(2)),
        paid_commission_total: Number(paidTotal.toFixed(2)),
        credit_balance: reseller.credit_balance,
      },
      companies: companyRows.map((row) => {
        const planDef = resolveResellerCreditPlan(row.credit_plan ? String(row.credit_plan) : null);
        return {
          id: String(row.id),
          trade_name: String(row.trade_name || ''),
          name: String(row.name || ''),
          segment: String(row.segment || 'variedades'),
          status: String(row.status || 'active'),
          plan_name: row.plan_name ? String(row.plan_name) : '',
          credit_plan: planDef.slug,
          credit_cost: planDef.credit_cost,
          subscription_status: String(row.subscription_status || 'active'),
          subscription_expires_at: row.subscription_expires_at ? String(row.subscription_expires_at) : null,
          created_by_reseller_id: row.created_by_reseller_id ? String(row.created_by_reseller_id) : null,
          created_at: String(row.created_at),
        };
      }),
      commissions,
      credit_plans: RESELLER_CREDIT_PLANS,
      credit_packages: packageRows.map(mapResellerCreditPackageRow),
      credit_transactions: txRows.map(mapResellerCreditTransactionRow),
    });
  })
);

resellerRouter.patch(
  '/pix',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const reseller = req.reseller!;
    const pix_key =
      typeof req.body?.pix_key === 'string' ? req.body.pix_key.trim().slice(0, 160) : reseller.pix_key;
    const pix_holder_name =
      typeof req.body?.pix_holder_name === 'string'
        ? req.body.pix_holder_name.trim().slice(0, 120)
        : reseller.pix_holder_name;
    const phone =
      typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 40) : reseller.phone;

    const now = new Date().toISOString();
    await db.run(
      `UPDATE resellers
       SET pix_key = ?, pix_holder_name = ?, phone = ?, updated_at = ?
       WHERE id = ?`,
      pix_key,
      pix_holder_name,
      phone,
      now,
      reseller.id
    );

    await logAudit(
      null,
      `${reseller.name} (${reseller.email})`,
      'reseller',
      'Dados PIX do Revendedor Atualizados',
      `Revendedor "${reseller.name}" atualizou seus dados de repasse PIX.`
    );

    const updated = await db.get<Record<string, unknown>>(
      'SELECT * FROM resellers WHERE id = ?',
      reseller.id
    );
    res.json({ reseller: mapResellerRow(updated!) });
  })
);

resellerRouter.post(
  '/companies',
  createCompanyLimiter,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const reseller = req.reseller!;
    // SECURITY: Always force reseller_id from authenticated session — ignore any body reseller_id.
    const forcedResellerId = reseller.id;

    const tradeName = typeof req.body?.trade_name === 'string' ? req.body.trade_name.trim().slice(0, 120) : '';
    if (tradeName.length < 2) {
      res.status(400).json({ error: 'Informe o nome da empresa (mínimo 2 caracteres).' });
      return;
    }

    const rawSegment = typeof req.body?.segment === 'string' ? req.body.segment.trim() : 'variedades';
    if (!VALID_SEGMENTS.has(rawSegment as BusinessSegment)) {
      res.status(400).json({ error: 'Selecione um segmento válido.' });
      return;
    }
    const segment = rawSegment as BusinessSegment;

    const rawCreditPlan =
      typeof req.body?.credit_plan === 'string' ? req.body.credit_plan.trim().toLowerCase() : 'essencial';
    const planDef = resolveResellerCreditPlan(rawCreditPlan);
    const dbPlanId = CREDIT_PLAN_TO_DB_PLAN_ID[planDef.slug];

    const ownerName =
      typeof req.body?.owner_name === 'string' && req.body.owner_name.trim().length > 0
        ? req.body.owner_name.trim().slice(0, 100)
        : '';
    if (ownerName.length < 2) {
      res.status(400).json({ error: 'Informe o nome do responsável pela loja (mínimo 2 caracteres).' });
      return;
    }

    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 160) : '';
    if (!email || !isValidEmail(email)) {
      res.status(400).json({ error: 'Informe um e-mail de acesso válido.' });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'A senha inicial deve ter entre 6 e 128 caracteres.' });
      return;
    }

    const activateNow = req.body?.activate_now === true;

    await ensureCompanyLogoColumn();
    await ensureCompanyInternalNotesColumn();
    await ensureCompanyResellerColumn();
    await ensureResellerCreditsSchema();

    const [existingUser, existingCompany, planRow] = await Promise.all([
      db.get<{ id: string }>('SELECT id FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1', email),
      db.get<{ id: string }>('SELECT id FROM companies WHERE LOWER(email) = LOWER(?) LIMIT 1', email),
      db.get<Record<string, unknown>>('SELECT * FROM plans WHERE id = ?', dbPlanId),
    ]);

    if (existingUser || existingCompany) {
      res.status(409).json({
        error: 'Já existe uma empresa ou usuário cadastrado com este e-mail de acesso.',
      });
      return;
    }

    if (!planRow) {
      res.status(400).json({ error: 'Plano selecionado não encontrado no sistema.' });
      return;
    }

    const plan = mapPlanRow(planRow);
    const companyId = `comp_${crypto.randomUUID().slice(0, 10)}`;
    const userId = `usr_${crypto.randomUUID().slice(0, 10)}`;
    const nowIso = new Date().toISOString();
    const { hash, salt } = hashPassword(password);
    const initials =
      tradeName
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w: string) => w[0]?.toUpperCase() || '')
        .join('') || 'UP';

    try {
      const result = await db.transaction(async (tx) => {
        const freshReseller = await tx.get<Record<string, unknown>>(
          'SELECT * FROM resellers WHERE id = ?',
          forcedResellerId
        );
        if (!freshReseller) {
          throw new ResellerRenewError(404, 'Revendedor não encontrado.');
        }
        if (String(freshReseller.status || '') === 'bloqueado') {
          throw new ResellerRenewError(403, 'Conta de revendedor bloqueada. Entre em contato com o suporte.');
        }

        const cost = planDef.credit_cost;
        let subscriptionStatus: 'active' | 'pending' = 'pending';
        let subscriptionExpiresAt: string | null = null;
        let txId: string | null = null;

        if (activateNow) {
          const debitResult = await tx.run(
            `UPDATE resellers
             SET credit_balance = credit_balance - ?, updated_at = ?
             WHERE id = ? AND status != 'bloqueado' AND credit_balance >= ?`,
            cost,
            nowIso,
            forcedResellerId,
            cost
          );
          if (!debitResult.changes) {
            const currentBalance = Math.max(0, Math.trunc(Number(freshReseller.credit_balance ?? 0)));
            throw new ResellerRenewError(
              400,
              `Saldo de créditos insuficiente para ativar agora. Necessário: ${cost} crédito(s) (${planDef.label}). Saldo atual: ${currentBalance} crédito(s).`
            );
          }
          subscriptionStatus = 'active';
          subscriptionExpiresAt = new Date(Date.now() + 30 * 86400_000).toISOString();
          txId = `rctx_${crypto.randomUUID().slice(0, 12)}`;
        }

        await tx.run(
          `INSERT INTO companies (
            id, name, trade_name, document, segment, email, phone, address, status, plan_id,
            subscription_status, subscription_expires_at,
            max_users, max_products, features_json, theme_color, logo_initials, logo_url,
            payment_methods_json, receipt_footer, sidebar_order_json, niche_settings_json,
            internal_notes, reseller_id, created_by_reseller_id, credit_plan, last_access_at, created_at
          ) VALUES (?, ?, ?, '', ?, ?, '', '', 'active', ?, ?, ?, ?, ?, ?, '#0F766E', ?, '', ?, ?, ?, ?, '', ?, ?, ?, NULL, ?)`,
          companyId,
          tradeName,
          tradeName,
          segment,
          email,
          plan.id,
          subscriptionStatus,
          subscriptionExpiresAt,
          plan.max_users,
          plan.max_products,
          JSON.stringify(plan.default_features),
          initials,
          JSON.stringify(['Dinheiro', 'PIX', 'Cartão de Crédito', 'Cartão de Débito']),
          `${tradeName} · Obrigado pela preferência!`,
          JSON.stringify(DEFAULT_SIDEBAR_ORDER),
          JSON.stringify(defaultNicheForSegment(segment)),
          forcedResellerId,
          forcedResellerId,
          planDef.slug,
          nowIso
        );

        await tx.run(
          `INSERT INTO users (
            id, company_id, name, username, password_hash, password_salt, role,
            permissions_json, active, last_login_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'owner', ?, 1, NULL, ?)`,
          userId,
          companyId,
          ownerName,
          email,
          hash,
          salt,
          JSON.stringify(FULL_PERMISSIONS),
          nowIso
        );

        const defaultCats = defaultCategoriesForSegment(segment);
        for (const cat of defaultCats) {
          await tx.run(
            'INSERT INTO categories (id, company_id, name, type, color) VALUES (?, ?, ?, ?, ?)',
            `cat_${crypto.randomUUID().slice(0, 8)}`,
            companyId,
            cat.name,
            cat.type,
            cat.color
          );
        }

        let createdTxRow: Record<string, unknown> | undefined;
        if (activateNow && txId) {
          const description = `Ativação inicial +30 dias · ${tradeName} (Plano ${planDef.label}: ${cost} crédito${cost > 1 ? 's' : ''})`;
          await tx.run(
            `INSERT INTO reseller_credit_transactions (
               id, reseller_id, company_id, package_id, type, amount, amount_paid, description, created_at
             ) VALUES (?, ?, ?, NULL, 'consumo', ?, NULL, ?, ?)`,
            txId,
            forcedResellerId,
            companyId,
            -cost,
            description,
            nowIso
          );
          createdTxRow = await tx.get<Record<string, unknown>>(
            `SELECT t.*, c.trade_name as company_name, p.name as package_name
             FROM reseller_credit_transactions t
             LEFT JOIN companies c ON t.company_id = c.id
             LEFT JOIN reseller_credit_packages p ON t.package_id = p.id
             WHERE t.id = ?`,
            txId
          );
        }

        await logAudit(
          companyId,
          `${reseller.name} (${reseller.email})`,
          'reseller',
          'Empresa Cadastrada pelo Revendedor',
          `Revendedor "${reseller.name}" cadastrou "${tradeName}" (${SEGMENT_LABELS[segment]}) no plano ${planDef.label} com usuário ${email} · status: ${
            activateNow ? `ativo por +30 dias (-${cost} cr)` : 'pendente de ativação'
          }.`,
          tx
        );

        const updatedResellerRow = await tx.get<Record<string, unknown>>(
          'SELECT * FROM resellers WHERE id = ?',
          forcedResellerId
        );

        return {
          reseller: mapResellerRow(updatedResellerRow!),
          company: {
            id: companyId,
            trade_name: tradeName,
            name: tradeName,
            segment,
            status: 'active',
            plan_name: plan.name,
            credit_plan: planDef.slug,
            credit_cost: planDef.credit_cost,
            subscription_status: subscriptionStatus,
            subscription_expires_at: subscriptionExpiresAt,
            created_by_reseller_id: forcedResellerId,
            created_at: nowIso,
          },
          credentials: {
            trade_name: tradeName,
            owner_name: ownerName,
            email,
            password,
          },
          activated: activateNow,
          cost: activateNow ? cost : 0,
          plan: planDef,
          ...(createdTxRow ? { transaction: mapResellerCreditTransactionRow(createdTxRow) } : {}),
        };
      });

      res.status(201).json(result);
    } catch (err) {
      if (err instanceof ResellerRenewError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      if (/UNIQUE constraint/i.test(msg)) {
        res.status(409).json({
          error: 'Já existe uma empresa ou usuário cadastrado com este e-mail de acesso.',
        });
        return;
      }
      safeLogError('RESELLER_CREATE_COMPANY_ERROR', err, { resellerId: forcedResellerId, email });
      throw err;
    }
  })
);

resellerRouter.post(
  '/companies/:companyId/renew',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const reseller = req.reseller!;
    const companyId = typeof req.params?.companyId === 'string' ? req.params.companyId.trim() : '';
    if (!companyId) {
      res.status(400).json({ error: 'Identificador da loja inválido.' });
      return;
    }

    await ensureCompanyResellerColumn();
    await ensureResellerCreditsSchema();

    try {
      const result = await db.transaction(async (tx) => {
        const freshReseller = await tx.get<Record<string, unknown>>(
          'SELECT * FROM resellers WHERE id = ?',
          reseller.id
        );
        if (!freshReseller) {
          throw new ResellerRenewError(404, 'Revendedor não encontrado.');
        }
        if (String(freshReseller.status || '') === 'bloqueado') {
          throw new ResellerRenewError(403, 'Conta de revendedor bloqueada. Entre em contato com o suporte.');
        }

        const companyRow = await tx.get<Record<string, unknown>>(
          `SELECT c.id, c.trade_name, c.name, c.segment, c.status, c.credit_plan,
                  c.subscription_status, c.subscription_expires_at, c.created_at,
                  p.name as plan_name
           FROM companies c
           LEFT JOIN plans p ON c.plan_id = p.id
           WHERE c.id = ? AND c.reseller_id = ?`,
          companyId,
          reseller.id
        );
        if (!companyRow) {
          throw new ResellerRenewError(404, 'Loja não encontrada ou não vinculada à sua carteira.');
        }

        const planDef = resolveResellerCreditPlan(
          companyRow.credit_plan ? String(companyRow.credit_plan) : null
        );
        const cost = planDef.credit_cost;
        const nowIso = new Date().toISOString();

        const debitResult = await tx.run(
          `UPDATE resellers
           SET credit_balance = credit_balance - ?, updated_at = ?
           WHERE id = ? AND status != 'bloqueado' AND credit_balance >= ?`,
          cost,
          nowIso,
          reseller.id,
          cost
        );
        if (!debitResult.changes) {
          const currentBalance = Math.max(0, Math.trunc(Number(freshReseller.credit_balance ?? 0)));
          throw new ResellerRenewError(
            400,
            `Saldo de créditos insuficiente. Necessário: ${cost} crédito(s) (${planDef.label}). Saldo atual: ${currentBalance} crédito(s).`
          );
        }

        const currentExpRaw = companyRow.subscription_expires_at
          ? String(companyRow.subscription_expires_at)
          : '';
        const currentExpMs = currentExpRaw ? Date.parse(currentExpRaw) : NaN;
        const baseMs = Number.isFinite(currentExpMs) && currentExpMs > Date.now() ? currentExpMs : Date.now();
        const newExpiresAt = new Date(baseMs + 30 * 86400_000).toISOString();

        await tx.run(
          `UPDATE companies
           SET status = 'active',
               subscription_status = 'active',
               subscription_expires_at = ?,
               subscription_synced_at = NULL
           WHERE id = ? AND reseller_id = ?`,
          newExpiresAt,
          companyId,
          reseller.id
        );

        const txId = `rctx_${crypto.randomUUID().slice(0, 12)}`;
        const tradeName = String(companyRow.trade_name || companyRow.name || companyId);
        const description = `Ativação/renovação +30 dias · ${tradeName} (Plano ${planDef.label}: ${cost} crédito${cost > 1 ? 's' : ''})`;

        await tx.run(
          `INSERT INTO reseller_credit_transactions (
             id, reseller_id, company_id, package_id, type, amount, amount_paid, description, created_at
           ) VALUES (?, ?, ?, NULL, 'consumo', ?, NULL, ?, ?)`,
          txId,
          reseller.id,
          companyId,
          -cost,
          description,
          nowIso
        );

        await logAudit(
          companyId,
          `${reseller.name} (${reseller.email})`,
          'reseller',
          'Renovação por Créditos (+30 dias)',
          `${description}. Nova validade: ${newExpiresAt}.`,
          tx
        );

        const updatedReseller = await tx.get<Record<string, unknown>>(
          'SELECT * FROM resellers WHERE id = ?',
          reseller.id
        );
        const createdTx = await tx.get<Record<string, unknown>>(
          `SELECT t.*, c.trade_name as company_name, p.name as package_name
           FROM reseller_credit_transactions t
           LEFT JOIN companies c ON t.company_id = c.id
           LEFT JOIN reseller_credit_packages p ON t.package_id = p.id
           WHERE t.id = ?`,
          txId
        );

        return {
          reseller: mapResellerRow(updatedReseller!),
          company: {
            id: String(companyRow.id),
            trade_name: String(companyRow.trade_name || ''),
            name: String(companyRow.name || ''),
            segment: String(companyRow.segment || 'variedades'),
            status: 'active',
            plan_name: companyRow.plan_name ? String(companyRow.plan_name) : '',
            credit_plan: planDef.slug,
            credit_cost: planDef.credit_cost,
            subscription_status: 'active',
            subscription_expires_at: newExpiresAt,
            created_at: String(companyRow.created_at),
          },
          transaction: mapResellerCreditTransactionRow(createdTx!),
          plan: planDef,
          cost,
        };
      });

      res.json(result);
    } catch (err) {
      if (err instanceof ResellerRenewError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      throw err;
    }
  })
);

resellerRouter.post(
  '/credits/checkout',
  pixCheckoutLimiter,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const reseller = req.reseller!;
    const packageId = typeof req.body?.package_id === 'string' ? req.body.package_id.trim() : '';
    if (!packageId) {
      res.status(400).json({ error: 'Selecione um pacote de créditos válido.' });
      return;
    }

    await ensureResellerCreditsSchema();

    const pkgRow = await db.get<Record<string, unknown>>(
      'SELECT * FROM reseller_credit_packages WHERE id = ? AND active = 1',
      packageId
    );
    if (!pkgRow) {
      res.status(404).json({ error: 'Pacote de créditos não encontrado ou inativo.' });
      return;
    }

    const pkg = mapResellerCreditPackageRow(pkgRow);
    if (pkg.credits < 1 || pkg.price_brl <= 0) {
      res.status(400).json({ error: 'Este pacote não está disponível para compra automática via PIX.' });
      return;
    }

    const orderId = `rcord_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const nowIso = new Date().toISOString();

    await db.run(
      `INSERT INTO reseller_credit_orders (
         id, reseller_id, package_id, credits_amount, amount_brl,
         mp_payment_id, status, qr_code, qr_code_base64, created_at, approved_at
       ) VALUES (?, ?, ?, ?, ?, NULL, 'pending', '', '', ?, NULL)`,
      orderId,
      reseller.id,
      pkg.id,
      pkg.credits,
      pkg.price_brl,
      nowIso
    );

    try {
      const mpPix = await createResellerPixPayment({
        orderId,
        resellerId: reseller.id,
        resellerName: reseller.name,
        resellerEmail: reseller.email,
        packageId: pkg.id,
        packageName: pkg.name,
        creditsAmount: pkg.credits,
        amountBrl: pkg.price_brl,
        req,
      });

      await db.run(
        `UPDATE reseller_credit_orders
         SET mp_payment_id = ?, qr_code = ?, qr_code_base64 = ?
         WHERE id = ?`,
        mpPix.mpPaymentId,
        mpPix.qrCode,
        mpPix.qrCodeBase64,
        orderId
      );

      const savedRow = await db.get<Record<string, unknown>>(
        `SELECT o.*, p.name as package_name
         FROM reseller_credit_orders o
         LEFT JOIN reseller_credit_packages p ON o.package_id = p.id
         WHERE o.id = ? AND o.reseller_id = ?`,
        orderId,
        reseller.id
      );
      const order = mapResellerCreditOrderRow(savedRow!);

      res.status(201).json({
        order_id: order.id,
        status: order.status,
        credits_amount: order.credits_amount,
        amount_brl: order.amount_brl,
        package_name: pkg.name,
        mp_payment_id: order.mp_payment_id,
        qr_code: order.qr_code,
        qr_code_base64: order.qr_code_base64,
        order,
      });
    } catch (err) {
      await db.run(
        `UPDATE reseller_credit_orders SET status = 'cancelled' WHERE id = ? AND status = 'pending'`,
        orderId
      );
      if (err instanceof MercadoPagoError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      safeLogError('RESELLER_PIX_CHECKOUT_ERROR', err, { orderId, resellerId: reseller.id });
      res.status(502).json({ error: 'Não foi possível gerar a cobrança PIX no Mercado Pago.' });
    }
  })
);

resellerRouter.get(
  '/credits/orders/:id',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const reseller = req.reseller!;
    const orderId = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
    if (!orderId) {
      res.status(400).json({ error: 'Identificador do pedido inválido.' });
      return;
    }

    await ensureResellerCreditsSchema();

    const row = await db.get<Record<string, unknown>>(
      `SELECT o.*, p.name as package_name
       FROM reseller_credit_orders o
       LEFT JOIN reseller_credit_packages p ON o.package_id = p.id
       WHERE o.id = ? AND o.reseller_id = ?`,
      orderId,
      reseller.id
    );
    if (!row) {
      res.status(404).json({ error: 'Pedido de créditos não encontrado.' });
      return;
    }

    let order = mapResellerCreditOrderRow(row);
    let creditBalance = reseller.credit_balance;
    let newlyApproved = false;
    let transaction: ReturnType<typeof mapResellerCreditTransactionRow> | undefined;

    // Best-effort sync with Mercado Pago while pending (helps when webhook is delayed or in local dev)
    if (order.status === 'pending' && order.mp_payment_id) {
      try {
        const settled = await settleResellerCreditPayment(order.mp_payment_id);
        if (settled.handled) {
          order = settled.order;
          creditBalance = settled.creditBalance;
          newlyApproved = settled.newlyApproved;
          transaction = settled.transaction;
        }
      } catch (err) {
        safeLogWarn('RESELLER_ORDER_SYNC_WARN', 'Não foi possível sincronizar status PIX agora; mantendo status atual.', {
          orderId: order.id,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    } else {
      const fresh = await db.get<{ credit_balance: number }>(
        'SELECT credit_balance FROM resellers WHERE id = ?',
        reseller.id
      );
      if (fresh) {
        creditBalance = Math.max(0, Math.trunc(Number(fresh.credit_balance ?? 0)));
      }
    }

    res.json({
      order,
      credit_balance: creditBalance,
      newly_approved: newlyApproved,
      ...(transaction ? { transaction } : {}),
    });
  })
);
