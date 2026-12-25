import crypto from 'crypto';
import { Router } from 'express';
import { type AuthenticatedRequest, requireAuth, requireReseller } from '../auth.js';
import {
  db,
  ensureCompanyResellerColumn,
  ensureResellerCreditsSchema,
  logAudit,
  mapResellerCommissionRow,
  mapResellerCreditOrderRow,
  mapResellerCreditPackageRow,
  mapResellerCreditTransactionRow,
  mapResellerRow,
} from '../db.js';
import { createRateLimiter } from '../middleware/security.js';
import { createResellerPixPayment, MercadoPagoError } from '../services/mercadoPagoService.js';
import { settleResellerCreditPayment } from '../services/resellerCreditOrders.js';
import { RESELLER_CREDIT_PLANS, resolveResellerCreditPlan } from '../../src/types/pos.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { safeLogError, safeLogWarn } from '../utils/safeLog.js';

const pixCheckoutLimiter = createRateLimiter({
  name: 'reseller_pix_checkout',
  windowMs: 60_000,
  maxRequests: 15,
});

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
                c.credit_plan,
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
