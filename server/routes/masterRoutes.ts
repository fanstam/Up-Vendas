import crypto from 'crypto';
import { Router } from 'express';
import type {
  BusinessSegment,
  FeatureFlags,
  PlatformTeamPermissions,
  PlatformTeamRole,
  ResellerBillingMode,
  ResellerCommissionStatus,
  ResellerCreditPlanSlug,
  ResellerCreditTxType,
  ResellerStatus,
  UserPermissions,
  UserRole,
} from '../../src/types/pos.js';
import {
  DEFAULT_SIDEBAR_ORDER,
  SEGMENT_LABELS,
  defaultPermissionsForTeamRole,
} from '../../src/types/pos.js';
import {
  type AuthenticatedRequest,
  generateReadablePassword,
  hashPassword,
  requireAuth,
  requireMaster,
  requireMasterPermission,
  setSessionCookie,
  signToken,
} from '../auth.js';
import {
  DEFAULT_FEATURES,
  FULL_PERMISSIONS,
  db,
  defaultNicheForSegment,
  ensureCompanyInternalNotesColumn,
  ensureCompanyLogoColumn,
  ensureCompanyResellerColumn,
  ensureResellerCreditsSchema,
  logAudit,
  mapCompanyRow,
  mapPlanRow,
  mapPlatformTeamMemberRow,
  mapResellerCommissionRow,
  mapResellerCreditPackageRow,
  mapResellerCreditTransactionRow,
  mapResellerRow,
  mapUserRow,
} from '../db.js';
import {
  getBillingConfigState,
  runBillingSweep,
  updateBillingGraceDays,
} from '../services/billingAutomation.js';
import {
  seedSampleCatalogForCompany,
  seedSampleCompaniesBySegment,
} from '../services/sampleCompaniesSeed.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sanitizeCompanyLogoInput } from '../utils/companyLogo.js';
import { isValidEmail } from '../utils/safeLog.js';
import {
  buildOtpauthUri,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  verifyAndConsumeRecoveryCode,
  verifyTotpCode,
} from '../utils/totp.js';

export const masterRouter = Router();
masterRouter.use(requireAuth, requireMaster);

function getActorMeta(req: AuthenticatedRequest): { name: string; role: string } {
  return {
    name: req.masterContext?.actorName || req.auth?.email || 'Master',
    role: req.masterContext?.actorRole || 'master',
  };
}

const VALID_SEGMENTS = new Set<BusinessSegment>(Object.keys(SEGMENT_LABELS) as BusinessSegment[]);
const INITIAL_SUBSCRIPTION_STATUSES = new Set(['active', 'trial', 'pending']);
const ALL_SUBSCRIPTION_STATUSES = new Set(['active', 'trial', 'pending', 'past_due', 'cancelled']);
const SUBSCRIPTION_STATUS_AUDIT_LABELS: Record<string, string> = {
  active: 'Ativa',
  trial: 'Em teste/cortesia',
  pending: 'Pendente',
  past_due: 'Inadimplente',
  cancelled: 'Cancelada',
};

function normalizeDocumentDigits(raw: string): string {
  return raw.replace(/\D/g, '');
}

function normalizeEmailValue(raw: string): string {
  return raw.trim().toLowerCase();
}

function sanitizeInternalNotes(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, 1000);
}

function defaultExpirationIso(daysAhead = 30): { iso: string; dateKey: string } {
  const target = new Date(Date.now() + daysAhead * 86400_000);
  const year = target.getUTCFullYear();
  const month = String(target.getUTCMonth() + 1).padStart(2, '0');
  const day = String(target.getUTCDate()).padStart(2, '0');
  const dateKey = `${year}-${month}-${day}`;
  return { iso: `${dateKey}T23:59:59.000Z`, dateKey };
}

function parseExpirationDateToIso(
  raw: unknown
): { ok: true; iso: string; dateKey: string } | { ok: false; error: string } {
  if (raw === undefined || raw === null || (typeof raw === 'string' && !raw.trim())) {
    return { ok: true, ...defaultExpirationIso(30) };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Data de vencimento inválida.' };
  }
  const value = raw.trim();
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
      return { ok: false, error: 'Data de vencimento inválida.' };
    }
    const utcCheck = new Date(Date.UTC(year, month - 1, day));
    if (
      utcCheck.getUTCFullYear() !== year ||
      utcCheck.getUTCMonth() !== month - 1 ||
      utcCheck.getUTCDate() !== day
    ) {
      return { ok: false, error: 'Data de vencimento inválida no calendário.' };
    }
    // Store end-of-day UTC on the exact selected YYYY-MM-DD so both ISO date prefix
    // (formatShortDate) and pt-BR local time (UTC-3) display the identical chosen day.
    return { ok: true, iso: `${value}T23:59:59.000Z`, dateKey: value };
  }

  const parsedMs = Date.parse(value);
  if (Number.isNaN(parsedMs)) {
    return { ok: false, error: 'Formato de data de vencimento inválido. Use AAAA-MM-DD.' };
  }
  const iso = new Date(parsedMs).toISOString();
  return { ok: true, iso, dateKey: iso.slice(0, 10) };
}

function formatDateKeyBr(dateKey: string): string {
  const parts = dateKey.split('-');
  if (parts.length !== 3) return dateKey;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function normalizeTeamRole(raw: unknown, fallback: PlatformTeamRole = 'suporte'): PlatformTeamRole {
  return raw === 'suporte' || raw === 'operacao' || raw === 'admin_equipe' ? raw : fallback;
}

function sanitizeTeamPermissions(
  raw: unknown,
  role: PlatformTeamRole,
  base?: PlatformTeamPermissions
): PlatformTeamPermissions {
  const defaults = base || defaultPermissionsForTeamRole(role);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...defaults };
  }
  const obj = raw as Record<string, unknown>;
  return {
    overview: typeof obj.overview === 'boolean' ? obj.overview : defaults.overview,
    companies_read: typeof obj.companies_read === 'boolean' ? obj.companies_read : defaults.companies_read,
    companies_write: typeof obj.companies_write === 'boolean' ? obj.companies_write : defaults.companies_write,
    companies_impersonate:
      typeof obj.companies_impersonate === 'boolean' ? obj.companies_impersonate : defaults.companies_impersonate,
    companies_delete: typeof obj.companies_delete === 'boolean' ? obj.companies_delete : defaults.companies_delete,
    users_read: typeof obj.users_read === 'boolean' ? obj.users_read : defaults.users_read,
    users_write: typeof obj.users_write === 'boolean' ? obj.users_write : defaults.users_write,
    users_reset_password:
      typeof obj.users_reset_password === 'boolean'
        ? obj.users_reset_password
        : defaults.users_reset_password,
    plans_read: typeof obj.plans_read === 'boolean' ? obj.plans_read : defaults.plans_read,
    plans_write: typeof obj.plans_write === 'boolean' ? obj.plans_write : defaults.plans_write,
    billing_read: typeof obj.billing_read === 'boolean' ? obj.billing_read : defaults.billing_read,
    billing_sync: typeof obj.billing_sync === 'boolean' ? obj.billing_sync : defaults.billing_sync,
    audit_read: typeof obj.audit_read === 'boolean' ? obj.audit_read : defaults.audit_read,
    team_manage: typeof obj.team_manage === 'boolean' ? obj.team_manage : defaults.team_manage,
  };
}

