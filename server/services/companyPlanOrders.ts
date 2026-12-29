import crypto from 'crypto';
import type { CompanyPlanOrder, CompanyPlanOrderStatus, SubscriptionStatus } from '../../src/types/pos.js';
import {
  db,
  ensureCompanyPlanOrdersSchema,
  logAudit,
  mapCompanyPlanOrderRow,
  mapPlanRow,
} from '../db.js';
import { isValidMpResourceId, safeLogInfo, safeLogWarn } from '../utils/safeLog.js';
import { fetchMercadoPagoPayment } from './mercadoPagoService.js';

function mapMpStatusToOrderStatus(mpStatus: string): CompanyPlanOrderStatus {
  const s = mpStatus.trim().toLowerCase();
  if (s === 'approved' || s === 'authorized') return 'approved';
  if (s === 'rejected') return 'rejected';
  if (s === 'cancelled' || s === 'refunded' || s === 'charged_back') return 'cancelled';
  if (s === 'expired') return 'expired';
  return 'pending';
}

function parseCompanyOrderExternalRef(ref: string): string | null {
  if (!ref) return null;
  if (ref.startsWith('company_order:')) {
    const id = ref.slice('company_order:'.length).trim();
    return id || null;
  }
  return null;
}

export interface CompanySubscriptionSnapshot {
  id: string;
  plan_id: string;
  plan_name: string;
  subscription_status: SubscriptionStatus;
  subscription_expires_at: string | null;
  max_users: number;
  max_products: number;
  max_monthly_sales?: number;
  features?: Record<string, boolean>;
  subscription_synced_at: string | null;
}

export type SettleCompanyPlanOrderResult =
  | { handled: false }
  | {
      handled: true;
      order: CompanyPlanOrder;
      company?: CompanySubscriptionSnapshot;
      newlyApproved: boolean;
    };

export async function getCompanySubscriptionSnapshot(
  companyId: string,
  executor: {
    get: <T>(sql: string, ...params: unknown[]) => Promise<T | undefined>;
  } = db
): Promise<CompanySubscriptionSnapshot | undefined> {
  const row = await executor.get<Record<string, unknown>>(
    `SELECT c.id, c.plan_id, c.subscription_status, c.subscription_expires_at,
            c.max_users, c.max_products, c.features_json, c.subscription_synced_at,
            p.name as plan_name, p.max_monthly_sales as max_monthly_sales
     FROM companies c
     LEFT JOIN plans p ON c.plan_id = p.id
     WHERE c.id = ?`,
    companyId
  );
  if (!row) return undefined;
  let features: Record<string, boolean> | undefined;
  try {
    const parsed = JSON.parse(String(row.features_json || '{}'));
    if (parsed && typeof parsed === 'object') {
      features = parsed as Record<string, boolean>;
    }
  } catch {
    features = undefined;
  }
  const rawSub = String(row.subscription_status || 'active');
  const subscriptionStatus: SubscriptionStatus =
    rawSub === 'trial' || rawSub === 'pending' || rawSub === 'past_due' || rawSub === 'cancelled'
      ? rawSub
      : 'active';

  return {
    id: String(row.id),
    plan_id: String(row.plan_id || ''),
    plan_name: String(row.plan_name || row.plan_id || ''),
    subscription_status: subscriptionStatus,
    subscription_expires_at: row.subscription_expires_at ? String(row.subscription_expires_at) : null,
    max_users: Number(row.max_users ?? 0),
    max_products: Number(row.max_products ?? 0),
    max_monthly_sales: row.max_monthly_sales !== undefined ? Number(row.max_monthly_sales) : undefined,
    features,
    subscription_synced_at: row.subscription_synced_at ? String(row.subscription_synced_at) : null,
  };
}

