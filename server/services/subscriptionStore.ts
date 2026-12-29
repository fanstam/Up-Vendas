import crypto from 'crypto';
import type { Company, Plan, SubscriptionInvoice, SubscriptionStatus } from '../../src/types/pos.js';
import { type DbQueryExecutor, db, logAudit, mapCompanyRow, mapPlanRow } from '../db.js';
import { safeLogError, safeLogWarn } from '../utils/safeLog.js';

export interface CreateInvoiceInput {
  id: string;
  companyId: string;
  planId: string;
  planName: string;
  amount: number;
  billingType: 'pix' | 'checkout' | 'recurring';
  status: SubscriptionInvoice['status'];
  mpPaymentId?: string;
  mpPreferenceId?: string;
  mpPreapprovalId?: string;
  externalReference: string;
  checkoutUrl?: string;
  pixQrCode?: string;
  pixQrCodeBase64?: string;
  pixExpiration?: string | null;
}

export interface WebhookTransitionInput {
  eventKey: string;
  topic: string;
  resourceId: string;
  action?: string;
  companyId: string;
  planId: string;
  invoiceId?: string;
  billingType?: 'pix' | 'checkout' | 'recurring';
  mpPaymentId?: string;
  mpPreapprovalId?: string;
  mpAmount?: number;
  mpStatus: 'approved' | 'authorized' | 'pending' | 'in_process' | 'rejected' | 'paused' | 'cancelled' | 'refunded' | 'charged_back';
  externalReference: string;
}

export interface WebhookTransitionResult {
  duplicate: boolean;
  amountMismatch?: boolean;
  manualReview?: boolean;
  companyId: string;
  invoiceId: string | null;
  mpStatus?: WebhookTransitionInput['mpStatus'];
  invoiceStatus?: SubscriptionInvoice['status'] | null;
  subscriptionStatus: SubscriptionStatus | null;
  subscriptionExpiresAt: string | null;
}

export interface MasterSyncQueuePayload {
  plans: Plan[];
  companies: Company[];
  invoices: SubscriptionInvoice[];
  summary?: {
    total: number;
    approved: number;
    pending: number;
    rejected: number;
    cancelled: number;
    refunded: number;
    rejected_cancelled: number;
    unsynced: number;
    last_sync_at: string | null;
    last_sync_error: string;
  };
}

export interface SubscriptionStore {
  listPlans(): Promise<Plan[]>;
  getPlanById(planId: string, executor?: DbQueryExecutor): Promise<Plan | null>;
  getCompanyById(companyId: string, executor?: DbQueryExecutor): Promise<Company | null>;
  ensureActiveCompanyExpiry(companyId: string): Promise<Company | null>;
  createInvoice(input: CreateInvoiceInput): Promise<SubscriptionInvoice>;
  cancelPendingInvoicesForCompany(companyId: string, excludeInvoiceId?: string): Promise<number>;
  updateInvoicePixData(
    invoiceId: string,
    data: {
      mpPaymentId?: string;
      checkoutUrl?: string;
      pixQrCode?: string;
      pixQrCodeBase64?: string;
      pixExpiration?: string | null;
    }
  ): Promise<SubscriptionInvoice | null>;
  getInvoiceById(invoiceId: string, executor?: DbQueryExecutor): Promise<SubscriptionInvoice | null>;
  listInvoicesByCompany(companyId: string, limit?: number): Promise<SubscriptionInvoice[]>;
  applyWebhookPaymentTransition(input: WebhookTransitionInput): Promise<WebhookTransitionResult>;
  cancelCompanySubscription(companyId: string, actorName: string, actorRole: string, reason?: string): Promise<Company>;
  getMasterSyncQueue(): Promise<MasterSyncQueuePayload>;
  markSyncedToFirestore(companyIds: string[], invoiceIds: string[]): Promise<void>;
}