async function isReservedMasterEmail(email: string): Promise<boolean> {
  const envEmail = (process.env.SUPER_ADMIN_EMAIL || '').trim().replace(/^["']|["']$/g, '').toLowerCase();
  if (envEmail && email === envEmail) {
    return true;
  }
  const row = await db.get<{ master_email?: string }>('SELECT master_email FROM platform_config WHERE id = 1');
  const storedEmail = String(row?.master_email || '').trim().toLowerCase();
  return Boolean(storedEmail && email === storedEmail);
}

function defaultCategoriesForSegment(segment: BusinessSegment): Array<{ name: string; type: 'product' | 'service'; color: string }> {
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

masterRouter.get(
  '/overview',
  requireMasterPermission('overview'),
  asyncHandler(async (_req, res) => {
    const nowMs = Date.now();
    const sevenDaysMs = nowMs + 7 * 24 * 60 * 60 * 1000;
    const fourteenDaysAgoMs = nowMs - 14 * 24 * 60 * 60 * 1000;

    const [realCompaniesRows, sampleCountRow, userCounts, salesTotals, bySegment, dailySales, topCompanies, recentLogs] =
      await Promise.all([
        db.all<{
          id: string;
          status: string;
          subscription_status: string;
          subscription_expires_at: string | null;
          last_access_at: string | null;
          last_sale_at: string | null;
          created_at: string;
          price_monthly: number | null;
        }>(
          `SELECT c.id, c.status, c.subscription_status, c.subscription_expires_at,
                  c.last_access_at, c.created_at, p.price_monthly,
                  (SELECT MAX(s.created_at) FROM sales s WHERE s.company_id = c.id AND s.status = 'completed') as last_sale_at
           FROM companies c
           LEFT JOIN plans p ON c.plan_id = p.id
           WHERE COALESCE(c.is_sample, 0) = 0`
        ),
        db.get<{ c: number }>('SELECT COUNT(*) as c FROM companies WHERE COALESCE(is_sample, 0) = 1'),
        db.get<{ total: number; active: number }>(
          `SELECT COUNT(*) as total, SUM(CASE WHEN u.active = 1 THEN 1 ELSE 0 END) as active
           FROM users u
           JOIN companies c ON u.company_id = c.id
           WHERE COALESCE(c.is_sample, 0) = 0`
        ),
        db.get<{ total_sales: number; total_gmv: number }>(
          `SELECT COUNT(*) as total_sales, COALESCE(SUM(s.total), 0) as total_gmv
           FROM sales s
           JOIN companies c ON s.company_id = c.id
           WHERE s.status = 'completed' AND COALESCE(c.is_sample, 0) = 0`
        ),
        db.all<{ segment: BusinessSegment; companies_count: number; revenue: number }>(
          `SELECT c.segment, COUNT(DISTINCT c.id) as companies_count, COALESCE(SUM(s.total), 0) as revenue
           FROM companies c
           LEFT JOIN sales s ON s.company_id = c.id AND s.status = 'completed'
           WHERE COALESCE(c.is_sample, 0) = 0
           GROUP BY c.segment
           ORDER BY revenue DESC`
        ),
        db.all<{ date: string; count: number; revenue: number }>(
          `SELECT substr(s.created_at, 1, 10) as date, COUNT(*) as count, COALESCE(SUM(s.total), 0) as revenue
           FROM sales s
           JOIN companies c ON s.company_id = c.id
           WHERE s.status = 'completed' AND COALESCE(c.is_sample, 0) = 0
           GROUP BY substr(s.created_at, 1, 10)
           ORDER BY date DESC
           LIMIT 14`
        ),
        db.all<Record<string, unknown>>(
          `SELECT c.id, c.trade_name, c.segment, c.status, c.last_access_at, p.name as plan_name,
            COUNT(DISTINCT s.id) as sales_count,
            COALESCE(SUM(CASE WHEN s.status = 'completed' THEN s.total ELSE 0 END), 0) as revenue
           FROM companies c
           LEFT JOIN plans p ON c.plan_id = p.id
           LEFT JOIN sales s ON s.company_id = c.id
           WHERE COALESCE(c.is_sample, 0) = 0
           GROUP BY c.id
           ORDER BY revenue DESC
           LIMIT 8`
        ),
        db.all<Record<string, unknown>>(
          `SELECT a.*, c.trade_name as company_name
           FROM audit_logs a
           LEFT JOIN companies c ON a.company_id = c.id
           ORDER BY a.created_at DESC
           LIMIT 15`
        ),
      ]);

    // Disjoint status buckets for real (non-sample) companies: sum ALWAYS equals totalCompanies
    let activeCompanies = 0;
    let trialCompanies = 0;
    let expiredCompanies = 0;
    let cancelledCompanies = 0;
    let suspendedCompanies = 0;
    let blockedCompanies = 0;
    let expiringIn7Days = 0;
    let inactive14Days = 0;
    let realMrr = 0;

    for (const c of realCompaniesRows) {
      const expMs = c.subscription_expires_at ? Date.parse(c.subscription_expires_at) : NaN;
      const isExpired = Number.isFinite(expMs) && expMs < nowMs;
      const isExpiringSoon = Number.isFinite(expMs) && expMs >= nowMs && expMs <= sevenDaysMs;

      if (c.status === 'suspended') {
        suspendedCompanies += 1;
      } else if (c.status === 'blocked') {
        blockedCompanies += 1;
      } else if (c.subscription_status === 'cancelled') {
        cancelledCompanies += 1;
      } else if (c.subscription_status === 'past_due' || isExpired) {
        expiredCompanies += 1;
      } else if (c.subscription_status === 'trial') {
        trialCompanies += 1;
      } else {
        // Active paying (within validity or pending with valid date)
        activeCompanies += 1;
        if (c.subscription_status === 'active' && !isExpired) {
          realMrr += Number(c.price_monthly || 0);
        }
      }

      if (isExpiringSoon && c.status === 'active' && c.subscription_status !== 'cancelled') {
        expiringIn7Days += 1;
      }

      // Inactive 14 days: no login AND no completed sale in last 14 days
      const lastAccessMs = c.last_access_at ? Date.parse(c.last_access_at) : NaN;
      const lastSaleMs = c.last_sale_at ? Date.parse(c.last_sale_at) : NaN;
      const createdMs = c.created_at ? Date.parse(c.created_at) : NaN;
      const lastActivityMs = Math.max(
        Number.isFinite(lastAccessMs) ? lastAccessMs : 0,
        Number.isFinite(lastSaleMs) ? lastSaleMs : 0
      );
      const effectiveRefMs = lastActivityMs > 0 ? lastActivityMs : Number.isFinite(createdMs) ? createdMs : nowMs;
      if (effectiveRefMs < fourteenDaysAgoMs && c.status === 'active' && c.subscription_status !== 'cancelled') {
        inactive14Days += 1;
      }
    }

    res.json({
      metrics: {
        totalCompanies: realCompaniesRows.length,
        activeCompanies,
        trialCompanies,
        expiredCompanies,
        cancelledCompanies,
        suspendedCompanies,
        blockedCompanies,
        sampleCompanies: Number(sampleCountRow?.c || 0),
        expiringIn7Days,
        inactive14Days,
        totalUsers: Number(userCounts?.total || 0),
        activeUsers: Number(userCounts?.active || 0),
        totalSales: Number(salesTotals?.total_sales || 0),
        totalGmv: Number(salesTotals?.total_gmv || 0),
        mrr: Math.round(realMrr * 100) / 100,
      },
      bySegment: bySegment.map((s) => ({
        ...s,
        label: SEGMENT_LABELS[s.segment] || s.segment,
      })),
      dailySales: dailySales.reverse(),
      topCompanies,
      recentLogs,
    });
  })
);

masterRouter.get(
  '/plans',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const ctx = req.masterContext;
    if (!ctx || (!ctx.isRootMaster && !ctx.permissions.plans_read && !ctx.permissions.companies_write)) {
      res.status(403).json({ error: 'Sem permissão para listar planos.' });
      return;
    }

    const rows = await db.all<Record<string, unknown>>(
      `SELECT p.*, COUNT(c.id) as company_count
       FROM plans p
       LEFT JOIN companies c ON c.plan_id = p.id
       GROUP BY p.id
       ORDER BY p.price_monthly ASC`
    );

    res.json(rows.map(mapPlanRow));
  })
);

masterRouter.post(
  '/plans',
  requireMasterPermission('plans_write'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'Informe o nome do plano.' });
      return;
    }
    const slug = name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');

    const id = `plan_${crypto.randomUUID().slice(0, 8)}`;
    const price_monthly = Number(req.body?.price_monthly || 0);
    const max_users = Math.max(1, Number(req.body?.max_users || 3));
    const max_products = Math.max(10, Number(req.body?.max_products || 1000));
    const max_monthly_sales = Math.max(50, Number(req.body?.max_monthly_sales || 2500));
    const default_features: FeatureFlags = { ...DEFAULT_FEATURES, ...(req.body?.default_features || {}) };
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';

    await db.run(
      `INSERT INTO plans (id, name, slug, price_monthly, max_users, max_products, max_monthly_sales, default_features_json, description)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      name,
      `${slug}-${id.slice(-4)}`,
      price_monthly,
      max_users,
      max_products,
      max_monthly_sales,
      JSON.stringify(default_features),
      description
    );

    const actor = getActorMeta(req);
    await logAudit(null, actor.name, actor.role, 'Plano Criado', `Novo plano "${name}" criado.`);
    const row = await db.get<Record<string, unknown>>('SELECT * FROM plans WHERE id = ?', id);
    res.status(201).json(mapPlanRow(row!));
  })
);

masterRouter.patch(
  '/plans/:id',
  requireMasterPermission('plans_write'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const existing = await db.get<Record<string, unknown>>('SELECT * FROM plans WHERE id = ?', id);
    if (!existing) {
      res.status(404).json({ error: 'Plano não encontrado.' });
      return;
    }

    const parsedCurrent = mapPlanRow(existing);
    const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : parsedCurrent.name;
    const price_monthly =
      req.body?.price_monthly !== undefined ? Number(req.body.price_monthly) : parsedCurrent.price_monthly;
    const max_users = req.body?.max_users !== undefined ? Math.max(1, Number(req.body.max_users)) : parsedCurrent.max_users;
    const max_products =
      req.body?.max_products !== undefined ? Math.max(10, Number(req.body.max_products)) : parsedCurrent.max_products;
    const max_monthly_sales =
      req.body?.max_monthly_sales !== undefined
        ? Math.max(50, Number(req.body.max_monthly_sales))
        : parsedCurrent.max_monthly_sales;
    const default_features = req.body?.default_features
      ? { ...parsedCurrent.default_features, ...req.body.default_features }
      : parsedCurrent.default_features;
    const description =
      typeof req.body?.description === 'string' ? req.body.description.trim() : parsedCurrent.description;

    await db.run(
      `UPDATE plans
       SET name = ?, price_monthly = ?, max_users = ?, max_products = ?, max_monthly_sales = ?, default_features_json = ?, description = ?
       WHERE id = ?`,
      name,
      price_monthly,
      max_users,
      max_products,
      max_monthly_sales,
      JSON.stringify(default_features),
      description,
      id
    );

    const actor = getActorMeta(req);
    await logAudit(null, actor.name, actor.role, 'Plano Atualizado', `Plano "${name}" atualizado.`);
    const updated = await db.get<Record<string, unknown>>('SELECT * FROM plans WHERE id = ?', id);
    res.json(mapPlanRow(updated!));
  })
);

masterRouter.get(
  '/companies',
  requireMasterPermission('companies_read'),
  asyncHandler(async (_req, res) => {
    await ensureCompanyResellerColumn();
    const rows = await db.all<Record<string, unknown>>(
      `SELECT c.*, p.name as plan_name, r.name as reseller_name,
        (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id) as users_count,
        (SELECT COUNT(*) FROM products pr WHERE pr.company_id = c.id) as products_count,
        (SELECT COUNT(*) FROM sales s WHERE s.company_id = c.id AND s.status = 'completed') as sales_count,
        (SELECT COALESCE(SUM(s.total), 0) FROM sales s WHERE s.company_id = c.id AND s.status = 'completed') as total_revenue,
        (SELECT MAX(s.created_at) FROM sales s WHERE s.company_id = c.id AND s.status = 'completed') as last_sale_at
       FROM companies c
       LEFT JOIN plans p ON c.plan_id = p.id
       LEFT JOIN resellers r ON c.reseller_id = r.id
       ORDER BY c.created_at DESC`
    );

    res.json(rows.map(mapCompanyRow));
  })
);

masterRouter.post(
  '/companies/seed-samples',
  requireMasterPermission('companies_write'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const summary = await seedSampleCompaniesBySegment();
    const actor = getActorMeta(req);
    await logAudit(
      null,
      actor.name,
      actor.role,
      'Empresas de Exemplo Geradas',
      `${summary.created_companies} empresa(s) criada(s), ${summary.existing_companies} já existente(s), ${summary.created_categories} categoria(s) e ${summary.created_products} item(ns) adicionado(s) em ${summary.total_segments} segmentos.`
    );
    res.json(summary);
  })
);

masterRouter.post(
  '/companies/:id/seed-catalog',
  requireMasterPermission('companies_write'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const companyId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!companyId) {
      res.status(400).json({ error: 'ID da empresa inválido.' });
      return;
    }

    const exists = await db.get<{ id: string }>(
      'SELECT id FROM companies WHERE id = ? LIMIT 1',
      companyId
    );
    if (!exists) {
      res.status(404).json({ error: 'Empresa não encontrada.' });
      return;
    }

    const summary = await seedSampleCatalogForCompany(companyId);
    const actor = getActorMeta(req);
    await logAudit(
      summary.company_id,
      actor.name,
      actor.role,
      'Produtos de Exemplo Populados',
      `${summary.trade_name} (${summary.segment}): ${summary.created_categories} categoria(s) e ${summary.created_products} item(ns) adicionado(s), ${summary.skipped_products} mantido(s)/ignorado(s). Total no catálogo: ${summary.total_catalog_items}.`
    );
    res.json(summary);
  })
);

masterRouter.post(
  '/companies',
  requireMasterPermission('companies_write'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const trade_name = typeof req.body?.trade_name === 'string' ? req.body.trade_name.trim() : '';
    const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : trade_name;
    const rawSegment = typeof req.body?.segment === 'string' ? req.body.segment.trim() : 'variedades';
    if (!VALID_SEGMENTS.has(rawSegment as BusinessSegment)) {
      res.status(400).json({ error: 'Segmento informado é inválido.' });
      return;
    }
    const segment = rawSegment as BusinessSegment;

    const plan_id = typeof req.body?.plan_id === 'string' ? req.body.plan_id.trim() : 'plan_profissional';
    const rawDocument = typeof req.body?.document === 'string' ? req.body.document.trim() : '';
    const documentDigits = normalizeDocumentDigits(rawDocument);
    const document = rawDocument;

    const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
    const email = normalizeEmailValue(rawEmail);
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 40) : '';
    const address = typeof req.body?.address === 'string' ? req.body.address.trim().slice(0, 240) : '';
    const theme_color =
      typeof req.body?.theme_color === 'string' && /^#[0-9a-fA-F]{6}$/.test(req.body.theme_color.trim())
        ? req.body.theme_color.trim()
        : '#0f766e';
    const internal_notes = sanitizeInternalNotes(req.body?.internal_notes);

    const logoCheck = sanitizeCompanyLogoInput(req.body?.logo_url);
    if (logoCheck.ok === false) {
      res.status(400).json({ error: logoCheck.error });
      return;
    }
    const logo_url = logoCheck.value || '';

    const rawSubStatus =
      typeof req.body?.subscription_status === 'string' && req.body.subscription_status.trim()
        ? req.body.subscription_status.trim()
        : 'active';
    if (!INITIAL_SUBSCRIPTION_STATUSES.has(rawSubStatus)) {
      res.status(400).json({ error: 'Status inicial da assinatura inválido. Escolha ativa, em teste ou pendente.' });
      return;
    }
    const subscription_status = rawSubStatus as 'active' | 'trial' | 'pending';

    const expCheck = parseExpirationDateToIso(req.body?.subscription_expires_at);
    if (expCheck.ok === false) {
      res.status(400).json({ error: expCheck.error });
      return;
    }
    const initialExpiresAt = expCheck.iso;
    const initialExpiresDateKey = expCheck.dateKey;

    const owner_name =
      typeof req.body?.owner_name === 'string' && req.body.owner_name.trim()
        ? req.body.owner_name.trim().slice(0, 120)
        : 'Administrador';
    const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    const slugBase =
      trade_name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 12) || 'empresa';
    const username = rawUsername || `${slugBase}.admin`;

    const requestedPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    const generatedPassword = requestedPassword || generateReadablePassword(12);

    if (!trade_name) {
      res.status(400).json({ error: 'Informe o nome fantasia da empresa.' });
      return;
    }
    if (email && !isValidEmail(email)) {
      res.status(400).json({ error: 'O e-mail informado não é válido.' });
      return;
    }
    if (documentDigits && documentDigits.length !== 11 && documentDigits.length !== 14) {
      res.status(400).json({ error: 'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido.' });
      return;
    }
    if (generatedPassword.length < 6) {
      res.status(400).json({ error: 'A senha inicial deve possuir ao menos 6 caracteres.' });
      return;
    }

    const existingUser = await db.get<{ id: string }>('SELECT id FROM users WHERE lower(username) = ?', username);
    if (existingUser) {
      res.status(409).json({ error: `O usuário "${username}" já está em uso. Escolha outro login.` });
      return;
    }

    if (email) {
      const existingEmail = await db.get<{ id: string }>(
        "SELECT id FROM companies WHERE TRIM(email) <> '' AND lower(trim(email)) = ?",
        email
      );
      if (existingEmail) {
        res.status(409).json({ error: 'Já existe uma empresa cadastrada com este e-mail.' });
        return;
      }
    }

    if (documentDigits) {
      const existingDoc = await db.get<{ id: string }>(
        `SELECT id FROM companies
         WHERE TRIM(document) <> ''
           AND REPLACE(REPLACE(REPLACE(REPLACE(TRIM(document), '.', ''), '-', ''), '/', ''), ' ', '') = ?`,
        documentDigits
      );
      if (existingDoc) {
        res.status(409).json({ error: 'Já existe uma empresa cadastrada com este CPF/CNPJ.' });
        return;
      }
    }

    const planRow = await db.get<Record<string, unknown>>('SELECT * FROM plans WHERE id = ?', plan_id);
    if (!planRow) {
      res.status(400).json({ error: 'Plano selecionado não encontrado.' });
      return;
    }
    const plan = mapPlanRow(planRow);

    const features: FeatureFlags = req.body?.features
      ? { ...plan.default_features, ...req.body.features }
      : { ...plan.default_features };
    const max_users =
      req.body?.max_users !== undefined && Number.isFinite(Number(req.body.max_users))
        ? Math.max(1, Math.floor(Number(req.body.max_users)))
        : plan.max_users;
    const max_products =
      req.body?.max_products !== undefined && Number.isFinite(Number(req.body.max_products))
        ? Math.max(10, Math.floor(Number(req.body.max_products)))
        : plan.max_products;

    const initials =
      trade_name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w: string) => w[0]?.toUpperCase() || '')
        .join('') || 'PD';

    const companyId = `comp_${crypto.randomUUID().slice(0, 10)}`;
    const userId = `usr_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    const { hash, salt } = hashPassword(generatedPassword);

    await ensureCompanyLogoColumn();
    await ensureCompanyInternalNotesColumn();
    await ensureCompanyResellerColumn();
    await ensureResellerCreditsSchema();

    let reseller_id: string | null = null;
    if (typeof req.body?.reseller_id === 'string' && req.body.reseller_id.trim()) {
      const candidateResellerId = req.body.reseller_id.trim();
      const foundReseller = await db.get<{ id: string }>(
        'SELECT id FROM resellers WHERE id = ?',
        candidateResellerId
      );
      if (!foundReseller) {
        res.status(400).json({ error: 'Revendedor selecionado não encontrado.' });
        return;
      }
      reseller_id = foundReseller.id;
    }

    const rawCreditPlan = typeof req.body?.credit_plan === 'string' ? req.body.credit_plan.trim().toLowerCase() : '';
    const credit_plan: ResellerCreditPlanSlug | null =
      rawCreditPlan === 'essencial' || rawCreditPlan === 'pro' || rawCreditPlan === 'completo'
        ? rawCreditPlan
        : null;

    const is_sample = Boolean(req.body?.is_sample);
    const limit_override_reason =
      typeof req.body?.limit_override_reason === 'string'
        ? req.body.limit_override_reason.trim().slice(0, 240)
        : '';

    await db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO companies (
          id, name, trade_name, document, segment, email, phone, address, status, plan_id,
          subscription_status, subscription_expires_at,
          max_users, max_products, features_json, theme_color, logo_initials, logo_url,
          payment_methods_json, receipt_footer, sidebar_order_json, niche_settings_json, internal_notes,
          is_sample, limit_override_reason, reseller_id, credit_plan, last_access_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
        companyId,
        name,
        trade_name,
        document,
        segment,
        email,
        phone,
        address,
        plan.id,
        subscription_status,
        initialExpiresAt,
        max_users,
        max_products,
        JSON.stringify(features),
        theme_color,
        initials,
        logo_url,
        JSON.stringify(['Dinheiro', 'PIX', 'Cartão de Crédito', 'Cartão de Débito']),
        `${trade_name} · Obrigado pela preferência!`,
        JSON.stringify(DEFAULT_SIDEBAR_ORDER),
        JSON.stringify(defaultNicheForSegment(segment)),
        internal_notes,
        is_sample ? 1 : 0,
        limit_override_reason,
        reseller_id,
        credit_plan,
        now
      );

      await tx.run(
        `INSERT INTO users (id, company_id, name, username, password_hash, password_salt, role, permissions_json, active, last_login_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'owner', ?, 1, NULL, ?)`,
        userId,
        companyId,
        owner_name,
        username,
        hash,
        salt,
        JSON.stringify(FULL_PERMISSIONS),
        now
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
    });

    const actor = getActorMeta(req);
    const statusLabel = SUBSCRIPTION_STATUS_AUDIT_LABELS[subscription_status] || subscription_status;
    await logAudit(
      companyId,
      actor.name,
      actor.role,
      'Empresa Criada',
      `Empresa "${trade_name}" criada no plano ${plan.name} (status: ${statusLabel}, vencimento: ${formatDateKeyBr(
        initialExpiresDateKey
      )}) com usuário @${username}.`
    );

    const createdRow = await db.get<Record<string, unknown>>(
      `SELECT c.*, p.name as plan_name, r.name as reseller_name, 1 as users_count, 0 as products_count, 0 as sales_count, 0 as total_revenue
       FROM companies c LEFT JOIN plans p ON c.plan_id = p.id LEFT JOIN resellers r ON c.reseller_id = r.id WHERE c.id = ?`,
      companyId
    );

    res.status(201).json({
      company: mapCompanyRow(createdRow!),
      credentials: {
        username,
        password: generatedPassword,
        owner_name,
      },
    });
  })
);

