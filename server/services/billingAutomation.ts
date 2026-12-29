import { db, logAudit } from '../db.js';

export interface BillingSweepActionItem {
  company_id: string;
  trade_name: string;
  action: 'mark_past_due' | 'suspend_grace_expired' | 'notice_d7' | 'notice_d3' | 'notice_d1' | 'notice_trial_end';
  days_diff: number;
  subscription_status: string;
  subscription_expires_at: string | null;
  contact_email: string;
  contact_phone: string;
  message: string;
  delivery_channel: 'audit_log_only';
}

export interface BillingSweepResult {
  dry_run: boolean;
  executed_at: string;
  grace_days: number;
  checked_companies: number;
  marked_past_due: number;
  suspended_after_grace: number;
  notices_registered: number;
  external_messaging_configured: boolean;
  actions: BillingSweepActionItem[];
}

export interface BillingConfigState {
  billing_grace_days: number;
  last_sync_at: string | null;
  last_sync_error: string;
}

const DEFAULT_GRACE_DAYS = 5;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export async function getBillingConfigState(): Promise<BillingConfigState> {
  const row = await db.get<{
    billing_grace_days?: number;
    last_sync_at?: string | null;
    last_sync_error?: string | null;
  }>('SELECT billing_grace_days, last_sync_at, last_sync_error FROM platform_config WHERE id = 1');

  const rawGrace = Number(row?.billing_grace_days);
  return {
    billing_grace_days: Number.isFinite(rawGrace) && rawGrace >= 0 && rawGrace <= 60 ? Math.floor(rawGrace) : DEFAULT_GRACE_DAYS,
    last_sync_at: row?.last_sync_at ? String(row.last_sync_at) : null,
    last_sync_error: row?.last_sync_error ? String(row.last_sync_error) : '',
  };
}

export async function updateBillingGraceDays(graceDays: number): Promise<number> {
  const normalized = Math.max(0, Math.min(60, Math.floor(graceDays)));
  await db.run('UPDATE platform_config SET billing_grace_days = ? WHERE id = 1', normalized);
  return normalized;
}

function getDaysUntilExpiry(expiresAtIso: string, nowMs: number): number {
  const expMs = new Date(expiresAtIso).getTime();
  if (Number.isNaN(expMs)) return Number.POSITIVE_INFINITY;
  return Math.ceil((expMs - nowMs) / MS_PER_DAY);
}