function mapInvoiceRow(row: Record<string, unknown>): SubscriptionInvoice {
  return {
    id: String(row.id),
    company_id: String(row.company_id),
    plan_id: String(row.plan_id),
    plan_name: String(row.plan_name),
    amount: Number(row.amount || 0),
    billing_type: (row.billing_type as SubscriptionInvoice['billing_type']) || 'checkout',
    status: (row.status as SubscriptionInvoice['status']) || 'pending',
    mp_payment_id: String(row.mp_payment_id || ''),
    mp_preference_id: String(row.mp_preference_id || ''),
    mp_preapproval_id: String(row.mp_preapproval_id || ''),
    external_reference: String(row.external_reference || ''),
    checkout_url: String(row.checkout_url || ''),
    pix_qr_code: String(row.pix_qr_code || ''),
    pix_qr_code_base64: row.pix_qr_code_base64 ? String(row.pix_qr_code_base64) : undefined,
    pix_expiration: row.pix_expiration ? String(row.pix_expiration) : null,
    period_start: row.period_start ? String(row.period_start) : null,
    period_end: row.period_end ? String(row.period_end) : null,
    firestore_synced: Boolean(row.firestore_synced),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function addDaysIso(baseIso: string | null | undefined, days: number): { startIso: string; endIso: string } {
  const nowMs = Date.now();
  const baseMs = baseIso ? Date.parse(baseIso) : NaN;
  const startMs = !Number.isNaN(baseMs) && baseMs > nowMs ? baseMs : nowMs;
  const endMs = startMs + days * 86400_000;
  return {
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
  };
}

class CloudSqlSubscriptionStore implements SubscriptionStore {
  async listPlans(): Promise<Plan[]> {
    const rows = await db.all<Record<string, unknown>>(
      `SELECT p.*, COUNT(c.id) as company_count
       FROM plans p
       LEFT JOIN companies c ON c.plan_id = p.id
       GROUP BY p.id
       ORDER BY p.price_monthly ASC`
    );
    return rows.map(mapPlanRow);
  }

  async getPlanById(planId: string, executor: DbQueryExecutor = db): Promise<Plan | null> {
    const row = await executor.get<Record<string, unknown>>('SELECT * FROM plans WHERE id = ?', planId);
    return row ? mapPlanRow(row) : null;
  }

  async getCompanyById(companyId: string, executor: DbQueryExecutor = db): Promise<Company | null> {
    const row = await executor.get<Record<string, unknown>>(
      `SELECT c.*, p.name as plan_name, p.max_monthly_sales as max_monthly_sales
       FROM companies c
       LEFT JOIN plans p ON c.plan_id = p.id
       WHERE c.id = ?`,
      companyId
    );
    return row ? mapCompanyRow(row) : null;
  }

  async ensureActiveCompanyExpiry(companyId: string): Promise<Company | null> {
    const company = await this.getCompanyById(companyId);
    if (!company) return null;

    const status = company.subscription_status || 'active';
    const parsed = company.subscription_expires_at ? Date.parse(company.subscription_expires_at) : NaN;
    if ((status === 'active' || status === 'trial') && (!company.subscription_expires_at || Number.isNaN(parsed))) {
      const defaultExpiry = addDaysIso(null, 30).endIso;
      await db.run(
        `UPDATE companies
         SET subscription_expires_at = ?, subscription_synced_at = NULL
         WHERE id = ? AND (subscription_expires_at IS NULL OR TRIM(subscription_expires_at) = '')`,
        defaultExpiry,
        company.id
      );
      return this.getCompanyById(company.id);
    }
    return company;
  }

  async createInvoice(input: CreateInvoiceInput): Promise<SubscriptionInvoice> {
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO subscription_invoices (
        id, company_id, plan_id, plan_name, amount, billing_type, status,
        mp_payment_id, mp_preference_id, mp_preapproval_id, external_reference,
        checkout_url, pix_qr_code, pix_qr_code_base64, pix_expiration,
        period_start, period_end, firestore_synced, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 0, ?, ?)`,
      input.id,
      input.companyId,
      input.planId,
      input.planName,
      Number(input.amount.toFixed(2)),
      input.billingType,
      input.status,
      input.mpPaymentId || '',
      input.mpPreferenceId || '',
      input.mpPreapprovalId || '',
      input.externalReference,
      input.checkoutUrl || '',
      input.pixQrCode || '',
      input.pixQrCodeBase64 || '',
      input.pixExpiration || null,
      now,
      now
    );

    const row = await db.get<Record<string, unknown>>('SELECT * FROM subscription_invoices WHERE id = ?', input.id);
    if (!row) {
      throw new Error('Falha ao recuperar fatura recém-criada.');
    }
    return mapInvoiceRow(row);
  }

  async cancelPendingInvoicesForCompany(companyId: string, excludeInvoiceId?: string): Promise<number> {
    const now = new Date().toISOString();
    const res = excludeInvoiceId
      ? await db.run(
          `UPDATE subscription_invoices
           SET status = 'cancelled',
               firestore_synced = 0,
               updated_at = ?
           WHERE company_id = ? AND status = 'pending' AND id != ?`,
          now,
          companyId,
          excludeInvoiceId
        )
      : await db.run(
          `UPDATE subscription_invoices
           SET status = 'cancelled',
               firestore_synced = 0,
               updated_at = ?
           WHERE company_id = ? AND status = 'pending'`,
          now,
          companyId
        );
    return Number(res.changes || 0);
  }

  async updateInvoicePixData(
    invoiceId: string,
    data: {
      mpPaymentId?: string;
      checkoutUrl?: string;
      pixQrCode?: string;
      pixQrCodeBase64?: string;
      pixExpiration?: string | null;
    }
  ): Promise<SubscriptionInvoice | null> {
    const now = new Date().toISOString();
    await db.run(
      `UPDATE subscription_invoices
       SET mp_payment_id = COALESCE(NULLIF(?, ''), mp_payment_id),
           checkout_url = COALESCE(NULLIF(?, ''), checkout_url),
           pix_qr_code = COALESCE(NULLIF(?, ''), pix_qr_code),
           pix_qr_code_base64 = COALESCE(NULLIF(?, ''), pix_qr_code_base64),
           pix_expiration = COALESCE(?, pix_expiration),
           firestore_synced = 0,
           updated_at = ?
       WHERE id = ?`,
      data.mpPaymentId || '',
      data.checkoutUrl || '',
      data.pixQrCode || '',
      data.pixQrCodeBase64 || '',
      data.pixExpiration ?? null,
      now,
      invoiceId
    );
    return this.getInvoiceById(invoiceId);
  }

  async getInvoiceById(invoiceId: string, executor: DbQueryExecutor = db): Promise<SubscriptionInvoice | null> {
    const row = await executor.get<Record<string, unknown>>(
      'SELECT * FROM subscription_invoices WHERE id = ?',
      invoiceId
    );
    return row ? mapInvoiceRow(row) : null;
  }

  async listInvoicesByCompany(companyId: string, limit = 30): Promise<SubscriptionInvoice[]> {
    const rows = await db.all<Record<string, unknown>>(
      'SELECT * FROM subscription_invoices WHERE company_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?',
      companyId,
      Math.min(100, Math.max(1, limit))
    );
    return rows.map(mapInvoiceRow);
  }

  async applyWebhookPaymentTransition(input: WebhookTransitionInput): Promise<WebhookTransitionResult> {
    const isUniqueOrBusyError = (err: unknown): { isUnique: boolean; isBusy: boolean } => {
      const msg = err instanceof Error ? err.message : String(err || '');
      const code = err && typeof err === 'object' ? String((err as Record<string, unknown>).code || '') : '';
      const combined = `${code} ${msg}`;
      return {
        isUnique: /unique constraint|sqlite_constraint|primary key|constraint failed/i.test(combined),
        isBusy: /sqlite_busy|database is locked|concurrent|busy/i.test(combined),
      };
    };

    const runTransitionTx = (): Promise<WebhookTransitionResult> =>
      db.transaction(async (tx) => {
        const existingEvent = await tx.get<{
          event_key: string;
          company_id: string | null;
          invoice_id: string | null;
          status_applied: string;
        }>(
          'SELECT event_key, company_id, invoice_id, status_applied FROM mp_webhook_events WHERE event_key = ?',
          input.eventKey
        );

        if (existingEvent) {
          const existingCompany = await this.getCompanyById(existingEvent.company_id || input.companyId, tx);
          const existingInvoice = existingEvent.invoice_id
            ? await this.getInvoiceById(existingEvent.invoice_id, tx)
            : null;
          return {
            duplicate: true,
            amountMismatch: existingEvent.status_applied === 'amount_mismatch',
            manualReview: existingEvent.status_applied === 'manual_review_cancelled_invoice',
            companyId: existingEvent.company_id || input.companyId,
            invoiceId: existingEvent.invoice_id,
            mpStatus: input.mpStatus,
            invoiceStatus: existingInvoice?.status || null,
            subscriptionStatus:
              existingCompany?.subscription_status ||
              (existingEvent.status_applied === 'amount_mismatch' ||
              existingEvent.status_applied === 'manual_review_cancelled_invoice'
                ? 'pending'
                : (existingEvent.status_applied as SubscriptionStatus)) ||
              null,
            subscriptionExpiresAt: existingCompany?.subscription_expires_at || null,
          };
        }

        const companyRow = await tx.get<Record<string, unknown>>('SELECT * FROM companies WHERE id = ?', input.companyId);
        if (!companyRow) {
          throw new Error(`Empresa ${input.companyId} não encontrada para cobrança.`);
        }
        const company = mapCompanyRow(companyRow);

        let targetInvoice: Record<string, unknown> | undefined;
        if (input.mpPaymentId) {
          targetInvoice = await tx.get<Record<string, unknown>>(
            'SELECT * FROM subscription_invoices WHERE mp_payment_id = ? LIMIT 1',
            input.mpPaymentId
          );
        }
        if (!targetInvoice && input.invoiceId) {
          targetInvoice = await tx.get<Record<string, unknown>>(
            'SELECT * FROM subscription_invoices WHERE id = ? AND company_id = ? LIMIT 1',
            input.invoiceId,
            company.id
          );
        }
        if (!targetInvoice && input.mpPreapprovalId) {
          targetInvoice = await tx.get<Record<string, unknown>>(
            'SELECT * FROM subscription_invoices WHERE mp_preapproval_id = ? ORDER BY created_at DESC LIMIT 1',
            input.mpPreapprovalId
          );
        }

        const invoicePlanId = targetInvoice?.plan_id ? String(targetInvoice.plan_id) : input.planId;
        const plan =
          (await this.getPlanById(invoicePlanId, tx)) ||
          (await this.getPlanById(input.planId, tx)) ||
          (await this.getPlanById(company.plan_id, tx));
        if (!plan) {
          throw new Error(`Plano ${input.planId} não encontrado.`);
        }

        const nowIso = new Date().toISOString();

        const parsedCurrentExpiry = company.subscription_expires_at
          ? Date.parse(company.subscription_expires_at)
          : NaN;
        const hasActiveFutureTerm =
          (company.subscription_status === 'active' || company.subscription_status === 'trial') &&
          !Number.isNaN(parsedCurrentExpiry) &&
          parsedCurrentExpiry > Date.now();

        let invoiceStatus: SubscriptionInvoice['status'] = 'pending';
        let nextSubStatus: SubscriptionStatus = company.subscription_status || 'pending';
        let nextExpiresAt: string | null = company.subscription_expires_at || null;
        let periodStart: string | null = null;
        let periodEnd: string | null = null;

        if (input.mpStatus === 'approved' || input.mpStatus === 'authorized') {
          invoiceStatus = 'approved';
          nextSubStatus = 'active';
        } else if (input.mpStatus === 'rejected' || input.mpStatus === 'paused') {
          invoiceStatus = 'rejected';
          nextSubStatus = hasActiveFutureTerm ? company.subscription_status || 'active' : 'past_due';
        } else if (input.mpStatus === 'cancelled') {
          invoiceStatus = 'cancelled';
          nextSubStatus = hasActiveFutureTerm ? company.subscription_status || 'active' : 'cancelled';
        } else if (input.mpStatus === 'refunded' || input.mpStatus === 'charged_back') {
          invoiceStatus = 'refunded';
          nextSubStatus = 'cancelled';
        } else {
          invoiceStatus = 'pending';
        }

        const isNewRecurringCycle =
          input.billingType === 'recurring' &&
          Boolean(input.mpPaymentId) &&
          Boolean(targetInvoice?.mp_payment_id) &&
          String(targetInvoice?.mp_payment_id) !== String(input.mpPaymentId);

        if (targetInvoice && targetInvoice.status === 'approved' && invoiceStatus === 'approved' && !isNewRecurringCycle) {
          const existingInvoiceId = String(targetInvoice.id);
          let resolvedExpiresAt = company.subscription_expires_at || null;
          const parsedExp = resolvedExpiresAt ? Date.parse(resolvedExpiresAt) : NaN;
          if (!resolvedExpiresAt || Number.isNaN(parsedExp)) {
            resolvedExpiresAt = addDaysIso(null, 30).endIso;
            await tx.run(
              `UPDATE companies
               SET subscription_status = 'active',
                   subscription_expires_at = ?,
                   subscription_synced_at = NULL
               WHERE id = ?`,
              resolvedExpiresAt,
              company.id
            );
          }
          if (input.mpPaymentId && !targetInvoice.mp_payment_id) {
            await tx.run(
              'UPDATE subscription_invoices SET mp_payment_id = ?, updated_at = ? WHERE id = ?',
              input.mpPaymentId,
              nowIso,
              existingInvoiceId
            );
          }
          await tx.run(
            `INSERT OR IGNORE INTO mp_webhook_events (
              event_key, topic, resource_id, action, status_applied, company_id, invoice_id, processed_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            input.eventKey,
            input.topic,
            input.resourceId,
            input.action || '',
            company.subscription_status || 'active',
            company.id,
            existingInvoiceId,
            nowIso
          );

          return {
            duplicate: true,
            companyId: company.id,
            invoiceId: existingInvoiceId,
            mpStatus: input.mpStatus,
            invoiceStatus: 'approved',
            subscriptionStatus: company.subscription_status || 'active',
            subscriptionExpiresAt: resolvedExpiresAt,
          };
        }

        // Validate paid transaction_amount against plan price_monthly before activating/renewing
        const expectedAmount = Number(plan.price_monthly || 0);
        const paidAmount =
          typeof input.mpAmount === 'number' && Number.isFinite(input.mpAmount) ? input.mpAmount : NaN;
        const isAmountUnderpaid =
          invoiceStatus === 'approved' &&
          expectedAmount > 0 &&
          (!Number.isFinite(paidAmount) || paidAmount + 0.01 < expectedAmount);

        if (isAmountUnderpaid) {
          const paidDesc = Number.isFinite(paidAmount) ? paidAmount.toFixed(2) : 'indefinido';
          safeLogError(
            'MP_PAYMENT_AMOUNT_MISMATCH',
            `Pagamento abaixo do valor do plano ${plan.name}: pago R$ ${paidDesc}, esperado R$ ${expectedAmount.toFixed(2)}. Plano não ativado.`,
            {
              companyId: company.id,
              planId: plan.id,
              invoiceId: targetInvoice ? String(targetInvoice.id) : input.invoiceId || '',
              mpPaymentId: input.mpPaymentId || input.resourceId,
            }
          );

          let reviewInvoiceId: string;
          if (targetInvoice) {
            reviewInvoiceId = String(targetInvoice.id);
            await tx.run(
              `UPDATE subscription_invoices
               SET status = 'pending',
                   mp_payment_id = COALESCE(NULLIF(?, ''), mp_payment_id),
                   mp_preapproval_id = COALESCE(NULLIF(?, ''), mp_preapproval_id),
                   firestore_synced = 0,
                   updated_at = ?
               WHERE id = ?`,
              input.mpPaymentId || '',
              input.mpPreapprovalId || '',
              nowIso,
              reviewInvoiceId
            );
          } else {
            reviewInvoiceId = `fat_${crypto.randomUUID().slice(0, 12)}`;
            await tx.run(
              `INSERT INTO subscription_invoices (
                id, company_id, plan_id, plan_name, amount, billing_type, status,
                mp_payment_id, mp_preference_id, mp_preapproval_id, external_reference,
                checkout_url, pix_qr_code, pix_qr_code_base64, pix_expiration,
                period_start, period_end, firestore_synced, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, '', ?, ?, '', '', '', NULL, NULL, NULL, 0, ?, ?)`,
              reviewInvoiceId,
              company.id,
              plan.id,
              plan.name,
              Number((Number.isFinite(paidAmount) ? paidAmount : 0).toFixed(2)),
              input.billingType || 'checkout',
              input.mpPaymentId || '',
              input.mpPreapprovalId || '',
              input.externalReference,
              nowIso,
              nowIso
            );
          }

          await tx.run(
            `INSERT INTO mp_webhook_events (
              event_key, topic, resource_id, action, status_applied, company_id, invoice_id, processed_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            input.eventKey,
            input.topic,
            input.resourceId,
            input.action || '',
            'amount_mismatch',
            company.id,
            reviewInvoiceId,
            nowIso
          );

          await logAudit(
            company.id,
            'Mercado Pago Webhook',
            'system',
            'Divergência de Valor — Revisão Manual',
            `Fatura ${reviewInvoiceId} (${plan.name}): valor pago R$ ${paidDesc} menor que R$ ${expectedAmount.toFixed(2)}. Plano mantido sem ativação automática.`,
            tx
          );

          return {
            duplicate: false,
            amountMismatch: true,
            companyId: company.id,
            invoiceId: reviewInvoiceId,
            mpStatus: input.mpStatus,
            invoiceStatus: 'pending',
            subscriptionStatus: company.subscription_status || 'pending',
            subscriptionExpiresAt: company.subscription_expires_at || null,
          };
        }

        if (targetInvoice && targetInvoice.status === 'cancelled' && invoiceStatus === 'approved') {
          const cancelledInvoiceId = String(targetInvoice.id);
          safeLogWarn(
            'MP_LATE_PAYMENT_CANCELLED_INVOICE',
            `Pagamento aprovado recebido para fatura já cancelada/substituída ${cancelledInvoiceId}. Plano mantido sem ativação automática; requer revisão manual.`,
            {
              companyId: company.id,
              planId: plan.id,
              invoiceId: cancelledInvoiceId,
              mpPaymentId: input.mpPaymentId || input.resourceId,
            }
          );

          await tx.run(
            `UPDATE subscription_invoices
             SET status = 'pending',
                 mp_payment_id = COALESCE(NULLIF(?, ''), mp_payment_id),
                 mp_preapproval_id = COALESCE(NULLIF(?, ''), mp_preapproval_id),
                 firestore_synced = 0,
                 updated_at = ?
             WHERE id = ?`,
            input.mpPaymentId || '',
            input.mpPreapprovalId || '',
            nowIso,
            cancelledInvoiceId
          );

          await tx.run(
            `INSERT INTO mp_webhook_events (
              event_key, topic, resource_id, action, status_applied, company_id, invoice_id, processed_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            input.eventKey,
            input.topic,
            input.resourceId,
            input.action || '',
            'manual_review_cancelled_invoice',
            company.id,
            cancelledInvoiceId,
            nowIso
          );

          await logAudit(
            company.id,
            'Mercado Pago Webhook',
            'system',
            'Pagamento Tardio em Fatura Cancelada — Revisão Manual',
            `Pagamento aprovado (${input.mpPaymentId || input.resourceId}) recebido na fatura cancelada ${cancelledInvoiceId} (${plan.name}). Plano e vencimento atual preservados para revisão manual.`,
            tx
          );

          return {
            duplicate: false,
            manualReview: true,
            companyId: company.id,
            invoiceId: cancelledInvoiceId,
            mpStatus: input.mpStatus,
            invoiceStatus: 'pending',
            subscriptionStatus: company.subscription_status || 'pending',
            subscriptionExpiresAt: company.subscription_expires_at || null,
          };
        }

        if (invoiceStatus === 'approved') {
          const period = addDaysIso(company.subscription_expires_at, 30);
          periodStart = period.startIso;
          periodEnd = period.endIso;
          nextExpiresAt = period.endIso;
        }

        let finalInvoiceId: string;
        if (
          targetInvoice &&
          (targetInvoice.status !== 'approved' ||
            invoiceStatus === 'refunded' ||
            invoiceStatus === 'cancelled' ||
            String(targetInvoice.mp_payment_id || '') === String(input.mpPaymentId || ''))
        ) {
          finalInvoiceId = String(targetInvoice.id);
          await tx.run(
            `UPDATE subscription_invoices
             SET status = ?,
                 mp_payment_id = COALESCE(NULLIF(?, ''), mp_payment_id),
                 mp_preapproval_id = COALESCE(NULLIF(?, ''), mp_preapproval_id),
                 period_start = COALESCE(?, period_start),
                 period_end = COALESCE(?, period_end),
                 firestore_synced = 0,
                 updated_at = ?
             WHERE id = ?`,
            invoiceStatus,
            input.mpPaymentId || '',
            input.mpPreapprovalId || '',
            periodStart,
            periodEnd,
            nowIso,
            finalInvoiceId
          );
        } else {
          finalInvoiceId = `fat_${crypto.randomUUID().slice(0, 12)}`;
          await tx.run(
            `INSERT INTO subscription_invoices (
              id, company_id, plan_id, plan_name, amount, billing_type, status,
              mp_payment_id, mp_preference_id, mp_preapproval_id, external_reference,
              checkout_url, pix_qr_code, pix_qr_code_base64, pix_expiration,
              period_start, period_end, firestore_synced, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, '', '', '', NULL, ?, ?, 0, ?, ?)`,
            finalInvoiceId,
            company.id,
            plan.id,
            plan.name,
            Number((input.mpAmount ?? plan.price_monthly).toFixed(2)),
            input.billingType || 'recurring',
            invoiceStatus,
            input.mpPaymentId || '',
            input.mpPreapprovalId || '',
            input.externalReference,
            periodStart,
            periodEnd,
            nowIso,
            nowIso
          );
        }

        if (invoiceStatus === 'approved') {
          await tx.run(
            `UPDATE companies
             SET plan_id = ?,
                 max_users = ?,
                 max_products = ?,
                 features_json = ?,
                 status = 'active',
                 subscription_status = ?,
                 subscription_expires_at = ?,
                 grace_suspended_at = NULL,
                 last_billing_notice_stage = '',
                 last_billing_notice_at = NULL,
                 last_billing_notice_for_expiry = NULL,
                 mp_preapproval_id = COALESCE(NULLIF(?, ''), mp_preapproval_id),
                 mp_last_payment_id = COALESCE(NULLIF(?, ''), mp_last_payment_id),
                 subscription_synced_at = NULL
             WHERE id = ?`,
            plan.id,
            plan.max_users,
            plan.max_products,
            JSON.stringify(plan.default_features),
            nextSubStatus,
            nextExpiresAt,
            input.mpPreapprovalId || '',
            input.mpPaymentId || '',
            company.id
          );
        } else if (
          (nextSubStatus === 'past_due' || nextSubStatus === 'cancelled') &&
          !(
            hasActiveFutureTerm &&
            (input.mpStatus === 'rejected' || input.mpStatus === 'paused' || input.mpStatus === 'cancelled')
          )
        ) {
          await tx.run(
            `UPDATE companies
             SET subscription_status = ?,
                 mp_preapproval_id = COALESCE(NULLIF(?, ''), mp_preapproval_id),
                 mp_last_payment_id = COALESCE(NULLIF(?, ''), mp_last_payment_id),
                 subscription_synced_at = NULL
             WHERE id = ?`,
            nextSubStatus,
            input.mpPreapprovalId || '',
            input.mpPaymentId || '',
            company.id
          );
        }

        await tx.run(
          `INSERT INTO mp_webhook_events (
            event_key, topic, resource_id, action, status_applied, company_id, invoice_id, processed_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          input.eventKey,
          input.topic,
          input.resourceId,
          input.action || '',
          nextSubStatus,
          company.id,
          finalInvoiceId,
          nowIso
        );

        await logAudit(
          company.id,
          'Mercado Pago Webhook',
          'system',
          `Assinatura ${nextSubStatus}`,
          `Fatura ${finalInvoiceId} (${plan.name}) atualizada para ${invoiceStatus} (${input.eventKey}).`,
          tx
        );

        return {
          duplicate: false,
          companyId: company.id,
          invoiceId: finalInvoiceId,
          mpStatus: input.mpStatus,
          invoiceStatus,
          subscriptionStatus: nextSubStatus,
          subscriptionExpiresAt: nextExpiresAt,
        };
      });

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await runTransitionTx();
      } catch (err) {
        const { isUnique, isBusy } = isUniqueOrBusyError(err);
        if (isUnique) {
          const existingEvent = await db.get<{
            event_key: string;
            company_id: string | null;
            invoice_id: string | null;
            status_applied: string;
          }>(
            'SELECT event_key, company_id, invoice_id, status_applied FROM mp_webhook_events WHERE event_key = ?',
            input.eventKey
          );
          if (existingEvent) {
            const existingCompany = await this.getCompanyById(existingEvent.company_id || input.companyId);
            const existingInvoice = existingEvent.invoice_id
              ? await this.getInvoiceById(existingEvent.invoice_id)
              : null;
            return {
              duplicate: true,
              amountMismatch: existingEvent.status_applied === 'amount_mismatch',
              manualReview: existingEvent.status_applied === 'manual_review_cancelled_invoice',
              companyId: existingEvent.company_id || input.companyId,
              invoiceId: existingEvent.invoice_id,
              mpStatus: input.mpStatus,
              invoiceStatus: existingInvoice?.status || null,
              subscriptionStatus:
                existingCompany?.subscription_status ||
                (existingEvent.status_applied === 'amount_mismatch' ||
                existingEvent.status_applied === 'manual_review_cancelled_invoice'
                  ? 'pending'
                  : (existingEvent.status_applied as SubscriptionStatus)) ||
                null,
              subscriptionExpiresAt: existingCompany?.subscription_expires_at || null,
            };
          }
        }
        if ((isUnique || isBusy) && attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 45 * (attempt + 1)));
          continue;
        }
        throw err;
      }
    }

    throw new Error('Falha ao processar transição do webhook após tentativas simultâneas.');
  }

  async getMasterSyncQueue(): Promise<MasterSyncQueuePayload> {
    const defaultExpiry = addDaysIso(null, 30).endIso;
    await db.run(
      `UPDATE companies
       SET subscription_expires_at = ?, subscription_synced_at = NULL
       WHERE subscription_status IN ('active', 'trial')
         AND (subscription_expires_at IS NULL OR TRIM(subscription_expires_at) = '')`,
      defaultExpiry
    );

    const plans = await this.listPlans();
    const companyRows = await db.all<Record<string, unknown>>(
      `SELECT c.*, p.name as plan_name
       FROM companies c
       LEFT JOIN plans p ON c.plan_id = p.id
       ORDER BY c.created_at DESC`
    );

    const invoiceRows = await db.all<Record<string, unknown>>(
      'SELECT * FROM subscription_invoices WHERE firestore_synced = 0 ORDER BY updated_at DESC LIMIT 200'
    );

    const summaryRows = await db.all<{ status: string; c: number; unsynced: number }>(
      `SELECT status, COUNT(*) as c, SUM(CASE WHEN firestore_synced = 0 THEN 1 ELSE 0 END) as unsynced
       FROM subscription_invoices
       GROUP BY status`
    );
    const cfgRow = await db.get<{ last_sync_at?: string | null; last_sync_error?: string | null }>(
      'SELECT last_sync_at, last_sync_error FROM platform_config WHERE id = 1'
    );

    let total = 0;
    let approved = 0;
    let pending = 0;
    let rejected = 0;
    let cancelled = 0;
    let refunded = 0;
    let unsynced = 0;
    for (const r of summaryRows) {
      const count = Number(r.c || 0);
      total += count;
      unsynced += Number(r.unsynced || 0);
      if (r.status === 'approved') approved += count;
      else if (r.status === 'pending') pending += count;
      else if (r.status === 'rejected') rejected += count;
      else if (r.status === 'cancelled') cancelled += count;
      else if (r.status === 'refunded') refunded += count;
    }

    return {
      plans,
      companies: companyRows.map(mapCompanyRow),
      invoices: invoiceRows.map(mapInvoiceRow),
      summary: {
        total,
        approved,
        pending,
        rejected,
        cancelled,
        refunded,
        rejected_cancelled: rejected + cancelled + refunded,
        unsynced,
        last_sync_at: cfgRow?.last_sync_at ? String(cfgRow.last_sync_at) : null,
        last_sync_error: cfgRow?.last_sync_error ? String(cfgRow.last_sync_error) : '',
      },
    };
  }

  async cancelCompanySubscription(
    companyId: string,
    actorName: string,
    actorRole: string,
    reason?: string
  ): Promise<Company> {
    const now = new Date().toISOString();
    const safeReason = (reason || '').trim().slice(0, 240);

    return db.transaction(async (tx) => {
      const existing = await this.getCompanyById(companyId, tx);
      if (!existing) {
        throw new Error('Empresa não encontrada.');
      }

      await tx.run(
        `UPDATE companies
         SET subscription_status = 'cancelled',
             subscription_synced_at = NULL
         WHERE id = ?`,
        companyId
      );

      await tx.run(
        `UPDATE subscription_invoices
         SET status = 'cancelled',
             firestore_synced = 0,
             updated_at = ?
         WHERE company_id = ? AND status = 'pending'`,
        now,
        companyId
      );

      await logAudit(
        companyId,
        actorName,
        actorRole,
        'Assinatura Cancelada',
        safeReason
          ? `Assinatura cancelada pelo titular/gestor. Motivo informado: ${safeReason}`
          : 'Assinatura cancelada pelo titular/gestor no painel de assinatura.',
        tx
      );

      const updated = await this.getCompanyById(companyId, tx);
      if (!updated) {
        throw new Error('Falha ao recarregar empresa após cancelamento.');
      }
      return updated;
    });
  }

  async markSyncedToFirestore(companyIds: string[], invoiceIds: string[]): Promise<void> {
    const now = new Date().toISOString();
    await db.transaction(async (tx) => {
      for (const cid of companyIds) {
        await tx.run('UPDATE companies SET subscription_synced_at = ? WHERE id = ?', now, cid);
      }
      for (const iid of invoiceIds) {
        await tx.run('UPDATE subscription_invoices SET firestore_synced = 1 WHERE id = ?', iid);
      }
      await tx.run(
        "UPDATE platform_config SET last_sync_at = ?, last_sync_error = '' WHERE id = 1",
        now
      );
    });
  }
}

export const subscriptionStore: SubscriptionStore = new CloudSqlSubscriptionStore();