masterRouter.patch(
  '/companies/:id',
  requireMasterPermission('companies_write'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const existingRow = await db.get<Record<string, unknown>>('SELECT * FROM companies WHERE id = ?', id);
    if (!existingRow) {
      res.status(404).json({ error: 'Empresa não encontrada.' });
      return;
    }

    const current = mapCompanyRow(existingRow);
    const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : current.name;
    const trade_name =
      typeof req.body?.trade_name === 'string' && req.body.trade_name.trim()
        ? req.body.trade_name.trim()
        : current.trade_name;
    const document = typeof req.body?.document === 'string' ? req.body.document.trim() : current.document;
    const documentDigits = normalizeDocumentDigits(document);
    if (req.body?.document !== undefined && documentDigits && documentDigits.length !== 11 && documentDigits.length !== 14) {
      res.status(400).json({ error: 'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido.' });
      return;
    }

    const segment = typeof req.body?.segment === 'string' ? req.body.segment.trim() : current.segment;
    if (!VALID_SEGMENTS.has(segment as BusinessSegment)) {
      res.status(400).json({ error: 'Segmento informado é inválido.' });
      return;
    }

    const email = typeof req.body?.email === 'string' ? normalizeEmailValue(req.body.email) : normalizeEmailValue(current.email);
    if (req.body?.email !== undefined && email && !isValidEmail(email)) {
      res.status(400).json({ error: 'O e-mail informado não é válido.' });
      return;
    }

    if (req.body?.email !== undefined && email && email !== normalizeEmailValue(current.email)) {
      const existingEmail = await db.get<{ id: string }>(
        "SELECT id FROM companies WHERE id <> ? AND TRIM(email) <> '' AND lower(trim(email)) = ?",
        id,
        email
      );
      if (existingEmail) {
        res.status(409).json({ error: 'Já existe outra empresa cadastrada com este e-mail.' });
        return;
      }
    }

    if (
      req.body?.document !== undefined &&
      documentDigits &&
      documentDigits !== normalizeDocumentDigits(current.document)
    ) {
      const existingDoc = await db.get<{ id: string }>(
        `SELECT id FROM companies
         WHERE id <> ?
           AND TRIM(document) <> ''
           AND REPLACE(REPLACE(REPLACE(REPLACE(TRIM(document), '.', ''), '-', ''), '/', ''), ' ', '') = ?`,
        id,
        documentDigits
      );
      if (existingDoc) {
        res.status(409).json({ error: 'Já existe outra empresa cadastrada com este CPF/CNPJ.' });
        return;
      }
    }

    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 40) : current.phone;
    const address = typeof req.body?.address === 'string' ? req.body.address.trim().slice(0, 240) : current.address;
    const internal_notes =
      req.body?.internal_notes !== undefined ? sanitizeInternalNotes(req.body.internal_notes) : current.internal_notes || '';
    const status = req.body?.status || current.status;
    const plan_id = typeof req.body?.plan_id === 'string' ? req.body.plan_id : current.plan_id;
    const max_users =
      req.body?.max_users !== undefined && Number.isFinite(Number(req.body.max_users))
        ? Math.max(1, Math.floor(Number(req.body.max_users)))
        : current.max_users;
    const max_products =
      req.body?.max_products !== undefined && Number.isFinite(Number(req.body.max_products))
        ? Math.max(10, Math.floor(Number(req.body.max_products)))
        : current.max_products;
    const features = req.body?.features ? { ...current.features, ...req.body.features } : current.features;
    const theme_color = typeof req.body?.theme_color === 'string' ? req.body.theme_color : current.theme_color;
    let logo_url = current.logo_url || '';
    if (req.body?.logo_url !== undefined) {
      const logoCheck = sanitizeCompanyLogoInput(req.body.logo_url);
      if (logoCheck.ok === false) {
        res.status(400).json({ error: logoCheck.error });
        return;
      }
      logo_url = logoCheck.value || '';
    }

    await ensureCompanyLogoColumn();
    await ensureCompanyInternalNotesColumn();
    await ensureCompanyResellerColumn();
    await ensureResellerCreditsSchema();

    let reseller_id: string | null = current.reseller_id || null;
    if (req.body?.reseller_id !== undefined) {
      const rawResellerId = typeof req.body.reseller_id === 'string' ? req.body.reseller_id.trim() : '';
      if (!rawResellerId) {
        reseller_id = null;
      } else {
        const foundReseller = await db.get<{ id: string }>(
          'SELECT id FROM resellers WHERE id = ?',
          rawResellerId
        );
        if (!foundReseller) {
          res.status(400).json({ error: 'Revendedor selecionado não encontrado.' });
          return;
        }
        reseller_id = foundReseller.id;
      }
    }

    let credit_plan: ResellerCreditPlanSlug | null = current.credit_plan || null;
    if (req.body?.credit_plan !== undefined) {
      const rawCreditPlan =
        typeof req.body.credit_plan === 'string' ? req.body.credit_plan.trim().toLowerCase() : '';
      if (!rawCreditPlan) {
        credit_plan = null;
      } else if (rawCreditPlan === 'essencial' || rawCreditPlan === 'pro' || rawCreditPlan === 'completo') {
        credit_plan = rawCreditPlan;
      } else {
        res.status(400).json({ error: 'Plano de créditos inválido. Use: essencial, pro ou completo.' });
        return;
      }
    }

    const requestedSubStatus =
      typeof req.body?.subscription_status === 'string' && ALL_SUBSCRIPTION_STATUSES.has(req.body.subscription_status)
        ? req.body.subscription_status
        : undefined;

    let subscription_status = requestedSubStatus || current.subscription_status || 'active';
    if (status === 'active' && current.status !== 'active' && !requestedSubStatus && subscription_status !== 'active') {
      subscription_status = 'active';
    }

    let subscription_expires_at = current.subscription_expires_at || null;
    if (typeof req.body?.subscription_expires_at === 'string' && req.body.subscription_expires_at.trim()) {
      const expCheck = parseExpirationDateToIso(req.body.subscription_expires_at);
      if (expCheck.ok === false) {
        res.status(400).json({ error: expCheck.error });
        return;
      }
      subscription_expires_at = expCheck.iso;
    } else if (subscription_status === 'active' || subscription_status === 'trial') {
      const currentExpMs = subscription_expires_at ? Date.parse(subscription_expires_at) : NaN;
      const activatingManually =
        (requestedSubStatus === 'active' && current.subscription_status !== 'active') ||
        (status === 'active' && current.status !== 'active');
      if (Number.isNaN(currentExpMs) || (activatingManually && currentExpMs <= Date.now())) {
        subscription_expires_at = defaultExpirationIso(30).iso;
      }
    }

    const is_sample =
      req.body?.is_sample !== undefined ? Boolean(req.body.is_sample) : Boolean(current.is_sample);
    const limit_override_reason =
      typeof req.body?.limit_override_reason === 'string'
        ? req.body.limit_override_reason.trim().slice(0, 240)
        : current.limit_override_reason || '';

    const billingChanged =
      status !== current.status ||
      plan_id !== current.plan_id ||
      max_users !== current.max_users ||
      max_products !== current.max_products ||
      subscription_status !== (current.subscription_status || 'active') ||
      subscription_expires_at !== (current.subscription_expires_at || null) ||
      is_sample !== Boolean(current.is_sample);

    const clearGrace = status === 'active' && current.status !== 'active';

    await db.run(
      `UPDATE companies
       SET name = ?, trade_name = ?, document = ?, segment = ?, email = ?, phone = ?, address = ?,
           status = ?, plan_id = ?, subscription_status = ?, subscription_expires_at = ?,
           grace_suspended_at = CASE WHEN ? = 1 THEN NULL ELSE grace_suspended_at END,
           last_billing_notice_stage = CASE WHEN ? = 1 THEN '' ELSE last_billing_notice_stage END,
           last_billing_notice_at = CASE WHEN ? = 1 THEN NULL ELSE last_billing_notice_at END,
           last_billing_notice_for_expiry = CASE WHEN ? = 1 THEN NULL ELSE last_billing_notice_for_expiry END,
           subscription_synced_at = CASE WHEN ? = 1 THEN NULL ELSE subscription_synced_at END,
           max_users = ?, max_products = ?, features_json = ?, theme_color = ?, logo_url = ?,
           internal_notes = ?, is_sample = ?, limit_override_reason = ?, reseller_id = ?, credit_plan = ?
       WHERE id = ?`,
      name,
      trade_name,
      document,
      segment,
      email,
      phone,
      address,
      status,
      plan_id,
      subscription_status,
      subscription_expires_at,
      clearGrace ? 1 : 0,
      clearGrace ? 1 : 0,
      clearGrace ? 1 : 0,
      clearGrace ? 1 : 0,
      billingChanged ? 1 : 0,
      max_users,
      max_products,
      JSON.stringify(features),
      theme_color,
      logo_url,
      internal_notes,
      is_sample ? 1 : 0,
      limit_override_reason,
      reseller_id,
      credit_plan,
      id
    );

    const limitsChanged = max_users !== current.max_users || max_products !== current.max_products;
    const actor = getActorMeta(req);
    await logAudit(
      id,
      actor.name,
      actor.role,
      limitsChanged ? 'Empresa Atualizada (Limites)' : 'Empresa Atualizada',
      `Configurações/status (${status}) atualizados para "${trade_name}"${
        is_sample ? ' [EXEMPLO]' : ''
      }${limitsChanged ? ` · limites: ${max_users} usuários / ${max_products} itens${limit_override_reason ? ` (motivo: ${limit_override_reason})` : ''}` : ''}.`
    );

    const updatedRow = await db.get<Record<string, unknown>>(
      `SELECT c.*, p.name as plan_name, r.name as reseller_name,
        (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id) as users_count,
        (SELECT COUNT(*) FROM products pr WHERE pr.company_id = c.id) as products_count,
        (SELECT COUNT(*) FROM sales s WHERE s.company_id = c.id AND s.status = 'completed') as sales_count,
        (SELECT COALESCE(SUM(s.total), 0) FROM sales s WHERE s.company_id = c.id AND s.status = 'completed') as total_revenue,
        (SELECT MAX(s.created_at) FROM sales s WHERE s.company_id = c.id AND s.status = 'completed') as last_sale_at
       FROM companies c LEFT JOIN plans p ON c.plan_id = p.id LEFT JOIN resellers r ON c.reseller_id = r.id WHERE c.id = ?`,
      id
    );

    res.json(mapCompanyRow(updatedRow!));
  })
);

