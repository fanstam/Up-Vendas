import crypto from 'crypto';
import type { ResellerCreditOrder, ResellerCreditOrderStatus, ResellerCreditTransaction } from '../../src/types/pos.js';
import {
  db,
  ensureResellerCreditsSchema,
  logAudit,
  mapResellerCreditOrderRow,
  mapResellerCreditTransactionRow,
} from '../db.js';
import { isValidMpResourceId, safeLogInfo, safeLogWarn } from '../utils/safeLog.js';
import { fetchMercadoPagoPayment } from './mercadoPagoService.js';

function mapMpStatusToOrderStatus(mpStatus: string): ResellerCreditOrderStatus {
  const s = mpStatus.trim().toLowerCase();
  if (s === 'approved' || s === 'authorized') return 'approved';
  if (s === 'rejected') return 'rejected';
  if (s === 'cancelled' || s === 'refunded' || s === 'charged_back') return 'cancelled';
  if (s === 'expired') return 'expired';
  return 'pending';
}

function parseResellerExternalRef(ref: string): {
  orderId: string;
  resellerId: string;
  packageId: string;
} | null {
  if (!ref || !ref.startsWith('reseller_credit|')) return null;
  const parts = ref.split('|');
  if (parts.length < 4 || !parts[1] || !parts[2] || !parts[3]) return null;
  return {
    orderId: parts[1].trim(),
    resellerId: parts[2].trim(),
    packageId: parts[3].trim(),
  };
}

export type SettleResellerOrderResult =
  | { handled: false }
  | {
      handled: true;
      order: ResellerCreditOrder;
      creditBalance: number;
      newlyApproved: boolean;
      transaction?: ResellerCreditTransaction;
    };

export async function settleResellerCreditPayment(paymentId: string): Promise<SettleResellerOrderResult> {
  const cleanPaymentId = String(paymentId || '').trim();
  if (!isValidMpResourceId(cleanPaymentId)) {
    return { handled: false };
  }

  await ensureResellerCreditsSchema();

  // Always verify the real payment state directly on the Mercado Pago API
  const payment = await fetchMercadoPagoPayment(cleanPaymentId);

  const metaOrderType = String(payment.metadata?.order_type || '').trim();
  const parsedRef = parseResellerExternalRef(payment.external_reference);
  const metaOrderId =
    metaOrderType === 'reseller_credit' && typeof payment.metadata?.order_id === 'string'
      ? payment.metadata.order_id.trim()
      : '';

  const candidateOrderId = parsedRef?.orderId || metaOrderId;

  const existingOrderRow = candidateOrderId
    ? await db.get<Record<string, unknown>>(
        `SELECT o.*, p.name as package_name
         FROM reseller_credit_orders o
         LEFT JOIN reseller_credit_packages p ON o.package_id = p.id
         WHERE o.id = ? OR o.mp_payment_id = ?
         LIMIT 1`,
        candidateOrderId,
        cleanPaymentId
      )
    : await db.get<Record<string, unknown>>(
        `SELECT o.*, p.name as package_name
         FROM reseller_credit_orders o
         LEFT JOIN reseller_credit_packages p ON o.package_id = p.id
         WHERE o.mp_payment_id = ?
         LIMIT 1`,
        cleanPaymentId
      );

  if (!existingOrderRow) {
    return { handled: false };
  }

  const order = mapResellerCreditOrderRow(existingOrderRow);
  const nextStatus = mapMpStatusToOrderStatus(payment.status);

  // Verify amount consistency before granting credits
  if (nextStatus === 'approved') {
    const paid = Number(payment.transaction_amount || 0);
    if (!Number.isFinite(paid) || Math.abs(paid - order.amount_brl) > 0.05) {
      safeLogWarn('MP_RESELLER_AMOUNT_MISMATCH', 'Valor pago divergente do pedido de créditos.', {
        orderId: order.id,
        expected: order.amount_brl,
        paid,
        paymentId: cleanPaymentId,
      });
      const resellerRow = await db.get<{ credit_balance: number }>(
        'SELECT credit_balance FROM resellers WHERE id = ?',
        order.reseller_id
      );
      return {
        handled: true,
        order,
        creditBalance: Math.max(0, Math.trunc(Number(resellerRow?.credit_balance ?? 0))),
        newlyApproved: false,
      };
    }
  }

  return db.transaction(async (tx) => {
    const nowIso = new Date().toISOString();
    let newlyApproved = false;
    let createdTx: ResellerCreditTransaction | undefined;

    if (nextStatus === 'approved') {
      // Atomic transition prevents duplicate credits under concurrent webhook + polling calls
      const transition = await tx.run(
        `UPDATE reseller_credit_orders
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

        await tx.run(
          `UPDATE resellers
           SET credit_balance = credit_balance + ?, updated_at = ?
           WHERE id = ?`,
          order.credits_amount,
          nowIso,
          order.reseller_id
        );

        const txId = `rctx_${crypto.randomUUID().slice(0, 12)}`;
        const pkgLabel = order.package_name || 'Pacote de Créditos';
        const description = `Recarga PIX aprovada · ${pkgLabel} (+${order.credits_amount} créditos · MP #${cleanPaymentId})`;

        await tx.run(
          `INSERT INTO reseller_credit_transactions (
             id, reseller_id, company_id, package_id, type, amount, amount_paid, description, created_at
           ) VALUES (?, ?, NULL, ?, 'recarga', ?, ?, ?, ?)`,
          txId,
          order.reseller_id,
          order.package_id,
          order.credits_amount,
          order.amount_brl,
          description,
          nowIso
        );

        await logAudit(
          null,
          'Mercado Pago (PIX)',
          'webhook',
          'Recarga PIX de Revendedor Aprovada',
          `${description} · Pedido ${order.id}.`,
          tx
        );

        const txRow = await tx.get<Record<string, unknown>>(
          `SELECT t.*, p.name as package_name
           FROM reseller_credit_transactions t
           LEFT JOIN reseller_credit_packages p ON t.package_id = p.id
           WHERE t.id = ?`,
          txId
        );
        if (txRow) {
          createdTx = mapResellerCreditTransactionRow(txRow);
        }

        safeLogInfo('MP_RESELLER_ORDER_APPROVED', 'Pedido PIX de revendedor aprovado e creditado.', {
          orderId: order.id,
          resellerId: order.reseller_id,
          credits: order.credits_amount,
          paymentId: cleanPaymentId,
        });
      }
    } else if (nextStatus !== 'pending') {
      await tx.run(
        `UPDATE reseller_credit_orders
         SET status = ?, mp_payment_id = COALESCE(mp_payment_id, ?)
         WHERE id = ? AND status = 'pending'`,
        nextStatus,
        cleanPaymentId,
        order.id
      );
    }

    const updatedOrderRow = await tx.get<Record<string, unknown>>(
      `SELECT o.*, p.name as package_name
       FROM reseller_credit_orders o
       LEFT JOIN reseller_credit_packages p ON o.package_id = p.id
       WHERE o.id = ?`,
      order.id
    );
    const updatedResellerRow = await tx.get<{ credit_balance: number }>(
      'SELECT credit_balance FROM resellers WHERE id = ?',
      order.reseller_id
    );

    return {
      handled: true,
      order: mapResellerCreditOrderRow(updatedOrderRow!),
      creditBalance: Math.max(0, Math.trunc(Number(updatedResellerRow?.credit_balance ?? 0))),
      newlyApproved,
      ...(createdTx ? { transaction: createdTx } : {}),
    };
  });
}