export async function runBillingSweep(options: {
  dryRun?: boolean;
  actorName?: string;
  actorRole?: string;
  now?: Date;
} = {}): Promise<BillingSweepResult> {
  const dryRun = options.dryRun !== false;
  const actorName = options.actorName || 'Rotina de Vencimento';
  const actorRole = options.actorRole || 'master';
  const nowDate = options.now || new Date();
  const nowMs = nowDate.getTime();
  const nowIso = nowDate.toISOString();

  const config = await getBillingConfigState();
  const graceDays = config.billing_grace_days;

  const rows = await db.all<{
    id: string;
    trade_name: string;
    email: string;
    phone: string;
    status: string;
    subscription_status: string;
    subscription_expires_at: string | null;
    is_sample: number;
    grace_suspended_at: string | null;
    last_billing_notice_stage: string | null;
    last_billing_notice_for_expiry: string | null;
  }>(
    `SELECT id, trade_name, email, phone, status, subscription_status, subscription_expires_at,
            COALESCE(is_sample, 0) as is_sample, grace_suspended_at,
            last_billing_notice_stage, last_billing_notice_for_expiry
     FROM companies
     WHERE COALESCE(is_sample, 0) = 0
       AND status != 'blocked'
       AND subscription_status != 'cancelled'
       AND subscription_expires_at IS NOT NULL
       AND subscription_expires_at != ''`
  );

  const actions: BillingSweepActionItem[] = [];
  let markedPastDue = 0;
  let suspendedAfterGrace = 0;
  let noticesRegistered = 0;

  for (const comp of rows) {
    const expiryIso = String(comp.subscription_expires_at);
    const expMs = new Date(expiryIso).getTime();
    if (Number.isNaN(expMs)) continue;

    const daysDiff = getDaysUntilExpiry(expiryIso, nowMs);
    const overdueDays = expMs < nowMs ? Math.floor((nowMs - expMs) / MS_PER_DAY) : 0;
    const isTrial = comp.subscription_status === 'trial';
    const isActiveOrTrialOrPending =
      comp.subscription_status === 'active' ||
      comp.subscription_status === 'trial' ||
      comp.subscription_status === 'pending';

    // 1. Expired beyond grace period -> suspend access keeping all data
    if (expMs < nowMs && overdueDays >= graceDays && comp.status === 'active') {
      const msg = isTrial
        ? `Período de teste expirado há ${overdueDays} dia(s) (carência de ${graceDays}d encerrada). Acesso suspenso preservando todos os dados.`
        : `Assinatura vencida há ${overdueDays} dia(s) (carência de ${graceDays}d encerrada). Acesso suspenso preservando todos os dados.`;

      actions.push({
        company_id: comp.id,
        trade_name: comp.trade_name,
        action: 'suspend_grace_expired',
        days_diff: -overdueDays,
        subscription_status: comp.subscription_status,
        subscription_expires_at: expiryIso,
        contact_email: comp.email || '',
        contact_phone: comp.phone || '',
        message: msg,
        delivery_channel: 'audit_log_only',
      });
      suspendedAfterGrace += 1;

      if (!dryRun) {
        await db.run(
          `UPDATE companies
           SET status = 'suspended',
               subscription_status = 'past_due',
               grace_suspended_at = COALESCE(grace_suspended_at, ?)
           WHERE id = ?`,
          nowIso,
          comp.id
        );
        await logAudit(
          comp.id,
          actorName,
          actorRole,
          'Suspensão automática por vencimento',
          `${msg} Contato: ${comp.email || 'sem e-mail'} / ${comp.phone || 'sem telefone'}.`
        );
      }
      continue;
    }

    // 2. Past expiry (inside grace period or not marked past_due yet) -> mark as past_due (Vencida)
    if (expMs < nowMs && isActiveOrTrialOrPending) {
      const remainingGrace = Math.max(0, graceDays - overdueDays);
      const msg = isTrial
        ? `Período de teste vencido em ${expiryIso.slice(0, 10)}. Marcada como Vencida (${remainingGrace} dia(s) de carência antes da suspensão).`
        : `Assinatura vencida em ${expiryIso.slice(0, 10)}. Marcada como Vencida (${remainingGrace} dia(s) de carência antes da suspensão).`;

      actions.push({
        company_id: comp.id,
        trade_name: comp.trade_name,
        action: 'mark_past_due',
        days_diff: -overdueDays,
        subscription_status: comp.subscription_status,
        subscription_expires_at: expiryIso,
        contact_email: comp.email || '',
        contact_phone: comp.phone || '',
        message: msg,
        delivery_channel: 'audit_log_only',
      });
      markedPastDue += 1;

      if (!dryRun) {
        await db.run(
          `UPDATE companies SET subscription_status = 'past_due' WHERE id = ?`,
          comp.id
        );
        await logAudit(
          comp.id,
          actorName,
          actorRole,
          isTrial ? 'Teste vencido' : 'Assinatura marcada como vencida',
          `${msg} Contato: ${comp.email || 'sem e-mail'} / ${comp.phone || 'sem telefone'}.`
        );
      }
      continue;
    }

    // 3. Pre-expiry notices (D-7, D-3, D-1) — deduplicated per expiry date & stage
    if (expMs >= nowMs && comp.status === 'active' && (comp.subscription_status === 'active' || isTrial)) {
      let stage: 'notice_d7' | 'notice_d3' | 'notice_d1' | 'notice_trial_end' | null = null;
      if (daysDiff <= 1) {
        stage = isTrial ? 'notice_trial_end' : 'notice_d1';
      } else if (daysDiff <= 3) {
        stage = 'notice_d3';
      } else if (daysDiff <= 7) {
        stage = 'notice_d7';
      }

      if (!stage) continue;
      const alreadySent =
        comp.last_billing_notice_for_expiry === expiryIso &&
        comp.last_billing_notice_stage === stage;
      if (alreadySent) continue;

      const stageLabel =
        stage === 'notice_trial_end'
          ? 'Aviso final de fim de teste (D-1)'
          : stage === 'notice_d1'
            ? 'Aviso de vencimento D-1'
            : stage === 'notice_d3'
              ? 'Aviso de vencimento D-3'
              : 'Aviso de vencimento D-7';

      const msg = isTrial
        ? `${stageLabel}: período de teste vence em ${daysDiff} dia(s) (${expiryIso.slice(0, 10)}). Instrução de pagamento disponível em Assinatura e Planos.`
        : `${stageLabel}: assinatura vence em ${daysDiff} dia(s) (${expiryIso.slice(0, 10)}). Renove via PIX em Assinatura e Planos.`;

      actions.push({
        company_id: comp.id,
        trade_name: comp.trade_name,
        action: stage,
        days_diff: daysDiff,
        subscription_status: comp.subscription_status,
        subscription_expires_at: expiryIso,
        contact_email: comp.email || '',
        contact_phone: comp.phone || '',
        message: msg,
        delivery_channel: 'audit_log_only',
      });
      noticesRegistered += 1;

      if (!dryRun) {
        await db.run(
          `UPDATE companies
           SET last_billing_notice_stage = ?,
               last_billing_notice_at = ?,
               last_billing_notice_for_expiry = ?
           WHERE id = ?`,
          stage,
          nowIso,
          expiryIso,
          comp.id
        );
        await logAudit(
          comp.id,
          actorName,
          actorRole,
          stageLabel,
          `${msg} Destino: ${comp.email || 'sem e-mail'} / ${comp.phone || 'sem WhatsApp'}. (Registrado na auditoria — nenhum provedor SMTP/WhatsApp externo configurado.)`
        );
      }
    }
  }

  return {
    dry_run: dryRun,
    executed_at: nowIso,
    grace_days: graceDays,
    checked_companies: rows.length,
    marked_past_due: markedPastDue,
    suspended_after_grace: suspendedAfterGrace,
    notices_registered: noticesRegistered,
    external_messaging_configured: false,
    actions,
  };
}

/**
 * Compute coherent renewal expiry: extend by cycleDays from max(previous_expiry, payment_date)
 * so late payers don't receive unpaid back-dated credit and early payers don't lose days.
 */
export function computeNextCycleExpiry(previousExpiryIso: string | null | undefined, cycleDays = 30, paymentDate = new Date()): {
  periodStart: string;
  periodEnd: string;
} {
  const payMs = paymentDate.getTime();
  let baseMs = payMs;
  if (previousExpiryIso) {
    const prevMs = new Date(previousExpiryIso).getTime();
    if (!Number.isNaN(prevMs) && prevMs > payMs) {
      baseMs = prevMs;
    }
  }
  const endMs = baseMs + cycleDays * MS_PER_DAY;
  return {
    periodStart: new Date(baseMs).toISOString(),
    periodEnd: new Date(endMs).toISOString(),
  };
}