masterRouter.delete(
  '/companies/:id',
  requireMasterPermission('companies_delete'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const existing = await db.get<{ trade_name: string }>('SELECT trade_name FROM companies WHERE id = ?', id);
    if (!existing) {
      res.status(404).json({ error: 'Empresa não encontrada.' });
      return;
    }

    await db.run('DELETE FROM companies WHERE id = ?', id);
    const actor = getActorMeta(req);
    await logAudit(
      null,
      actor.name,
      actor.role,
      'Empresa Excluída',
      `Empresa "${existing.trade_name}" removida da plataforma.`
    );
    res.json({ deleted: true });
  })
);

masterRouter.get(
  '/companies/:id/details',
  requireMasterPermission('companies_read'),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const companyRow = await db.get<Record<string, unknown>>(
      `SELECT c.*, p.name as plan_name,
        (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id) as users_count,
        (SELECT COUNT(*) FROM products pr WHERE pr.company_id = c.id) as products_count,
        (SELECT COUNT(*) FROM sales s WHERE s.company_id = c.id AND s.status = 'completed') as sales_count,
        (SELECT COALESCE(SUM(s.total), 0) FROM sales s WHERE s.company_id = c.id AND s.status = 'completed') as total_revenue
       FROM companies c LEFT JOIN plans p ON c.plan_id = p.id WHERE c.id = ?`,
      id
    );

    if (!companyRow) {
      res.status(404).json({ error: 'Empresa não encontrada.' });
      return;
    }

    const [usersRows, recentSales, cashRegisters, stockMovements] = await Promise.all([
      db.all<Record<string, unknown>>('SELECT * FROM users WHERE company_id = ? ORDER BY created_at ASC', id),
      db.all<Record<string, unknown>>(
        `SELECT id, sale_number, user_name, customer_name, total, payment_method, status, created_at
         FROM sales WHERE company_id = ? ORDER BY created_at DESC LIMIT 25`,
        id
      ),
      db.all<Record<string, unknown>>(
        'SELECT * FROM cash_registers WHERE company_id = ? ORDER BY opened_at DESC LIMIT 10',
        id
      ),
      db.all<Record<string, unknown>>(
        `SELECT m.*, p.name as product_name, p.unit as product_unit
         FROM stock_movements m
         LEFT JOIN products p ON m.product_id = p.id
         WHERE m.company_id = ?
         ORDER BY m.created_at DESC
         LIMIT 20`,
        id
      ),
    ]);

    res.json({
      company: mapCompanyRow(companyRow),
      users: usersRows.map(mapUserRow),
      recentSales,
      cashRegisters,
      stockMovements,
    });
  })
);

masterRouter.post(
  '/companies/:id/impersonate',
  requireMasterPermission('companies_impersonate'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 240) : '';
    if (reason.length < 5) {
      res.status(400).json({
        error: 'Informe um motivo curto (mínimo 5 caracteres) para acessar esta empresa em modo suporte.',
        code: 'IMPERSONATION_REASON_REQUIRED',
      });
      return;
    }

    const companyRow = await db.get<Record<string, unknown>>(
      `SELECT c.*, p.name as plan_name
       FROM companies c LEFT JOIN plans p ON c.plan_id = p.id WHERE c.id = ?`,
      id
    );

    if (!companyRow) {
      res.status(404).json({ error: 'Empresa não encontrada.' });
      return;
    }

    const ownerRow =
      (await db.get<Record<string, unknown>>(
        "SELECT * FROM users WHERE company_id = ? AND role = 'owner' LIMIT 1",
        id
      )) || (await db.get<Record<string, unknown>>('SELECT * FROM users WHERE company_id = ? LIMIT 1', id));

    if (!ownerRow) {
      res.status(400).json({ error: 'Esta empresa ainda não possui um usuário administrador cadastrado.' });
      return;
    }

    const user = mapUserRow(ownerRow);
    const company = mapCompanyRow(companyRow);
    const actor = getActorMeta(req);

    await logAudit(
      company.id,
      actor.name,
      actor.role,
      'Acesso Suporte (Impersonation)',
      `${actor.name} acessou o painel de "${company.trade_name}" como ${user.name}. Motivo: ${reason}`
    );

    const token = signToken({
      sub: user.id,
      mode: 'company',
      companyId: company.id,
      userId: user.id,
      role: user.role,
      impersonating: true,
      impersonatedBy: actor.name,
      impersonationReason: reason,
      email: req.auth?.email,
    });

    setSessionCookie(res, token);
    res.json({
      mode: 'company',
      impersonating: true,
      impersonatedBy: actor.name,
      impersonationReason: reason,
      token,
      user,
      company,
    });
  })
);

masterRouter.get(
  '/users',
  requireMasterPermission('users_read'),
  asyncHandler(async (req, res) => {
    const companyId = typeof req.query.companyId === 'string' ? req.query.companyId : '';
    let rows: Record<string, unknown>[];
    if (companyId) {
      rows = await db.all<Record<string, unknown>>(
        `SELECT u.*, c.trade_name as company_name
         FROM users u JOIN companies c ON u.company_id = c.id
         WHERE u.company_id = ? ORDER BY u.created_at DESC`,
        companyId
      );
    } else {
      rows = await db.all<Record<string, unknown>>(
        `SELECT u.*, c.trade_name as company_name
         FROM users u JOIN companies c ON u.company_id = c.id
         ORDER BY u.created_at DESC`
      );
    }
    res.json(rows.map(mapUserRow));
  })
);