export async function settleCompanyPlanPayment(paymentId: string): Promise<SettleCompanyPlanOrderResult> {
  const cleanPaymentId = String(paymentId || '').trim();
  if (!isValidMpResourceId(cleanPaymentId)) {
    return { handled: false };
  }

  await ensureCompanyPlanOrdersSchema();

  // Always verify the real payment state directly on the Mercado Pago API
  const payment = await fetchMercadoPagoPayment(cleanPaymentId);

  const metaOrderType = String(payment.metadata?.order_type || '').trim();
  const parsedOrderId = parseCompanyOrderExternalRef(payment.external_reference);
  const metaOrderId =
    metaOrderType === 'company_plan' && typeof payment.metadata?.order_id === 'string'
      ? payment.metadata.order_id.trim()
      : '';

  const candidateOrderId = parsedOrderId || metaOrderId;

  const existingOrderRow = candidateOrderId
    ? await db.get<Record<string, unknown>>(
        `SELECT o.*, p.name as plan_name
         FROM company_plan_orders o
         LEFT JOIN plans p ON o.plan_id = p.id
         WHERE o.id = ? OR o.mp_payment_id = ?
         LIMIT 1`,
        candidateOrderId,
        cleanPaymentId
      )
    : await db.get<Record<string, unknown>>(
        `SELECT o.*, p.name as plan_name
         FROM company_plan_orders o
         LEFT JOIN plans p ON o.plan_id = p.id
         WHERE o.mp_payment_id = ?
         LIMIT 1`,
        cleanPaymentId
      );

  if (!existingOrderRow) {
    return { handled: false };
  }

  const order = mapCompanyPlanOrderRow(existingOrderRow);
  const nextStatus = mapMpStatusToOrderStatus(payment.status);

  // Verify amount consistency before activating/renewing the company subscription
  if (nextStatus === 'approved') {
    const paid = Number(payment.transaction_amount || 0);
    if (!Number.isFinite(paid) || Math.abs(paid - order.amount_brl) > 0.05) {
      safeLogWarn('MP_COMPANY_PLAN_AMOUNT_MISMATCH', 'Valor pago divergente do pedido PIX de plano.', {
        orderId: order.id,
        companyId: order.company_id,
        expected: order.amount_brl,
        paid,
        paymentId: cleanPaymentId,
      });
      const companySnap = await getCompanySubscriptionSnapshot(order.company_id);
      return {
        handled: true,
        order,
        company: companySnap,
        newlyApproved: false,
      };
    }
  }

  return db.transaction(async (tx) => {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    let newlyApproved = false;

    if (nextStatus === 'approved') {
      // Atomic transition guarantees +30 days is applied exactly once even under concurrent webhook + polling
      const transition = await tx.run(
        `UPDATE company_plan_orders
         SET status = 'approved',
             approved_at = COALESCE(approved_at, ?),
             mp_payment_id = COALESCE(mp_payment_id, ?)
         WHERE id = ?
           AND status != 'approved'
           AND (mp_payment_id IS NULL OR mp_payment_id = ?)`,
        nowIso,
        cleanPaymentId,
        order.id,
        cleanPaymentId
      );

      if (transition.changes === 1) {
        newlyApproved = true;

        const [companyRow, planRow] = await Promise.all([
          tx.get<Record<string, unknown>>(
            'SELECT id, subscription_expires_at, trade_name FROM companies WHERE id = ?',
            order.company_id
          ),
          tx.get<Record<string, unknown>>(
            'SELECT * FROM plans WHERE id = ?',
            order.plan_id
          ),
        ]);

        if (companyRow && planRow) {
          const plan = mapPlanRow(planRow);
          const existingExpRaw = companyRow.subscription_expires_at
            ? String(companyRow.subscription_expires_at)
            : '';
          const existingExpMs = existingExpRaw ? Date.parse(existingExpRaw) : NaN;
          const baseMs = Number.isFinite(existingExpMs) && existingExpMs > nowMs ? existingExpMs : nowMs;
          const periodStart = new Date(baseMs).toISOString();
          const newExpiresAt = new Date(baseMs + 30 * 86400_000).toISOString();

          await tx.run(
            `UPDATE companies
             SET plan_id = ?,
                 max_users = ?,
                 max_products = ?,
                 features_json = ?,
                 status = 'active',
                 subscription_status = 'active',
                 subscription_expires_at = ?,
                 grace_suspended_at = NULL,
                 last_billing_notice_stage = '',
                 last_billing_notice_at = NULL,
                 last_billing_notice_for_expiry = NULL,
                 mp_last_payment_id = ?,
                 subscription_synced_at = NULL
             WHERE id = ?`,
            plan.id,
            plan.max_users,
            plan.max_products,
            JSON.stringify(plan.default_features),
            newExpiresAt,
            cleanPaymentId,
            order.company_id
          );

          // Record matching approved invoice so billing history stays complete
          const invoiceId = `fat_pix_${order.id.slice(-10)}_${crypto.randomBytes(2).toString('hex')}`;
          const existingInv = await tx.get<{ id: string }>(
            'SELECT id FROM subscription_invoices WHERE mp_payment_id = ? LIMIT 1',
            cleanPaymentId
          );
          if (!existingInv) {
            await tx.run(
              `INSERT INTO subscription_invoices (
                 id, company_id, plan_id, plan_name, amount, billing_type, status,
                 mp_payment_id, mp_preference_id, mp_preapproval_id, external_reference,
                 checkout_url, pix_qr_code, pix_qr_code_base64, pix_expiration,
                 period_start, period_end, firestore_synced, created_at, updated_at
               ) VALUES (?, ?, ?, ?, ?, 'pix', 'approved', ?, '', '', ?, '', ?, ?, ?, ?, ?, 0, ?, ?)`,
              invoiceId,
              order.company_id,
              plan.id,
              plan.name,
              order.amount_brl,
              cleanPaymentId,
              `company_order:${order.id}`,
              order.qr_code,
              order.qr_code_base64,
              order.expires_at,
              periodStart,
              newExpiresAt,
              nowIso,
              nowIso
            );
          }

          const actionLabel = order.action === 'renew' ? 'Renovação PIX' : 'Assinatura PIX';
          await logAudit(
            order.company_id,
            'Mercado Pago (PIX)',
            'webhook',
            `${actionLabel} de Plano Aprovada`,
            `Plano ${plan.name} confirmado via PIX (MP #${cleanPaymentId} · Pedido ${order.id}). Vigência estendida até ${newExpiresAt.slice(0, 10)}.`,
            tx
          );

          safeLogInfo('MP_COMPANY_PLAN_APPROVED', 'Pedido PIX de plano aprovado e +30 dias aplicados.', {
            orderId: order.id,
            companyId: order.company_id,
            planId: plan.id,
            action: order.action,
            paymentId: cleanPaymentId,
            newExpiresAt,
          });
        }
      }
    } else if (nextStatus !== 'pending') {
      await tx.run(
        `UPDATE company_plan_orders
         SET status = ?, mp_payment_id = COALESCE(mp_payment_id, ?)
         WHERE id = ? AND status = 'pending'`,
        nextStatus,
        cleanPaymentId,
        order.id
      );
    }

    const updatedOrderRow = await tx.get<Record<string, unknown>>(
      `SELECT o.*, p.name as plan_name
       FROM company_plan_orders o
       LEFT JOIN plans p ON o.plan_id = p.id
       WHERE o.id = ?`,
      order.id
    );
    const updatedCompany = await getCompanySubscriptionSnapshot(order.company_id, tx);

    return {
      handled: true,
      order: mapCompanyPlanOrderRow(updatedOrderRow!),
      company: updatedCompany,
      newlyApproved,
    };
  });
}