masterRouter.post(
  '/users',
  requireMasterPermission('users_write'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const company_id = typeof req.body?.company_id === 'string' ? req.body.company_id : '';
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    const role = (req.body?.role as UserRole) || 'cashier';
    const requestedPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    const generatedPassword = requestedPassword || generateReadablePassword(10);

    if (!company_id || !name || !username) {
      res.status(400).json({ error: 'Empresa, nome e usuário são obrigatórios.' });
      return;
    }

    const company = await db.get<{ id: string; trade_name: string; max_users: number }>(
      'SELECT id, trade_name, max_users FROM companies WHERE id = ?',
      company_id
    );
    if (!company) {
      res.status(404).json({ error: 'Empresa não encontrada.' });
      return;
    }

    const existingUser = await db.get<{ id: string }>('SELECT id FROM users WHERE lower(username) = ?', username);
    if (existingUser) {
      res.status(409).json({ error: `O usuário "${username}" já existe.` });
      return;
    }

    const permissions: UserPermissions = req.body?.permissions
      ? { ...FULL_PERMISSIONS, ...req.body.permissions }
      : role === 'owner' || role === 'manager'
        ? { ...FULL_PERMISSIONS }
        : {
            pos: true,
            products: false,
            inventory: false,
            customers: true,
            suppliers: false,
            employees: false,
            cash_register: true,
            reports: false,
            settings: false,
          };

    const id = `usr_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    const { hash, salt } = hashPassword(generatedPassword);

    await db.run(
      `INSERT INTO users (id, company_id, name, username, password_hash, password_salt, role, permissions_json, active, last_login_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?)`,
      id,
      company_id,
      name,
      username,
      hash,
      salt,
      role,
      JSON.stringify(permissions),
      now
    );

    const actor = getActorMeta(req);
    await logAudit(
      company_id,
      actor.name,
      actor.role,
      'Usuário Criado pelo Painel Master',
      `Usuário @${username} criado para ${company.trade_name}.`
    );

    const created = await db.get<Record<string, unknown>>(
      'SELECT u.*, c.trade_name as company_name FROM users u JOIN companies c ON u.company_id = c.id WHERE u.id = ?',
      id
    );

    res.status(201).json({
      user: mapUserRow(created!),
      generatedPassword,
    });
  })
);

masterRouter.patch(
  '/users/:id',
  requireMasterPermission('users_write'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const existingRow = await db.get<Record<string, unknown>>('SELECT * FROM users WHERE id = ?', id);
    if (!existingRow) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }

    const current = mapUserRow(existingRow);
    const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : current.name;
    const role = (req.body?.role as UserRole) || current.role;
    const active = req.body?.active !== undefined ? Boolean(req.body.active) : current.active;
    const permissions = req.body?.permissions ? { ...current.permissions, ...req.body.permissions } : current.permissions;

    let newPasswordPlain: string | undefined;
    if (req.body?.resetPassword === true || (typeof req.body?.password === 'string' && req.body.password.trim())) {
      const ctx = req.masterContext;
      if (!ctx?.isRootMaster && !ctx?.permissions.users_reset_password) {
        res.status(403).json({
          error: 'Seu perfil não possui permissão para gerar ou redefinir senhas de usuários.',
          code: 'PASSWORD_RESET_DENIED',
        });
        return;
      }
      const passwordToHash =
        typeof req.body?.password === 'string' && req.body.password.trim()
          ? req.body.password.trim()
          : generateReadablePassword(10);
      newPasswordPlain = passwordToHash;
      const { hash, salt } = hashPassword(passwordToHash);
      await db.run(
        `UPDATE users SET name = ?, role = ?, active = ?, permissions_json = ?, password_hash = ?, password_salt = ? WHERE id = ?`,
        name,
        role,
        active ? 1 : 0,
        JSON.stringify(permissions),
        hash,
        salt,
        id
      );
    } else {
      await db.run(
        `UPDATE users SET name = ?, role = ?, active = ?, permissions_json = ? WHERE id = ?`,
        name,
        role,
        active ? 1 : 0,
        JSON.stringify(permissions),
        id
      );
    }

    const actor = getActorMeta(req);
    await logAudit(
      current.company_id,
      actor.name,
      actor.role,
      'Usuário Atualizado pelo Painel Master',
      `Usuário @${current.username} (${active ? 'ativo' : 'inativo'}) atualizado${newPasswordPlain ? ' com nova senha' : ''}.`
    );

    const updated = await db.get<Record<string, unknown>>(
      'SELECT u.*, c.trade_name as company_name FROM users u JOIN companies c ON u.company_id = c.id WHERE u.id = ?',
      id
    );

    res.json({
      user: mapUserRow(updated!),
      ...(newPasswordPlain ? { generatedPassword: newPasswordPlain } : {}),
    });
  })
);

masterRouter.get(
  '/team',
  requireMasterPermission('team_manage'),
  asyncHandler(async (_req, res) => {
    const rows = await db.all<Record<string, unknown>>(
      `SELECT id, name, email, role, permissions_json, active, last_login_at, created_at, updated_at
       FROM platform_team_members
       ORDER BY created_at DESC`
    );
    res.json(rows.map(mapPlatformTeamMemberRow));
  })
);

masterRouter.post(
  '/team',
  requireMasterPermission('team_manage'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const role = normalizeTeamRole(req.body?.role, 'suporte');
    const requestedPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    const active = req.body?.active !== undefined ? Boolean(req.body.active) : true;

    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Informe o nome completo do membro da equipe.' });
      return;
    }

    if (!email || !isValidEmail(email)) {
      res.status(400).json({ error: 'Informe um e-mail corporativo válido.' });
      return;
    }

    if (requestedPassword && (requestedPassword.length < 6 || requestedPassword.length > 128)) {
      res.status(400).json({ error: 'A senha deve ter entre 6 e 128 caracteres.' });
      return;
    }

    if (await isReservedMasterEmail(email)) {
      res.status(409).json({
        error: 'Este e-mail pertence à conta Master principal. Utilize um e-mail exclusivo para o membro da equipe.',
      });
      return;
    }

    const existing = await db.get<{ id: string }>(
      'SELECT id FROM platform_team_members WHERE lower(email) = ?',
      email
    );
    if (existing) {
      res.status(409).json({ error: `Já existe um membro cadastrado com o e-mail "${email}".` });
      return;
    }

    const generatedPassword = requestedPassword || generateReadablePassword(10);
    const { hash, salt } = hashPassword(generatedPassword);
    const permissions = sanitizeTeamPermissions(req.body?.permissions, role);
    const id = `team_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();

    await db.run(
      `INSERT INTO platform_team_members (
        id, name, email, password_hash, password_salt, role, permissions_json, active, last_login_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      id,
      name,
      email,
      hash,
      salt,
      role,
      JSON.stringify(permissions),
      active ? 1 : 0,
      now,
      now
    );

    const actor = getActorMeta(req);
    await logAudit(
      null,
      actor.name,
      actor.role,
      'Membro da Equipe Criado',
      `Membro "${name}" (${email}) cadastrado com função "${role}".`
    );

    const createdRow = await db.get<Record<string, unknown>>(
      `SELECT id, name, email, role, permissions_json, active, last_login_at, created_at, updated_at
       FROM platform_team_members WHERE id = ?`,
      id
    );

    res.status(201).json({
      member: mapPlatformTeamMemberRow(createdRow!),
      generatedPassword,
    });
  })
);

masterRouter.patch(
  '/team/:id',
  requireMasterPermission('team_manage'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const existingRow = await db.get<Record<string, unknown>>(
      'SELECT * FROM platform_team_members WHERE id = ?',
      id
    );
    if (!existingRow) {
      res.status(404).json({ error: 'Membro da equipe não encontrado.' });
      return;
    }

    const current = mapPlatformTeamMemberRow(existingRow);
    const name =
      typeof req.body?.name === 'string' && req.body.name.trim().length >= 2 ? req.body.name.trim() : current.name;
    const nextEmail =
      typeof req.body?.email === 'string' && req.body.email.trim()
        ? req.body.email.trim().toLowerCase()
        : current.email;

    if (!isValidEmail(nextEmail)) {
      res.status(400).json({ error: 'Informe um e-mail válido.' });
      return;
    }

    if (nextEmail !== current.email) {
      if (await isReservedMasterEmail(nextEmail)) {
        res.status(409).json({
          error: 'Este e-mail pertence à conta Master principal. Utilize outro e-mail para o membro.',
        });
        return;
      }
      const duplicate = await db.get<{ id: string }>(
        'SELECT id FROM platform_team_members WHERE lower(email) = ? AND id != ?',
        nextEmail,
        id
      );
      if (duplicate) {
        res.status(409).json({ error: `O e-mail "${nextEmail}" já está em uso por outro membro.` });
        return;
      }
    }

    const role = req.body?.role !== undefined ? normalizeTeamRole(req.body.role, current.role) : current.role;
    const active = req.body?.active !== undefined ? Boolean(req.body.active) : current.active;
    const baseForPermissions =
      req.body?.role !== undefined && req.body.role !== current.role && req.body?.permissions === undefined
        ? defaultPermissionsForTeamRole(role)
        : current.permissions;
    const permissions =
      req.body?.permissions !== undefined
        ? sanitizeTeamPermissions(req.body.permissions, role, baseForPermissions)
        : baseForPermissions;

    const actingSelfId = req.masterContext?.teamMember?.id;
    if (actingSelfId && actingSelfId === id) {
      if (!active || !permissions.team_manage) {
        res.status(400).json({
          error: 'Você não pode desativar sua própria conta nem remover sua própria permissão de gestão da equipe.',
        });
        return;
      }
    }

    let generatedPassword: string | undefined;
    const now = new Date().toISOString();
    const explicitPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

    if (explicitPassword) {
      if (explicitPassword.length < 6 || explicitPassword.length > 128) {
        res.status(400).json({ error: 'A senha deve ter entre 6 e 128 caracteres.' });
        return;
      }
      generatedPassword = explicitPassword;
    } else if (req.body?.resetPassword === true) {
      generatedPassword = generateReadablePassword(10);
    }

    if (generatedPassword) {
      const { hash, salt } = hashPassword(generatedPassword);
      await db.run(
        `UPDATE platform_team_members
         SET name = ?, email = ?, role = ?, permissions_json = ?, active = ?, password_hash = ?, password_salt = ?, updated_at = ?
         WHERE id = ?`,
        name,
        nextEmail,
        role,
        JSON.stringify(permissions),
        active ? 1 : 0,
        hash,
        salt,
        now,
        id
      );
    } else {
      await db.run(
        `UPDATE platform_team_members
         SET name = ?, email = ?, role = ?, permissions_json = ?, active = ?, updated_at = ?
         WHERE id = ?`,
        name,
        nextEmail,
        role,
        JSON.stringify(permissions),
        active ? 1 : 0,
        now,
        id
      );
    }

    const actor = getActorMeta(req);
    await logAudit(
      null,
      actor.name,
      actor.role,
      'Membro da Equipe Atualizado',
      `Membro "${name}" (${nextEmail}) · função "${role}" · ${active ? 'ativo' : 'inativo'}${
        generatedPassword ? ' · senha redefinida' : ''
      }.`
    );

    const updatedRow = await db.get<Record<string, unknown>>(
      `SELECT id, name, email, role, permissions_json, active, last_login_at, created_at, updated_at
       FROM platform_team_members WHERE id = ?`,
      id
    );

    res.json({
      member: mapPlatformTeamMemberRow(updatedRow!),
      ...(generatedPassword ? { generatedPassword } : {}),
    });
  })
);

masterRouter.delete(
  '/team/:id',
  requireMasterPermission('team_manage'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const actingSelfId = req.masterContext?.teamMember?.id;
    if (actingSelfId && actingSelfId === id) {
      res.status(400).json({ error: 'Você não pode excluir sua própria conta da equipe.' });
      return;
    }

    const existing = await db.get<{ name: string; email: string }>(
      'SELECT name, email FROM platform_team_members WHERE id = ?',
      id
    );
    if (!existing) {
      res.status(404).json({ error: 'Membro da equipe não encontrado.' });
      return;
    }

    await db.run('DELETE FROM platform_team_members WHERE id = ?', id);
    const actor = getActorMeta(req);
    await logAudit(
      null,
      actor.name,
      actor.role,
      'Membro da Equipe Removido',
      `Membro "${existing.name}" (${existing.email}) removido da equipe interna.`
    );
    res.json({ deleted: true });
  })
);

masterRouter.get(
  '/audit-logs',
  requireMasterPermission('audit_read'),
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const actor = typeof req.query.actor === 'string' ? req.query.actor.trim().toLowerCase() : '';
    const companyId = typeof req.query.companyId === 'string' ? req.query.companyId.trim() : '';
    const action = typeof req.query.action === 'string' ? req.query.action.trim().toLowerCase() : '';
    const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
    const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';
    const rawLimit = Number(req.query.limit || 200);
    const limit = Number.isFinite(rawLimit) ? Math.min(1000, Math.max(1, Math.trunc(rawLimit))) : 200;

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (companyId && companyId !== 'all') {
      if (companyId === 'platform') {
        conditions.push('a.company_id IS NULL');
      } else {
        conditions.push('a.company_id = ?');
        params.push(companyId);
      }
    }
    if (actor) {
      conditions.push('lower(a.actor_name) LIKE ?');
      params.push(`%${actor}%`);
    }
    if (action) {
      conditions.push('lower(a.action) LIKE ?');
      params.push(`%${action}%`);
    }
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
      conditions.push('substr(a.created_at, 1, 10) >= ?');
      params.push(from);
    }
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
      conditions.push('substr(a.created_at, 1, 10) <= ?');
      params.push(to);
    }
    if (q) {
      conditions.push(
        "(lower(a.action) LIKE ? OR lower(a.details) LIKE ? OR lower(a.actor_name) LIKE ? OR lower(COALESCE(c.trade_name, '')) LIKE ?)"
      );
      const pattern = `%${q}%`;
      params.push(pattern, pattern, pattern, pattern);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = await db.all<Record<string, unknown>>(
      `SELECT a.*, c.trade_name as company_name
       FROM audit_logs a
       LEFT JOIN companies c ON a.company_id = c.id
       ${whereClause}
       ORDER BY a.created_at DESC
       LIMIT ?`,
      ...params,
      limit
    );
    res.json(rows);
  })
);

function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Prevent CSV formula injection (=, +, -, @, tab, CR)
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

masterRouter.get(
  '/audit-logs/export',
  requireMasterPermission('audit_read'),
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const actor = typeof req.query.actor === 'string' ? req.query.actor.trim().toLowerCase() : '';
    const companyId = typeof req.query.companyId === 'string' ? req.query.companyId.trim() : '';
    const action = typeof req.query.action === 'string' ? req.query.action.trim().toLowerCase() : '';
    const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
    const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (companyId && companyId !== 'all') {
      if (companyId === 'platform') {
        conditions.push('a.company_id IS NULL');
      } else {
        conditions.push('a.company_id = ?');
        params.push(companyId);
      }
    }
    if (actor) {
      conditions.push('lower(a.actor_name) LIKE ?');
      params.push(`%${actor}%`);
    }
    if (action) {
      conditions.push('lower(a.action) LIKE ?');
      params.push(`%${action}%`);
    }
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
      conditions.push('substr(a.created_at, 1, 10) >= ?');
      params.push(from);
    }
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
      conditions.push('substr(a.created_at, 1, 10) <= ?');
      params.push(to);
    }
    if (q) {
      conditions.push(
        "(lower(a.action) LIKE ? OR lower(a.details) LIKE ? OR lower(a.actor_name) LIKE ? OR lower(COALESCE(c.trade_name, '')) LIKE ?)"
      );
      const pattern = `%${q}%`;
      params.push(pattern, pattern, pattern, pattern);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = await db.all<Record<string, unknown>>(
      `SELECT a.created_at, COALESCE(c.trade_name, 'Plataforma Master') as company_name,
              a.actor_name, a.actor_role, a.action, a.details
       FROM audit_logs a
       LEFT JOIN companies c ON a.company_id = c.id
       ${whereClause}
       ORDER BY a.created_at DESC
       LIMIT 2000`,
      ...params
    );

    const header = ['Data/Hora', 'Empresa', 'Responsavel', 'Perfil', 'Acao', 'Detalhes']
      .map(escapeCsvCell)
      .join(';');
    const lines = rows.map((r) =>
      [r.created_at, r.company_name, r.actor_name, r.actor_role, r.action, r.details]
        .map(escapeCsvCell)
        .join(';')
    );

    const csv = `\uFEFF${header}\n${lines.join('\n')}`;
    const filename = `auditoria_upvendas_${new Date().toISOString().slice(0, 10)}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  })
);

// ---------------------------------------------------------------------------
// Revendedores & Comissões (Master only)
// ---------------------------------------------------------------------------

const VALID_RESELLER_STATUSES = new Set<ResellerStatus>(['ativo', 'pendente', 'bloqueado']);
const VALID_COMMISSION_STATUSES = new Set<ResellerCommissionStatus>(['pendente', 'pago']);

function normalizeReferralCode(raw: string, fallbackName: string): string {
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .toUpperCase()
    .slice(0, 24);
  if (cleaned.length >= 3) return cleaned;
  const base = fallbackName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 6) || 'REV';
  return `${base}${crypto.randomInt(100, 999)}`;
}

masterRouter.get(
  '/resellers',
  requireMasterPermission('companies_read'),
  asyncHandler(async (_req, res) => {
    await ensureCompanyResellerColumn();
    const rows = await db.all<Record<string, unknown>>(
      `SELECT r.*,
        (SELECT COUNT(*) FROM companies c WHERE c.reseller_id = r.id) as companies_count,
        (SELECT COUNT(*) FROM companies c WHERE c.reseller_id = r.id AND c.status = 'active') as active_companies_count,
        (SELECT COALESCE(SUM(rc.valor_comissao), 0) FROM reseller_commissions rc WHERE rc.reseller_id = r.id AND rc.status = 'pendente') as pending_commission_total,
        (SELECT COALESCE(SUM(rc.valor_comissao), 0) FROM reseller_commissions rc WHERE rc.reseller_id = r.id AND rc.status = 'pago') as paid_commission_total
       FROM resellers r
       ORDER BY r.created_at DESC`
    );
    res.json(rows.map(mapResellerRow));
  })
);

masterRouter.post(
  '/resellers',
  requireMasterPermission('companies_write'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 40) : '';
    const rawCode = typeof req.body?.codigo_indicacao === 'string' ? req.body.codigo_indicacao.trim() : '';
    const rawPercent = Number(req.body?.percentual_comissao ?? 15);
    const percentual_comissao = Number.isFinite(rawPercent)
      ? Math.min(100, Math.max(0, Number(rawPercent.toFixed(2))))
      : 15;
    const rawStatus = typeof req.body?.status === 'string' ? req.body.status.trim() : 'ativo';
    const status: ResellerStatus = VALID_RESELLER_STATUSES.has(rawStatus as ResellerStatus)
      ? (rawStatus as ResellerStatus)
      : 'ativo';
    const pix_key = typeof req.body?.pix_key === 'string' ? req.body.pix_key.trim().slice(0, 160) : '';
    const pix_holder_name =
      typeof req.body?.pix_holder_name === 'string' ? req.body.pix_holder_name.trim().slice(0, 120) : '';
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 600) : '';
    const suppliedPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Informe o nome do revendedor.' });
      return;
    }
    if (!email || !isValidEmail(email)) {
      res.status(400).json({ error: 'Informe um e-mail válido para o revendedor.' });
      return;
    }
    if (suppliedPassword && suppliedPassword.length < 6) {
      res.status(400).json({ error: 'A senha do revendedor deve ter pelo menos 6 caracteres.' });
      return;
    }

    const existingEmail = await db.get<{ id: string }>(
      'SELECT id FROM resellers WHERE lower(email) = ?',
      email
    );
    if (existingEmail) {
      res.status(409).json({ error: 'Já existe um revendedor cadastrado com este e-mail.' });
      return;
    }

    const codigo_indicacao = normalizeReferralCode(rawCode, name);
    const existingCode = await db.get<{ id: string }>(
      'SELECT id FROM resellers WHERE upper(codigo_indicacao) = ?',
      codigo_indicacao
    );
    if (existingCode) {
      res.status(409).json({ error: 'Este código de indicação já está em uso por outro revendedor.' });
      return;
    }

    await ensureResellerCreditsSchema();

    const rawBillingMode =
      typeof req.body?.billing_mode === 'string' ? req.body.billing_mode.trim().toLowerCase() : 'commission';
    const billing_mode: ResellerBillingMode = rawBillingMode === 'credits' ? 'credits' : 'commission';

    const generatedPassword = suppliedPassword || generateReadablePassword(10);
    const { hash, salt } = hashPassword(generatedPassword);
    const id = `res_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();

    await db.run(
      `INSERT INTO resellers (
        id, name, email, phone, password_hash, password_salt, codigo_indicacao,
        percentual_comissao, billing_mode, credit_balance, status, pix_key, pix_holder_name, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
      id,
      name,
      email,
      phone,
      hash,
      salt,
      codigo_indicacao,
      percentual_comissao,
      billing_mode,
      status,
      pix_key,
      pix_holder_name,
      notes,
      now,
      now
    );

    const actor = getActorMeta(req);
    await logAudit(
      null,
      actor.name,
      actor.role,
      'Revendedor Cadastrado',
      `Revendedor "${name}" (${codigo_indicacao}) cadastrado · modelo: ${billing_mode}, comissão: ${percentual_comissao}%.`
    );

    const created = await db.get<Record<string, unknown>>(
      `SELECT r.*, 0 as companies_count, 0 as active_companies_count,
              0 as pending_commission_total, 0 as paid_commission_total
       FROM resellers r WHERE r.id = ?`,
      id
    );
    res.status(201).json({
      reseller: mapResellerRow(created!),
      generatedPassword,
    });
  })
);

masterRouter.patch(
  '/resellers/:id',
  requireMasterPermission('companies_write'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const existingRow = await db.get<Record<string, unknown>>('SELECT * FROM resellers WHERE id = ?', id);
    if (!existingRow) {
      res.status(404).json({ error: 'Revendedor não encontrado.' });
      return;
    }

    const current = mapResellerRow(existingRow);
    const name =
      typeof req.body?.name === 'string' && req.body.name.trim()
        ? req.body.name.trim().slice(0, 120)
        : current.name;
    const email =
      typeof req.body?.email === 'string' && req.body.email.trim()
        ? req.body.email.trim().toLowerCase()
        : current.email;
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Informe um e-mail válido.' });
      return;
    }
    if (email !== current.email) {
      const dupEmail = await db.get<{ id: string }>(
        'SELECT id FROM resellers WHERE lower(email) = ? AND id <> ?',
        email,
        id
      );
      if (dupEmail) {
        res.status(409).json({ error: 'Já existe outro revendedor com este e-mail.' });
        return;
      }
    }

    const phone =
      typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 40) : current.phone;
    const codigo_indicacao =
      typeof req.body?.codigo_indicacao === 'string' && req.body.codigo_indicacao.trim()
        ? normalizeReferralCode(req.body.codigo_indicacao, name)
        : current.codigo_indicacao;
    if (codigo_indicacao !== current.codigo_indicacao) {
      const dupCode = await db.get<{ id: string }>(
        'SELECT id FROM resellers WHERE upper(codigo_indicacao) = ? AND id <> ?',
        codigo_indicacao,
        id
      );
      if (dupCode) {
        res.status(409).json({ error: 'Este código de indicação já está em uso.' });
        return;
      }
    }

    const rawPercent =
      req.body?.percentual_comissao !== undefined
        ? Number(req.body.percentual_comissao)
        : current.percentual_comissao;
    const percentual_comissao = Number.isFinite(rawPercent)
      ? Math.min(100, Math.max(0, Number(rawPercent.toFixed(2))))
      : current.percentual_comissao;

    const rawStatus = typeof req.body?.status === 'string' ? req.body.status.trim() : current.status;
    if (!VALID_RESELLER_STATUSES.has(rawStatus as ResellerStatus)) {
      res.status(400).json({ error: 'Status de revendedor inválido.' });
      return;
    }
    const status = rawStatus as ResellerStatus;

    const pix_key =
      typeof req.body?.pix_key === 'string' ? req.body.pix_key.trim().slice(0, 160) : current.pix_key;
    const pix_holder_name =
      typeof req.body?.pix_holder_name === 'string'
        ? req.body.pix_holder_name.trim().slice(0, 120)
        : current.pix_holder_name;
    const notes =
      typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 600) : current.notes;

    const suppliedPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    const shouldReset = req.body?.resetPassword === true || Boolean(suppliedPassword);
    let generatedPassword: string | undefined;
    let passwordHash = String(existingRow.password_hash);
    let passwordSalt = String(existingRow.password_salt);
    if (shouldReset) {
      const ctx = req.masterContext;
      if (!ctx?.isRootMaster && !ctx?.permissions.users_reset_password) {
        res.status(403).json({
          error: 'Seu perfil não possui permissão para redefinir senhas.',
          code: 'PASSWORD_RESET_DENIED',
        });
        return;
      }
      if (suppliedPassword && suppliedPassword.length < 6) {
        res.status(400).json({ error: 'A nova senha deve ter pelo menos 6 caracteres.' });
        return;
      }
      const nextPassword = suppliedPassword || generateReadablePassword(10);
      generatedPassword = nextPassword;
      const hashed = hashPassword(nextPassword);
      passwordHash = hashed.hash;
      passwordSalt = hashed.salt;
    }

    const rawBillingMode =
      typeof req.body?.billing_mode === 'string'
        ? req.body.billing_mode.trim().toLowerCase()
        : current.billing_mode;
    if (rawBillingMode !== 'commission' && rawBillingMode !== 'credits') {
      res.status(400).json({ error: 'Modelo de cobrança inválido. Use commission ou credits.' });
      return;
    }
    const billing_mode: ResellerBillingMode = rawBillingMode;

    const now = new Date().toISOString();
    await db.run(
      `UPDATE resellers
       SET name = ?, email = ?, phone = ?, password_hash = ?, password_salt = ?,
           codigo_indicacao = ?, percentual_comissao = ?, billing_mode = ?, status = ?,
           pix_key = ?, pix_holder_name = ?, notes = ?, updated_at = ?
       WHERE id = ?`,
      name,
      email,
      phone,
      passwordHash,
      passwordSalt,
      codigo_indicacao,
      percentual_comissao,
      billing_mode,
      status,
      pix_key,
      pix_holder_name,
      notes,
      now,
      id
    );

    const actor = getActorMeta(req);
    await logAudit(
      null,
      actor.name,
      actor.role,
      'Revendedor Atualizado',
      `Dados de "${name}" (${status}) atualizados.`
    );

    const updated = await db.get<Record<string, unknown>>(
      `SELECT r.*,
        (SELECT COUNT(*) FROM companies c WHERE c.reseller_id = r.id) as companies_count,
        (SELECT COUNT(*) FROM companies c WHERE c.reseller_id = r.id AND c.status = 'active') as active_companies_count,
        (SELECT COALESCE(SUM(rc.valor_comissao), 0) FROM reseller_commissions rc WHERE rc.reseller_id = r.id AND rc.status = 'pendente') as pending_commission_total,
        (SELECT COALESCE(SUM(rc.valor_comissao), 0) FROM reseller_commissions rc WHERE rc.reseller_id = r.id AND rc.status = 'pago') as paid_commission_total
       FROM resellers r WHERE r.id = ?`,
      id
    );
    res.json({
      reseller: mapResellerRow(updated!),
      ...(generatedPassword ? { generatedPassword } : {}),
    });
  })
);

masterRouter.delete(
  '/resellers/:id',
  requireMasterPermission('companies_delete'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const existing = await db.get<{ name: string }>('SELECT name FROM resellers WHERE id = ?', id);
    if (!existing) {
      res.status(404).json({ error: 'Revendedor não encontrado.' });
      return;
    }

    await ensureCompanyResellerColumn();
    await db.transaction(async (tx) => {
      await tx.run('UPDATE companies SET reseller_id = NULL WHERE reseller_id = ?', id);
      await tx.run('DELETE FROM resellers WHERE id = ?', id);
    });

    const actor = getActorMeta(req);
    await logAudit(
      null,
      actor.name,
      actor.role,
      'Revendedor Removido',
      `Revendedor "${existing.name}" removido e lojas vinculadas liberadas.`
    );
    res.json({ deleted: true });
  })
);

masterRouter.get(
  '/resellers/commissions',
  requireMasterPermission('companies_read'),
  asyncHandler(async (req, res) => {
    const resellerFilter =
      typeof req.query?.reseller_id === 'string' ? req.query.reseller_id.trim() : '';
    const statusFilter =
      typeof req.query?.status === 'string' ? req.query.status.trim() : '';

    const where: string[] = [];
    const params: unknown[] = [];
    if (resellerFilter) {
      where.push('rc.reseller_id = ?');
      params.push(resellerFilter);
    }
    if (VALID_COMMISSION_STATUSES.has(statusFilter as ResellerCommissionStatus)) {
      where.push('rc.status = ?');
      params.push(statusFilter);
    }

    const sql = `SELECT rc.*, r.name as reseller_name, c.trade_name as company_name
       FROM reseller_commissions rc
       LEFT JOIN resellers r ON rc.reseller_id = r.id
       LEFT JOIN companies c ON rc.company_id = c.id
       ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY rc.status ASC, rc.competencia DESC, rc.created_at DESC`;

    const rows = await db.all<Record<string, unknown>>(sql, ...params);
    res.json(rows.map(mapResellerCommissionRow));
  })
);

masterRouter.post(
  '/resellers/commissions',
  requireMasterPermission('companies_write'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const reseller_id = typeof req.body?.reseller_id === 'string' ? req.body.reseller_id.trim() : '';
    const company_id = typeof req.body?.company_id === 'string' ? req.body.company_id.trim() : '';
    const competencia =
      typeof req.body?.competencia === 'string' ? req.body.competencia.trim().slice(0, 20) : '';
    const valor_base = Number(req.body?.valor_base ?? 0);
    const obs = typeof req.body?.obs === 'string' ? req.body.obs.trim().slice(0, 400) : '';

    if (!reseller_id || !company_id) {
      res.status(400).json({ error: 'Selecione o revendedor e a loja.' });
      return;
    }
    if (!competencia || !/^\d{4}-\d{2}$/.test(competencia)) {
      res.status(400).json({ error: 'Informe a competência no formato AAAA-MM (ex.: 2026-12).' });
      return;
    }
    if (!Number.isFinite(valor_base) || valor_base <= 0) {
      res.status(400).json({ error: 'O valor base deve ser maior que zero.' });
      return;
    }

    const resellerRow = await db.get<Record<string, unknown>>(
      'SELECT * FROM resellers WHERE id = ?',
      reseller_id
    );
    if (!resellerRow) {
      res.status(404).json({ error: 'Revendedor não encontrado.' });
      return;
    }
    const companyRow = await db.get<{ id: string; trade_name: string }>(
      'SELECT id, trade_name FROM companies WHERE id = ?',
      company_id
    );
    if (!companyRow) {
      res.status(404).json({ error: 'Loja não encontrada.' });
      return;
    }

    const rawPercent =
      req.body?.percentual !== undefined && req.body.percentual !== ''
        ? Number(req.body.percentual)
        : Number(resellerRow.percentual_comissao ?? 0);
    if (!Number.isFinite(rawPercent) || rawPercent < 0 || rawPercent > 100) {
      res.status(400).json({ error: 'Percentual de comissão deve ficar entre 0% e 100%.' });
      return;
    }

    const percentual = Number(rawPercent.toFixed(2));
    const valor_comissao = Number(((valor_base * percentual) / 100).toFixed(2));
    const id = `rcom_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();

    await db.run(
      `INSERT INTO reseller_commissions (
        id, reseller_id, company_id, competencia, valor_base, percentual,
        valor_comissao, status, paid_at, obs, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pendente', NULL, ?, ?, ?)`,
      id,
      reseller_id,
      company_id,
      competencia,
      Number(valor_base.toFixed(2)),
      percentual,
      valor_comissao,
      obs,
      now,
      now
    );

    const actor = getActorMeta(req);
    await logAudit(
      company_id,
      actor.name,
      actor.role,
      'Comissão de Revendedor Lançada',
      `Comissão de ${valor_comissao.toFixed(2)} (${competencia}) registrada para "${String(resellerRow.name)}" (${companyRow.trade_name}).`
    );

    const created = await db.get<Record<string, unknown>>(
      `SELECT rc.*, r.name as reseller_name, c.trade_name as company_name
       FROM reseller_commissions rc
       LEFT JOIN resellers r ON rc.reseller_id = r.id
       LEFT JOIN companies c ON rc.company_id = c.id
       WHERE rc.id = ?`,
      id
    );
    res.status(201).json(mapResellerCommissionRow(created!));
  })
);

masterRouter.patch(
  '/resellers/commissions/:id',
  requireMasterPermission('companies_write'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const existingRow = await db.get<Record<string, unknown>>(
      'SELECT * FROM reseller_commissions WHERE id = ?',
      id
    );
    if (!existingRow) {
      res.status(404).json({ error: 'Registro de comissão não encontrado.' });
      return;
    }

    const current = mapResellerCommissionRow(existingRow);
    const rawStatus = typeof req.body?.status === 'string' ? req.body.status.trim() : current.status;
    if (!VALID_COMMISSION_STATUSES.has(rawStatus as ResellerCommissionStatus)) {
      res.status(400).json({ error: 'Status de comissão inválido.' });
      return;
    }
    const status = rawStatus as ResellerCommissionStatus;
    const obs =
      typeof req.body?.obs === 'string' ? req.body.obs.trim().slice(0, 400) : current.obs;

    let paid_at: string | null = current.paid_at;
    if (status === 'pago') {
      if (typeof req.body?.paid_at === 'string' && req.body.paid_at.trim()) {
        const parsed = new Date(req.body.paid_at.trim());
        paid_at = Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
      } else {
        paid_at = paid_at || new Date().toISOString();
      }
    } else {
      paid_at = null;
    }

    const now = new Date().toISOString();
    await db.run(
      `UPDATE reseller_commissions
       SET status = ?, paid_at = ?, obs = ?, updated_at = ?
       WHERE id = ?`,
      status,
      paid_at,
      obs,
      now,
      id
    );

    const actor = getActorMeta(req);
    await logAudit(
      current.company_id,
      actor.name,
      actor.role,
      status === 'pago' ? 'Comissão Marcada como Paga' : 'Comissão Reaberta',
      `Comissão ${id} (${current.competencia}) atualizada para status "${status}".${obs ? ` Obs: ${obs}` : ''}`
    );

    const updated = await db.get<Record<string, unknown>>(
      `SELECT rc.*, r.name as reseller_name, c.trade_name as company_name
       FROM reseller_commissions rc
       LEFT JOIN resellers r ON rc.reseller_id = r.id
       LEFT JOIN companies c ON rc.company_id = c.id
       WHERE rc.id = ?`,
      id
    );
    res.json(mapResellerCommissionRow(updated!));
  })
);

masterRouter.delete(
  '/resellers/commissions/:id',
  requireMasterPermission('companies_delete'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const existing = await db.get<{ id: string; competencia: string }>(
      'SELECT id, competencia FROM reseller_commissions WHERE id = ?',
      id
    );
    if (!existing) {
      res.status(404).json({ error: 'Registro de comissão não encontrado.' });
      return;
    }
    await db.run('DELETE FROM reseller_commissions WHERE id = ?', id);
    const actor = getActorMeta(req);
    await logAudit(
      null,
      actor.name,
      actor.role,
      'Comissão Removida',
      `Registro de comissão ${existing.id} (${existing.competencia}) removido.`
    );
    res.json({ deleted: true });
  })
);

// ---------------------------------------------------------------------------
// Pacotes de Créditos & Carteira de Revendedores (Master only)
// ---------------------------------------------------------------------------

const VALID_CREDIT_TX_TYPES = new Set<ResellerCreditTxType>(['recarga', 'consumo', 'ajuste']);

class CreditOpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

masterRouter.get(
  '/resellers/packages',
  requireMasterPermission('companies_read'),
  asyncHandler(async (_req, res) => {
    await ensureResellerCreditsSchema();
    const rows = await db.all<Record<string, unknown>>(
      'SELECT * FROM reseller_credit_packages ORDER BY sort_order ASC, credits ASC, created_at ASC'
    );
    res.json(rows.map(mapResellerCreditPackageRow));
  })
);

masterRouter.post(
  '/resellers/packages',
  requireMasterPermission('companies_write'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    await ensureResellerCreditsSchema();
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 80) : '';
    const creditsRaw = Number(req.body?.credits);
    const priceRaw = Number(req.body?.price_brl);
    const active = req.body?.active === undefined ? true : Boolean(req.body.active);
    const sortOrderRaw = Number(req.body?.sort_order ?? 10);

    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Informe o nome do pacote de créditos.' });
      return;
    }
    if (!Number.isInteger(creditsRaw) || creditsRaw < 1 || creditsRaw > 100000) {
      res.status(400).json({ error: 'A quantidade de créditos deve ser um número inteiro positivo.' });
      return;
    }
    if (!Number.isFinite(priceRaw) || priceRaw < 0 || priceRaw > 1000000) {
      res.status(400).json({ error: 'Informe um valor em R$ válido (maior ou igual a zero).' });
      return;
    }

    const id = `pkg_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    const price_brl = Number(priceRaw.toFixed(2));
    const sort_order = Number.isFinite(sortOrderRaw) ? Math.trunc(sortOrderRaw) : 10;

    await db.run(
      `INSERT INTO reseller_credit_packages (id, name, credits, price_brl, active, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      name,
      creditsRaw,
      price_brl,
      active ? 1 : 0,
      sort_order,
      now,
      now
    );

    const actor = getActorMeta(req);
    await logAudit(
      null,
      actor.name,
      actor.role,
      'Pacote de Créditos Criado',
      `Pacote "${name}" (${creditsRaw} créditos · R$ ${price_brl.toFixed(2)}) cadastrado.`
    );

    const created = await db.get<Record<string, unknown>>(
      'SELECT * FROM reseller_credit_packages WHERE id = ?',
      id
    );
    res.status(201).json(mapResellerCreditPackageRow(created!));
  })
);

masterRouter.patch(
  '/resellers/packages/:id',
  requireMasterPermission('companies_write'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    await ensureResellerCreditsSchema();
    const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
    const existingRow = await db.get<Record<string, unknown>>(
      'SELECT * FROM reseller_credit_packages WHERE id = ?',
      id
    );
    if (!existingRow) {
      res.status(404).json({ error: 'Pacote de créditos não encontrado.' });
      return;
    }

    const current = mapResellerCreditPackageRow(existingRow);
    const name =
      typeof req.body?.name === 'string' && req.body.name.trim()
        ? req.body.name.trim().slice(0, 80)
        : current.name;
    const credits =
      req.body?.credits !== undefined ? Number(req.body.credits) : current.credits;
    const price_brl_raw =
      req.body?.price_brl !== undefined ? Number(req.body.price_brl) : current.price_brl;
    const active = req.body?.active !== undefined ? Boolean(req.body.active) : current.active;
    const sort_order =
      req.body?.sort_order !== undefined && Number.isFinite(Number(req.body.sort_order))
        ? Math.trunc(Number(req.body.sort_order))
        : current.sort_order;

    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Informe um nome válido para o pacote.' });
      return;
    }
    if (!Number.isInteger(credits) || credits < 1 || credits > 100000) {
      res.status(400).json({ error: 'A quantidade de créditos deve ser um número inteiro positivo.' });
      return;
    }
    if (!Number.isFinite(price_brl_raw) || price_brl_raw < 0 || price_brl_raw > 1000000) {
      res.status(400).json({ error: 'Informe um valor em R$ válido (maior ou igual a zero).' });
      return;
    }

    const price_brl = Number(price_brl_raw.toFixed(2));
    const now = new Date().toISOString();

    await db.run(
      `UPDATE reseller_credit_packages
       SET name = ?, credits = ?, price_brl = ?, active = ?, sort_order = ?, updated_at = ?
       WHERE id = ?`,
      name,
      credits,
      price_brl,
      active ? 1 : 0,
      sort_order,
      now,
      id
    );

    const actor = getActorMeta(req);
    await logAudit(
      null,
      actor.name,
      actor.role,
      'Pacote de Créditos Atualizado',
      `Pacote "${name}" (${credits} créditos · R$ ${price_brl.toFixed(2)} · ${active ? 'ativo' : 'inativo'}) atualizado.`
    );

    const updated = await db.get<Record<string, unknown>>(
      'SELECT * FROM reseller_credit_packages WHERE id = ?',
      id
    );
    res.json(mapResellerCreditPackageRow(updated!));
  })
);

masterRouter.get(
  '/resellers/credit-transactions',
  requireMasterPermission('companies_read'),
  asyncHandler(async (req, res) => {
    await ensureResellerCreditsSchema();
    const resellerFilter =
      typeof req.query?.reseller_id === 'string' ? req.query.reseller_id.trim() : '';
    const typeFilter =
      typeof req.query?.type === 'string' ? req.query.type.trim() : '';

    const where: string[] = [];
    const params: unknown[] = [];
    if (resellerFilter) {
      where.push('t.reseller_id = ?');
      params.push(resellerFilter);
    }
    if (VALID_CREDIT_TX_TYPES.has(typeFilter as ResellerCreditTxType)) {
      where.push('t.type = ?');
      params.push(typeFilter);
    }

    const sql = `SELECT t.*, r.name as reseller_name, c.trade_name as company_name, p.name as package_name
       FROM reseller_credit_transactions t
       LEFT JOIN resellers r ON t.reseller_id = r.id
       LEFT JOIN companies c ON t.company_id = c.id
       LEFT JOIN reseller_credit_packages p ON t.package_id = p.id
       ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY t.created_at DESC
       LIMIT 200`;

    const rows = await db.all<Record<string, unknown>>(sql, ...params);
    res.json(rows.map(mapResellerCreditTransactionRow));
  })
);

masterRouter.post(
  '/resellers/:id/credits/recharge',
  requireMasterPermission('companies_write'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    await ensureResellerCreditsSchema();
    const resellerId = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
    const packageId = typeof req.body?.package_id === 'string' ? req.body.package_id.trim() : '';
    const rawType = typeof req.body?.type === 'string' ? req.body.type.trim().toLowerCase() : '';
    const rawDescription =
      typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 300) : '';
    const rawAmountPaid = req.body?.amount_paid;
    const suppliedAmountPaid =
      rawAmountPaid !== undefined && rawAmountPaid !== null && rawAmountPaid !== ''
        ? Number(rawAmountPaid)
        : null;

    if (suppliedAmountPaid !== null && (!Number.isFinite(suppliedAmountPaid) || suppliedAmountPaid < 0)) {
      res.status(400).json({ error: 'Valor pago inválido.' });
      return;
    }

    const actor = getActorMeta(req);

    try {
      const result = await db.transaction(async (tx) => {
        const resellerRow = await tx.get<Record<string, unknown>>(
          'SELECT * FROM resellers WHERE id = ?',
          resellerId
        );
        if (!resellerRow) {
          throw new CreditOpError(404, 'Revendedor não encontrado.');
        }

        let txType: ResellerCreditTxType = 'recarga';
        let delta = 0;
        let amountPaid: number | null = null;
        let usedPackageId: string | null = null;
        let description = rawDescription;

        if (packageId) {
          const pkgRow = await tx.get<Record<string, unknown>>(
            'SELECT * FROM reseller_credit_packages WHERE id = ?',
            packageId
          );
          if (!pkgRow) {
            throw new CreditOpError(404, 'Pacote de créditos não encontrado.');
          }
          const pkg = mapResellerCreditPackageRow(pkgRow);
          if (!pkg.active) {
            throw new CreditOpError(400, 'Este pacote de créditos está inativo.');
          }
          txType = 'recarga';
          delta = pkg.credits;
          amountPaid = suppliedAmountPaid !== null ? Number(suppliedAmountPaid.toFixed(2)) : pkg.price_brl;
          usedPackageId = pkg.id;
          description =
            description || `Recarga via ${pkg.name} (+${pkg.credits} créditos · R$ ${amountPaid.toFixed(2)})`;
        } else {
          const manualAmount = Number(req.body?.amount);
          if (!Number.isInteger(manualAmount) || manualAmount === 0 || Math.abs(manualAmount) > 100000) {
            throw new CreditOpError(
              400,
              'Informe uma quantidade inteira de créditos diferente de zero (entre -100000 e 100000).'
            );
          }
          txType = rawType === 'ajuste' || manualAmount < 0 ? 'ajuste' : 'recarga';
          delta = manualAmount;
          amountPaid = suppliedAmountPaid !== null ? Number(suppliedAmountPaid.toFixed(2)) : null;
          description =
            description ||
            (txType === 'recarga'
              ? `Recarga avulsa (+${delta} créditos)`
              : `Ajuste manual (${delta > 0 ? `+${delta}` : delta} créditos)`);
        }

        const nowIso = new Date().toISOString();
        const upd =
          delta < 0
            ? await tx.run(
                `UPDATE resellers
                 SET credit_balance = credit_balance + ?, updated_at = ?
                 WHERE id = ? AND credit_balance + ? >= 0`,
                delta,
                nowIso,
                resellerId,
                delta
              )
            : await tx.run(
                `UPDATE resellers
                 SET credit_balance = credit_balance + ?, updated_at = ?
                 WHERE id = ?`,
                delta,
                nowIso,
                resellerId
              );

        if (!upd.changes) {
          throw new CreditOpError(
            400,
            'Saldo insuficiente para aplicar ajuste negativo. O saldo não pode ficar menor que zero.'
          );
        }

        const txId = `rctx_${crypto.randomUUID().slice(0, 12)}`;
        await tx.run(
          `INSERT INTO reseller_credit_transactions (
             id, reseller_id, company_id, package_id, type, amount, amount_paid, description, created_at
           ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)`,
          txId,
          resellerId,
          usedPackageId,
          txType,
          delta,
          amountPaid,
          description,
          nowIso
        );

        await logAudit(
          null,
          actor.name,
          actor.role,
          txType === 'recarga' ? 'Recarga de Créditos (Revendedor)' : 'Ajuste de Créditos (Revendedor)',
          `Revendedor "${String(resellerRow.name)}": ${delta > 0 ? `+${delta}` : delta} créditos. ${description}`,
          tx
        );

        const updatedReseller = await tx.get<Record<string, unknown>>(
          `SELECT r.*,
            (SELECT COUNT(*) FROM companies c WHERE c.reseller_id = r.id) as companies_count,
            (SELECT COUNT(*) FROM companies c WHERE c.reseller_id = r.id AND c.status = 'active') as active_companies_count,
            (SELECT COALESCE(SUM(rc.valor_comissao), 0) FROM reseller_commissions rc WHERE rc.reseller_id = r.id AND rc.status = 'pendente') as pending_commission_total,
            (SELECT COALESCE(SUM(rc.valor_comissao), 0) FROM reseller_commissions rc WHERE rc.reseller_id = r.id AND rc.status = 'pago') as paid_commission_total
           FROM resellers r WHERE r.id = ?`,
          resellerId
        );
        const createdTx = await tx.get<Record<string, unknown>>(
          `SELECT t.*, r.name as reseller_name, c.trade_name as company_name, p.name as package_name
           FROM reseller_credit_transactions t
           LEFT JOIN resellers r ON t.reseller_id = r.id
           LEFT JOIN companies c ON t.company_id = c.id
           LEFT JOIN reseller_credit_packages p ON t.package_id = p.id
           WHERE t.id = ?`,
          txId
        );

        return {
          reseller: mapResellerRow(updatedReseller!),
          transaction: mapResellerCreditTransactionRow(createdTx!),
        };
      });

      res.status(201).json(result);
    } catch (err) {
      if (err instanceof CreditOpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      throw err;
    }
  })
);

// ---------------------------------------------------------------------------
// Billing Automation & Plan Limit Standardization
// ---------------------------------------------------------------------------

masterRouter.get(
  '/billing/settings',
  requireMasterPermission('billing_read'),
  asyncHandler(async (_req, res) => {
    res.json(await getBillingConfigState());
  })
);

masterRouter.patch(
  '/billing/settings',
  requireMasterPermission('billing_sync'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const rawGrace = Number(req.body?.billing_grace_days);
    if (!Number.isFinite(rawGrace) || rawGrace < 0 || rawGrace > 60) {
      res.status(400).json({ error: 'Informe um prazo de carência entre 0 e 60 dias.' });
      return;
    }
    const saved = await updateBillingGraceDays(rawGrace);
    const actor = getActorMeta(req);
    await logAudit(
      null,
      actor.name,
      actor.role,
      'Carência de cobrança atualizada',
      `Prazo de carência antes da suspensão automática ajustado para ${saved} dia(s).`
    );
    res.json({ billing_grace_days: saved });
  })
);

masterRouter.post(
  '/billing/run-sweep',
  requireMasterPermission('billing_sync'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const dryRun = req.body?.dryRun !== false;
    const actor = getActorMeta(req);
    const result = await runBillingSweep({
      dryRun,
      actorName: actor.name,
      actorRole: actor.role,
    });
    if (!dryRun) {
      await logAudit(
        null,
        actor.name,
        actor.role,
        'Rotina de vencimento executada',
        `Verificadas ${result.checked_companies} empresa(s): ${result.marked_past_due} vencida(s), ${result.suspended_after_grace} suspensa(s), ${result.notices_registered} aviso(s) registrado(s).`
      );
    }
    res.json(result);
  })
);

masterRouter.post(
  '/plans/:id/standardize-limits',
  requireMasterPermission('plans_write'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const planRow = await db.get<Record<string, unknown>>('SELECT * FROM plans WHERE id = ?', id);
    if (!planRow) {
      res.status(404).json({ error: 'Plano não encontrado.' });
      return;
    }
    const plan = mapPlanRow(planRow);
    const result = await db.run(
      `UPDATE companies
       SET max_users = ?, max_products = ?, subscription_synced_at = NULL
       WHERE plan_id = ? AND (limit_override_reason IS NULL OR TRIM(limit_override_reason) = '')`,
      plan.max_users,
      plan.max_products,
      plan.id
    );
    const actor = getActorMeta(req);
    await logAudit(
      null,
      actor.name,
      actor.role,
      'Limites padronizados por plano',
      `Plano "${plan.name}": ${result.changes} empresa(s) sem exceção manual atualizada(s) para ${plan.max_users} usuários e ${plan.max_products} itens.`
    );
    res.json({
      ok: true,
      plan_id: plan.id,
      plan_name: plan.name,
      updated_companies: result.changes,
    });
  })
);

// ---------------------------------------------------------------------------
// 2FA (TOTP) for Root Master & Internal Team Members
// ---------------------------------------------------------------------------

masterRouter.get(
  '/security/2fa/status',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const ctx = req.masterContext;
    if (!ctx) {
      res.status(403).json({ error: 'Não autorizado.' });
      return;
    }
    if (ctx.isRootMaster) {
      const row = await db.get<{ master_totp_enabled?: number; master_totp_recovery_json?: string }>(
        'SELECT master_totp_enabled, master_totp_recovery_json FROM platform_config WHERE id = 1'
      );
      let recoveryCount = 0;
      try {
        const list = JSON.parse(String(row?.master_totp_recovery_json || '[]'));
        recoveryCount = Array.isArray(list) ? list.length : 0;
      } catch {}
      res.json({
        enabled: Boolean(Number(row?.master_totp_enabled || 0)),
        recovery_codes_remaining: recoveryCount,
        account_label: req.auth?.email || 'Master Principal',
      });
      return;
    }

    const row = await db.get<{ totp_enabled?: number; totp_recovery_json?: string }>(
      'SELECT totp_enabled, totp_recovery_json FROM platform_team_members WHERE id = ?',
      ctx.teamMember!.id
    );
    let recoveryCount = 0;
    try {
      const list = JSON.parse(String(row?.totp_recovery_json || '[]'));
      recoveryCount = Array.isArray(list) ? list.length : 0;
    } catch {}
    res.json({
      enabled: Boolean(Number(row?.totp_enabled || 0)),
      recovery_codes_remaining: recoveryCount,
      account_label: ctx.teamMember!.email,
    });
  })
);

masterRouter.post(
  '/security/2fa/setup',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const ctx = req.masterContext;
    if (!ctx) {
      res.status(403).json({ error: 'Não autorizado.' });
      return;
    }
    const secret = generateTotpSecret();
    const accountName = ctx.isRootMaster ? req.auth?.email || 'master@upvendas.com' : ctx.teamMember!.email;
    const otpauthUri = buildOtpauthUri({ secret, accountName, issuer: 'UP Vendas' });

    // Store pending secret with totp_enabled = 0 until verified
    if (ctx.isRootMaster) {
      await db.run(
        'UPDATE platform_config SET master_totp_secret = ?, master_totp_enabled = 0 WHERE id = 1',
        secret
      );
    } else {
      await db.run(
        'UPDATE platform_team_members SET totp_secret = ?, totp_enabled = 0 WHERE id = ?',
        secret,
        ctx.teamMember!.id
      );
    }

    res.json({
      secret,
      otpauth_uri: otpauthUri,
      account_label: accountName,
    });
  })
);

masterRouter.post(
  '/security/2fa/enable',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const ctx = req.masterContext;
    if (!ctx) {
      res.status(403).json({ error: 'Não autorizado.' });
      return;
    }
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!/^\d{6}$/.test(code)) {
      res.status(400).json({ error: 'Informe o código de 6 dígitos gerado pelo aplicativo autenticador.' });
      return;
    }

    let secret = '';
    if (ctx.isRootMaster) {
      const row = await db.get<{ master_totp_secret?: string }>(
        'SELECT master_totp_secret FROM platform_config WHERE id = 1'
      );
      secret = String(row?.master_totp_secret || '');
    } else {
      const row = await db.get<{ totp_secret?: string }>(
        'SELECT totp_secret FROM platform_team_members WHERE id = ?',
        ctx.teamMember!.id
      );
      secret = String(row?.totp_secret || '');
    }

    if (!secret || !verifyTotpCode(secret, code)) {
      res.status(400).json({ error: 'Código 2FA inválido. Confira o horário do aparelho e tente novamente.' });
      return;
    }

    const recoveryCodes = generateRecoveryCodes(8);
    const hashedCodes = JSON.stringify(recoveryCodes.map(hashRecoveryCode));

    if (ctx.isRootMaster) {
      await db.run(
        'UPDATE platform_config SET master_totp_enabled = 1, master_totp_recovery_json = ? WHERE id = 1',
        hashedCodes
      );
    } else {
      await db.run(
        'UPDATE platform_team_members SET totp_enabled = 1, totp_recovery_json = ? WHERE id = ?',
        hashedCodes,
        ctx.teamMember!.id
      );
    }

    const actor = getActorMeta(req);
    await logAudit(null, actor.name, actor.role, '2FA ativado', 'Autenticação em dois fatores (TOTP) ativada para esta conta.');

    res.json({
      enabled: true,
      recovery_codes: recoveryCodes,
    });
  })
);

masterRouter.post(
  '/security/2fa/disable',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const ctx = req.masterContext;
    if (!ctx) {
      res.status(403).json({ error: 'Não autorizado.' });
      return;
    }
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!code) {
      res.status(400).json({ error: 'Informe um código 2FA ou código de recuperação para desativar.' });
      return;
    }

    let secret = '';
    let recoveryJson = '[]';
    if (ctx.isRootMaster) {
      const row = await db.get<{ master_totp_secret?: string; master_totp_recovery_json?: string }>(
        'SELECT master_totp_secret, master_totp_recovery_json FROM platform_config WHERE id = 1'
      );
      secret = String(row?.master_totp_secret || '');
      recoveryJson = String(row?.master_totp_recovery_json || '[]');
    } else {
      const row = await db.get<{ totp_secret?: string; totp_recovery_json?: string }>(
        'SELECT totp_secret, totp_recovery_json FROM platform_team_members WHERE id = ?',
        ctx.teamMember!.id
      );
      secret = String(row?.totp_secret || '');
      recoveryJson = String(row?.totp_recovery_json || '[]');
    }

    const validTotp = verifyTotpCode(secret, code);
    const validRecovery = !validTotp && verifyAndConsumeRecoveryCode(recoveryJson, code).valid;
    if (!validTotp && !validRecovery) {
      res.status(401).json({ error: 'Código 2FA ou de recuperação inválido.' });
      return;
    }

    if (ctx.isRootMaster) {
      await db.run(
        "UPDATE platform_config SET master_totp_enabled = 0, master_totp_secret = '', master_totp_recovery_json = '[]' WHERE id = 1"
      );
    } else {
      await db.run(
        "UPDATE platform_team_members SET totp_enabled = 0, totp_secret = '', totp_recovery_json = '[]' WHERE id = ?",
        ctx.teamMember!.id
      );
    }

    const actor = getActorMeta(req);
    await logAudit(null, actor.name, actor.role, '2FA desativado', 'Autenticação em dois fatores (TOTP) desativada para esta conta.');

    res.json({ enabled: false });
  })
);


