import {
  AlertCircle,
  Ban,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  FileText,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFirebase } from '../../contexts/FirebaseContext';
import { ApiError, apiFetch, formatBRL, formatDate, formatDateTime, formatShortDate } from '../../lib/api';
import { type LegalPolicyId } from '../../lib/legalPolicies';
import {
  formatCompactLimit,
  formatPlanProductsLimit,
  formatPlanSalesLimit,
  formatPlanUsersLimit,
} from '../../lib/planLimits';
import { listFaturasFirestore } from '../../services/firebase';
import type { FaturaEmpresaDoc } from '../../services/firebase/types';
import type {
  Company,
  CompanyPlanOrder,
  FeatureFlags,
  MpReturnContext,
  Plan,
  SubscriptionInvoice,
  SubscriptionStatus,
} from '../../types/pos';
import { LegalPoliciesModal } from '../LegalPoliciesModal';
import { CompanyPlanPixModal, type CompanySubscriptionUpdatePayload } from './CompanyPlanPixModal';
import { EmptyState } from './EmptyState';
import { TableRowsSkeleton } from './TableSkeleton';

interface SubscriptionViewProps {
  company: Company;
  onCompanyUpdated: (updated: Company) => void;
  mpReturn?: MpReturnContext | null;
  onClearMpReturn?: () => void;
}

interface SubscriptionPayload {
  company: {
    id: string;
    trade_name: string;
    plan_id: string;
    plan_name: string;
    subscription_status: SubscriptionStatus;
    subscription_expires_at: string | null;
    max_users: number;
    max_products: number;
    max_monthly_sales?: number;
    features?: FeatureFlags;
    subscription_synced_at: string | null;
  };
  plans: Plan[];
  invoices: SubscriptionInvoice[];
}

interface CredentialStatus {
  configured: boolean;
  tokenValid: boolean;
  pixMethodActive?: boolean;
  webhookSecretConfigured: boolean;
  environment: 'production' | 'sandbox' | 'unconfigured';
  message: string;
}

const SUB_STATUS_META: Record<SubscriptionStatus, { label: string; badgeCls: string }> = {
  active: {
    label: 'Ativa',
    badgeCls: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  },
  trial: {
    label: 'Período de Teste',
    badgeCls: 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800',
  },
  pending: {
    label: 'Aguardando Pagamento',
    badgeCls: 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  },
  past_due: {
    label: 'Inadimplente',
    badgeCls: 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800',
  },
  cancelled: {
    label: 'Cancelada',
    badgeCls: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
  },
};

const INVOICE_STATUS_META: Record<SubscriptionInvoice['status'], { label: string; cls: string }> = {
  approved: { label: 'Pago', cls: 'text-emerald-700 dark:text-emerald-400' },
  pending: { label: 'Pendente', cls: 'text-amber-700 dark:text-amber-400' },
  rejected: { label: 'Recusado', cls: 'text-red-700 dark:text-red-400' },
  cancelled: { label: 'Cancelado', cls: 'text-slate-700 dark:text-slate-400' },
  refunded: { label: 'Reembolsado', cls: 'text-slate-700 dark:text-slate-400' },
};

const BILLING_METHOD_LABELS: Record<SubscriptionInvoice['billing_type'], string> = {
  pix: 'Pix Mensal',
  recurring: 'Assinatura Recorrente',
  checkout: 'Checkout Mercado Pago',
};

function sanitizeExternalUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export const SubscriptionView: React.FC<SubscriptionViewProps> = ({
  company,
  onCompanyUpdated,
  mpReturn,
  onClearMpReturn,
}) => {
  const { firebaseUser } = useFirebase();

  const [loading, setLoading] = useState(true);
  const [creatingPlanId, setCreatingPlanId] = useState<string | null>(null);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [noticeTone, setNoticeTone] = useState<'success' | 'info' | 'warning'>('success');

  const [subData, setSubData] = useState<SubscriptionPayload | null>(null);
  const [activeInvoice, setActiveInvoice] = useState<SubscriptionInvoice | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [credentialStatus, setCredentialStatus] = useState<CredentialStatus | null>(null);
  const [pixModalOpen, setPixModalOpen] = useState(false);
  const [pixOrder, setPixOrder] = useState<CompanyPlanOrder | null>(null);
  const [pixCheckoutError, setPixCheckoutError] = useState('');

  const [firestoreInvoices, setFirestoreInvoices] = useState<FaturaEmpresaDoc[]>([]);
  const [firestoreLoading, setFirestoreLoading] = useState(false);

  const [legalModalOpen, setLegalModalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalPolicyId>('billing');
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  function openLegalPolicy(tab: LegalPolicyId) {
    setLegalTab(tab);
    setLegalModalOpen(true);
  }

  const companyRef = useRef(company);
  companyRef.current = company;
  const onCompanyUpdatedRef = useRef(onCompanyUpdated);
  onCompanyUpdatedRef.current = onCompanyUpdated;

  const feedbackRef = useRef<HTMLDivElement | null>(null);
  const checkoutPanelRef = useRef<HTMLElement | null>(null);
  const handledReturnKeyRef = useRef<string | null>(null);

  const scrollToElement = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    requestAnimationFrame(() => {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }, []);

  const loadSubscription = useCallback(async (options?: { preserveMessages?: boolean }) => {
    setLoading(true);
    if (!options?.preserveMessages) {
      setError('');
    }
    try {
      const data = await apiFetch<SubscriptionPayload>(
        `/api/mercadopago/subscription?companyId=${encodeURIComponent(companyRef.current.id)}`
      );
      setSubData(data);

      // Keep shell company summary and unlocked plan features aligned immediately without logout/login
      const latestCompany = companyRef.current;
      if (data.company) {
        const matchedPlan = data.plans?.find((p) => p.id === data.company.plan_id) || null;
        const nextFeatures = data.company.features || matchedPlan?.default_features || latestCompany.features;
        const nextMaxMonthlySales =
          data.company.max_monthly_sales ?? matchedPlan?.max_monthly_sales ?? latestCompany.max_monthly_sales;
        const featuresChanged = Boolean(
          nextFeatures &&
            (Object.keys(nextFeatures) as Array<keyof FeatureFlags>).some(
              (key) => Boolean(nextFeatures[key]) !== Boolean(latestCompany.features?.[key])
            )
        );

        if (
          data.company.plan_id !== latestCompany.plan_id ||
          data.company.plan_name !== latestCompany.plan_name ||
          data.company.subscription_status !== latestCompany.subscription_status ||
          data.company.subscription_expires_at !== latestCompany.subscription_expires_at ||
          data.company.subscription_synced_at !== latestCompany.subscription_synced_at ||
          data.company.max_users !== latestCompany.max_users ||
          data.company.max_products !== latestCompany.max_products ||
          nextMaxMonthlySales !== latestCompany.max_monthly_sales ||
          featuresChanged
        ) {
          onCompanyUpdatedRef.current({
            ...latestCompany,
            plan_id: data.company.plan_id,
            plan_name: data.company.plan_name,
            subscription_status: data.company.subscription_status,
            subscription_expires_at: data.company.subscription_expires_at,
            max_users: data.company.max_users,
            max_products: data.company.max_products,
            max_monthly_sales: nextMaxMonthlySales,
            features: nextFeatures,
            subscription_synced_at: data.company.subscription_synced_at,
          });
        }
      }

      const firstPending = data.invoices.find((inv) => inv.status === 'pending');
      setActiveInvoice((prev) => {
        if (prev) {
          const updatedPrev = data.invoices.find((i) => i.id === prev.id);
          if (updatedPrev) {
            return {
              ...updatedPrev,
              checkout_url: updatedPrev.checkout_url || prev.checkout_url,
            };
          }
          return prev || firstPending || null;
        }
        return firstPending || null;
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar dados da assinatura.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadCredentialStatus = useCallback(async () => {
    try {
      const status = await apiFetch<CredentialStatus>(
        `/api/mercadopago/credential-status?companyId=${encodeURIComponent(companyRef.current.id)}`
      );
      setCredentialStatus(status);
    } catch {
      setCredentialStatus(null);
    }
  }, []);

  useEffect(() => {
    void loadSubscription();
    void loadCredentialStatus();
  }, [company.id, loadSubscription, loadCredentialStatus]);

  useEffect(() => {
    let lastRefresh = Date.now();
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastRefresh > 10_000) {
        lastRefresh = Date.now();
        void loadSubscription({ preserveMessages: true });
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [loadSubscription]);

  const loadFirestoreFaturas = useCallback(async () => {
    if (!firebaseUser) {
      setFirestoreInvoices([]);
      return;
    }
    setFirestoreLoading(true);
    try {
      const list = await listFaturasFirestore(company.id, 30);
      setFirestoreInvoices(list);
    } catch {
      // Optional cloud mirror read — SQLite remains authoritative while on Starter Tier
      setFirestoreInvoices([]);
    } finally {
      setFirestoreLoading(false);
    }
  }, [company.id, firebaseUser]);

  useEffect(() => {
    void loadFirestoreFaturas();
  }, [loadFirestoreFaturas]);

  const safeCheckoutUrl = sanitizeExternalUrl(activeInvoice?.checkout_url);

  async function handleGeneratePixCheckout(plan: Plan) {
    if (creatingPlanId) return;
    const currentPlanId = (currentCompany?.plan_id || company.plan_id || '').trim();
    const action: 'subscribe' | 'renew' = plan.id === currentPlanId ? 'renew' : 'subscribe';
    setCreatingPlanId(plan.id);
    setPixOrder(null);
    setPixCheckoutError('');
    setPixModalOpen(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{
        order: CompanyPlanOrder;
      }>('/api/company/plan/checkout', {
        method: 'POST',
        body: JSON.stringify({
          plan_id: plan.id,
          action,
        }),
      });
      setPixOrder(res.order);
    } catch (err) {
      setPixCheckoutError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Não foi possível gerar o QR Code PIX no Mercado Pago.'
      );
    } finally {
      setCreatingPlanId(null);
    }
  }

  function handlePixApproved(payload: {
    order: CompanyPlanOrder;
    company?: CompanySubscriptionUpdatePayload;
    newlyApproved: boolean;
  }) {
    if (payload.company) {
      const latest = companyRef.current;
      onCompanyUpdatedRef.current({
        ...latest,
        plan_id: payload.company.plan_id,
        plan_name: payload.company.plan_name,
        subscription_status: payload.company.subscription_status,
        subscription_expires_at: payload.company.subscription_expires_at,
        max_users: payload.company.max_users,
        max_products: payload.company.max_products,
        max_monthly_sales: payload.company.max_monthly_sales ?? latest.max_monthly_sales,
        features: payload.company.features ?? latest.features,
        subscription_synced_at: payload.company.subscription_synced_at,
      });
    }
    setNoticeTone('success');
    setNotice(
      payload.newlyApproved
        ? `Pagamento PIX aprovado! Seu plano ${payload.order.plan_name || ''} está ativo por +30 dias.`
        : `Pagamento PIX confirmado! Sua assinatura do plano ${payload.order.plan_name || ''} está ativa.`
    );
    void loadSubscription({ preserveMessages: true });
  }

  const handleVerifyInvoice = useCallback(
    async (invoiceId: string, returnHint?: MpReturnContext['statusHint'], paymentId?: string) => {
      setVerifyingId(invoiceId);
      setError('');
      setNotice('');
      try {
        const cleanPaymentId = (paymentId || '').trim();
        const verifyQuery = cleanPaymentId ? `?paymentId=${encodeURIComponent(cleanPaymentId)}` : '';
        const res = await apiFetch<{
          verified: boolean;
          message?: string;
          invoice?: SubscriptionInvoice | null;
          outcome?: {
            duplicate?: boolean;
            mpStatus?: string;
            invoiceStatus?: SubscriptionInvoice['status'] | null;
            subscriptionStatus?: SubscriptionStatus | null;
            ignored?: boolean;
            reason?: string;
          };
        }>(`/api/mercadopago/verify-invoice/${encodeURIComponent(invoiceId)}${verifyQuery}`, {
          method: 'POST',
          body: JSON.stringify({
            companyId: companyRef.current.id,
            ...(cleanPaymentId ? { paymentId: cleanPaymentId } : {}),
          }),
        });

        if (res.invoice) {
          setActiveInvoice(res.invoice);
        }

        const resolvedInvoiceStatus = res.outcome?.invoiceStatus || res.invoice?.status;
        const resolvedMpStatus = res.outcome?.mpStatus;

        if (!res.verified) {
          if (returnHint === 'failure') {
            setError(
              'O pagamento não foi concluído ou foi cancelado no Checkout do Mercado Pago. Você pode tentar novamente abaixo.'
            );
          } else {
            setNoticeTone('warning');
            setNotice(res.message || 'Pagamento ainda aguardando confirmação do Mercado Pago.');
          }
        } else if (res.outcome?.ignored) {
          setNoticeTone('warning');
          setNotice(res.outcome.reason || 'Pagamento consultado, mas ainda não confirmado.');
        } else if (resolvedInvoiceStatus === 'approved') {
          setNoticeTone('success');
          setNotice(
            res.outcome?.duplicate
              ? 'Pagamento aprovado! Esta fatura já estava confirmada e sua assinatura está ativa.'
              : 'Pagamento confirmado! Sua assinatura foi renovada por +30 dias.'
          );
        } else if (resolvedInvoiceStatus === 'rejected') {
          setError(
            'Pagamento recusado pelo Mercado Pago. Gere uma nova cobrança ou escolha outra forma de pagamento no Checkout.'
          );
        } else if (resolvedInvoiceStatus === 'cancelled' || resolvedInvoiceStatus === 'refunded') {
          setNoticeTone('warning');
          setNotice('Pagamento cancelado ou estornado no Mercado Pago. Gere uma nova cobrança para renovar.');
        } else if (resolvedMpStatus === 'in_process') {
          setNoticeTone('warning');
          setNotice(
            'Pagamento em análise/processamento pelo Mercado Pago. Assim que compensar, sua assinatura será ativada por +30 dias.'
          );
        } else {
          setNoticeTone('warning');
          setNotice(
            'Pagamento pendente no Mercado Pago. Conclua o pagamento ou aguarde a compensação para liberar os +30 dias.'
          );
        }

        await loadSubscription({ preserveMessages: true });
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Erro ao consultar pagamento no Mercado Pago.');
      } finally {
        setVerifyingId(null);
      }
    },
    [loadSubscription]
  );

  useEffect(() => {
    if (!mpReturn) return;
    const key = `${mpReturn.invoiceId || ''}:${mpReturn.statusHint || ''}:${mpReturn.paymentId || ''}`;
    if (handledReturnKeyRef.current === key) return;
    handledReturnKeyRef.current = key;

    if (mpReturn.invoiceId || mpReturn.paymentId) {
      const targetInvoiceId = mpReturn.invoiceId || 'by-payment';
      void handleVerifyInvoice(targetInvoiceId, mpReturn.statusHint, mpReturn.paymentId).finally(() => {
        onClearMpReturn?.();
        setTimeout(() => scrollToElement(feedbackRef.current), 80);
      });
      return;
    }

    if (mpReturn.statusHint === 'failure') {
      setError('O pagamento não foi concluído no Mercado Pago. Gere uma nova cobrança ou tente novamente.');
    } else if (mpReturn.statusHint === 'pending') {
      setNoticeTone('warning');
      setNotice('Retorno do Mercado Pago recebido com status pendente. Clique em Verificar na fatura para atualizar.');
    } else if (mpReturn.statusHint === 'success' || mpReturn.statusHint === 'recurring') {
      setNoticeTone('info');
      setNotice('Retorno do Mercado Pago recebido. Clique em Verificar na fatura correspondente para confirmar o status.');
    }
    onClearMpReturn?.();
    setTimeout(() => scrollToElement(feedbackRef.current), 80);
  }, [mpReturn, handleVerifyInvoice, onClearMpReturn, scrollToElement]);

  async function handleCopyText(text: string) {
    if (!text) return;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      try {
        const el = document.createElement('textarea');
        el.value = text;
        el.setAttribute('readonly', '');
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        copied = document.execCommand('copy');
        document.body.removeChild(el);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } else {
      setNoticeTone('info');
      setNotice('Não foi possível copiar automaticamente. Abra o botão "Pagar no Checkout Seguro do Mercado Pago".');
    }
  }

  const currentCompany = subData?.company;
  const subStatus: SubscriptionStatus = currentCompany?.subscription_status || company.subscription_status || 'active';
  const statusMeta = SUB_STATUS_META[subStatus] || SUB_STATUS_META.pending;
  const syncedAt = currentCompany?.subscription_synced_at ?? company.subscription_synced_at ?? null;

  const effectiveExpiresAt = useMemo(() => {
    const raw = currentCompany?.subscription_expires_at ?? company.subscription_expires_at ?? null;
    if (raw && !Number.isNaN(Date.parse(raw))) {
      return raw;
    }
    if (subStatus === 'active' || subStatus === 'trial') {
      return new Date(Date.now() + 30 * 86400_000).toISOString();
    }
    return null;
  }, [currentCompany?.subscription_expires_at, company.subscription_expires_at, subStatus]);

  const daysRemaining = useMemo(() => {
    if (!effectiveExpiresAt) return null;
    const ms = Date.parse(effectiveExpiresAt) - Date.now();
    return Math.ceil(ms / 86400_000);
  }, [effectiveExpiresAt]);

  const plans = subData?.plans || [];
  const invoices = subData?.invoices || [];

  async function handleCancelSubscription() {
    setCancelling(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{
        cancelled: boolean;
        company: SubscriptionPayload['company'];
        message: string;
      }>('/api/mercadopago/cancel-subscription', {
        method: 'POST',
        body: JSON.stringify({
          companyId: company.id,
          reason: cancelReason.trim(),
        }),
      });
      setCancelModalOpen(false);
      setCancelReason('');
      setActiveInvoice(null);
      if (res.company) {
        onCompanyUpdated({
          ...company,
          plan_id: res.company.plan_id || company.plan_id,
          plan_name: res.company.plan_name || company.plan_name,
          subscription_status: res.company.subscription_status,
          subscription_expires_at: res.company.subscription_expires_at,
          max_users: res.company.max_users ?? company.max_users,
          max_products: res.company.max_products ?? company.max_products,
          max_monthly_sales: res.company.max_monthly_sales ?? company.max_monthly_sales,
          features: res.company.features ?? company.features,
          subscription_synced_at: res.company.subscription_synced_at,
        });
      }
      setNoticeTone('info');
      setNotice(
        res.message ||
          'Assinatura cancelada sem multa. Para reembolso dentro dos primeiros 7 dias da 1ª contratação paga, acione o suporte.'
      );
      await loadSubscription({ preserveMessages: true });
      setTimeout(() => scrollToElement(feedbackRef.current), 60);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível cancelar a assinatura.');
    } finally {
      setCancelling(false);
    }
  }

  return (
    <div className="space-y-6 max-w-6xl">
      <LegalPoliciesModal
        open={legalModalOpen}
        initialTab={legalTab}
        onClose={() => setLegalModalOpen(false)}
      />

      <CompanyPlanPixModal
        open={pixModalOpen}
        loading={Boolean(creatingPlanId)}
        error={pixCheckoutError}
        order={pixOrder}
        onClose={() => {
          setPixModalOpen(false);
          setPixCheckoutError('');
        }}
        onOrderUpdated={setPixOrder}
        onApproved={handlePixApproved}
      />

      {cancelModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-lg">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-red-700 dark:text-red-400">
                  Política de Cancelamento e Reembolso
                </p>
                <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-slate-100 mt-0.5">
                  Cancelar Assinatura
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCancelModalOpen(false)}
                className="p-1.5 rounded-lg text-[#334155] hover:text-[#0F172A] dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950 text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-300 space-y-1.5 leading-relaxed">
              <p>
                <strong className="text-[#0F172A] dark:text-slate-100">Sem multa ou fidelidade:</strong> o cancelamento encerra futuras cobranças e cancela eventuais faturas pendentes.
              </p>
              <p>
                <strong className="text-[#0F172A] dark:text-slate-100">Reembolso (CDC Art. 49):</strong> se esta for a primeira contratação paga realizada há até 7 dias corridos, solicite o estorno integral pelo suporte após confirmar.
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                Motivo do cancelamento (opcional)
              </label>
              <textarea
                rows={2}
                maxLength={240}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Ex: encerrando atividades, troca de plano ou pausa temporária"
                className="w-full px-3 py-2 text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-400 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setCancelModalOpen(false);
                  openLegalPolicy('cancellation');
                }}
                className="text-xs font-bold text-emerald-700 dark:text-emerald-400 underline cursor-pointer"
              >
                Ler política completa
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCancelModalOpen(false)}
                  disabled={cancelling}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Manter Plano
                </button>
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={() => void handleCancelSubscription()}
                  className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs sm:text-sm font-bold cursor-pointer"
                >
                  {cancelling ? 'Cancelando...' : 'Confirmar Cancelamento'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#0F172A] dark:text-slate-100">
            Assinatura, Planos e Faturas
          </h1>
          <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400">
            Gerencie seu plano mensal no Up Vendas, pague na hora via PIX (Mercado Pago) com QR Code automático e acompanhe suas faturas.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start">
          <button
            type="button"
            onClick={() => openLegalPolicy('billing')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Regras de Cobrança e Reembolso</span>
          </button>
          <button
            type="button"
            onClick={() => {
              void loadSubscription();
              void loadCredentialStatus();
            }}
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar Status</span>
          </button>
        </div>
      </div>

      {subStatus === 'past_due' && (
        <div className="p-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-800 dark:text-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <strong>Assinatura inadimplente:</strong> sua última cobrança não foi compensada ou o ciclo venceu. Regularize gerando um PIX na hora abaixo para restaurar +30 dias sem perder os dados da loja.
            </div>
          </div>
          <button
            type="button"
            onClick={() => openLegalPolicy('renewal')}
            className="font-semibold underline whitespace-nowrap self-start sm:self-center cursor-pointer"
          >
            Ver regras de inadimplência
          </button>
        </div>
      )}

      {subStatus === 'cancelled' && (
        <div className="p-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Ban className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <strong>Assinatura cancelada:</strong> novas cobranças foram interrompidas. Você pode reativar a qualquer momento escolhendo um plano abaixo.
            </div>
          </div>
          <button
            type="button"
            onClick={() => openLegalPolicy('cancellation')}
            className="font-semibold underline whitespace-nowrap self-start sm:self-center cursor-pointer"
          >
            Política de cancelamento e reembolso
          </button>
        </div>
      )}

      {credentialStatus && (!credentialStatus.configured || !credentialStatus.tokenValid) && (
        <div className="p-3.5 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{credentialStatus.message}</span>
        </div>
      )}

      <div ref={feedbackRef} className="space-y-2">
        {error && (
          <div className="p-3.5 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div
            className={`p-3.5 rounded-lg border text-xs flex items-center gap-2 ${
              noticeTone === 'warning'
                ? 'border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                : noticeTone === 'info'
                  ? 'border-sky-200 dark:border-sky-900/50 bg-sky-50 dark:bg-sky-950/30 text-sky-800 dark:text-sky-300'
                  : 'border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {noticeTone === 'warning' ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>{notice}</span>
          </div>
        )}
      </div>

      {/* Current Subscription Summary */}
      <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-start gap-3">
            <div
              style={{ backgroundColor: company.theme_color }}
              className="w-10 h-10 rounded-lg text-white flex items-center justify-center shrink-0"
            >
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-slate-100">
                  Plano {currentCompany?.plan_name || company.plan_name || 'Atual'}
                </h2>
                <span className={`px-2.5 py-0.5 rounded-md border text-xs font-bold ${statusMeta.badgeCls}`}>
                  {statusMeta.label}
                </span>
              </div>
              <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400 mt-1">
                Empresa: <strong className="text-[#0F172A] dark:text-slate-200">{company.trade_name}</strong> · Pagamento instantâneo via PIX (Mercado Pago)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs font-semibold text-[#334155] dark:text-slate-300">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>
              {syncedAt
                ? `Sincronizada no Firestore em ${formatDateTime(syncedAt)}`
                : 'Aguardando sincronização em nuvem pelo Painel Master'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-5">
          <div className="p-4 rounded-lg bg-[#F8FAFC] dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#334155] dark:text-slate-400">
              <CalendarClock className="w-3.5 h-3.5" />
              <span>Vencimento da Assinatura</span>
            </div>
            <div className="mt-1.5 font-mono text-sm font-extrabold text-[#0F172A] dark:text-slate-100">
              {effectiveExpiresAt ? formatDate(effectiveExpiresAt) : 'Sem vencimento definido'}
            </div>
            {daysRemaining !== null && (
              <div
                className={`mt-1 text-xs font-semibold ${
                  daysRemaining <= 5 ? 'text-amber-700 dark:text-amber-400' : 'text-[#334155] dark:text-slate-400'
                }`}
              >
                {daysRemaining > 0
                  ? `Em ${daysRemaining} dia(s)`
                  : daysRemaining === 0
                    ? 'Vence hoje'
                    : 'Ciclo expirado — renove para manter acesso completo'}
              </div>
            )}
          </div>

          <div className="p-4 rounded-lg bg-[#F8FAFC] dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-xs font-bold text-[#334155] dark:text-slate-400">Limite de Usuários</div>
            <div className="mt-1.5 font-mono text-lg font-extrabold text-[#0F172A] dark:text-slate-100 tabular-nums">
              {formatCompactLimit(currentCompany?.max_users ?? company.max_users)}
            </div>
            <div className="mt-1 text-xs font-medium text-[#334155] dark:text-slate-400">
              Operadores, gerentes e estoquistas
            </div>
          </div>

          <div className="p-4 rounded-lg bg-[#F8FAFC] dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-xs font-bold text-[#334155] dark:text-slate-400">Limite de Produtos e Serviços</div>
            <div className="mt-1.5 font-mono text-lg font-extrabold text-[#0F172A] dark:text-slate-100 tabular-nums">
              {formatCompactLimit(currentCompany?.max_products ?? company.max_products)}
            </div>
            <div className="mt-1 text-xs font-medium text-[#334155] dark:text-slate-400">
              Itens ativos no catálogo
            </div>
          </div>
        </div>
      </section>

      {/* Active Checkout MP Panel */}
      {activeInvoice && activeInvoice.status === 'pending' && (
        <section
          ref={checkoutPanelRef}
          className="p-6 rounded-xl border-2 border-emerald-600/40 bg-white dark:bg-slate-900 space-y-4 shadow-xs"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Cobrança em Aberto · {BILLING_METHOD_LABELS[activeInvoice.billing_type] || 'Checkout Mercado Pago'}
                </span>
                <span
                  className={`px-2 py-0.5 rounded border text-xs font-bold bg-[#F8FAFC] dark:bg-slate-950 border-slate-200 dark:border-slate-700 ${(INVOICE_STATUS_META[activeInvoice.status] || INVOICE_STATUS_META.pending).cls}`}
                >
                  Status: {(INVOICE_STATUS_META[activeInvoice.status] || INVOICE_STATUS_META.pending).label}
                </span>
              </div>
              <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-slate-100 mt-0.5">
                Plano {activeInvoice.plan_name} · {formatBRL(activeInvoice.amount)}
              </h3>
              <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400">
                Fatura <span className="font-mono font-bold text-[#0F172A] dark:text-slate-200">{activeInvoice.id}</span>
                {activeInvoice.mp_payment_id ? (
                  <>
                    {' '}
                    · Pagamento MP <span className="font-mono">#{activeInvoice.mp_payment_id}</span>
                  </>
                ) : null}{' '}
                · Pagamento instantâneo via PIX. Assim que confirmado, seu plano é ativado ou renovado por +30 dias automaticamente.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleVerifyInvoice(activeInvoice.id)}
              disabled={verifyingId === activeInvoice.id}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold cursor-pointer self-start"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${verifyingId === activeInvoice.id ? 'animate-spin' : ''}`} />
              <span>{verifyingId === activeInvoice.id ? 'Consultando...' : 'Verificar Pagamento'}</span>
            </button>
          </div>

          {activeInvoice.pix_qr_code && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 pt-2">
              {activeInvoice.pix_qr_code_base64 && (
                <div className="p-2 rounded-lg bg-white border border-slate-300 shrink-0 self-start">
                  <img
                    src={`data:image/png;base64,${activeInvoice.pix_qr_code_base64}`}
                    alt="QR Code PIX da cobrança pendente"
                    className="w-28 h-28 object-contain"
                  />
                </div>
              )}
              <div className="flex-1 min-w-0 space-y-2">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Código PIX Copia e Cola
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    readOnly
                    value={activeInvoice.pix_qr_code}
                    className="flex-1 min-w-[200px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyText(activeInvoice.pix_qr_code || '')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedCode ? 'Copiado!' : 'Copiar código PIX'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Plan Selection */}
      <section className="space-y-4">
        <div>
          <h2 className="font-display text-base font-extrabold text-[#0F172A] dark:text-slate-100">
            Escolher ou Renovar Plano (Ciclo de 30 dias · Somente PIX)
          </h2>
          <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400">
            Clique no plano desejado para gerar o QR Code PIX na hora pelo Mercado Pago, sem sair do sistema.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {plans.map((plan) => {
            const isCurrent = plan.id === (currentCompany?.plan_id || company.plan_id);
            const isCreating = creatingPlanId === plan.id;
            return (
              <div
                key={plan.id}
                className={`p-6 rounded-xl border bg-white dark:bg-slate-900 flex flex-col justify-between transition-colors shadow-xs ${
                  isCurrent
                    ? 'border-emerald-600 dark:border-emerald-500 ring-1 ring-emerald-600/20'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-slate-100">
                      {plan.name}
                    </h3>
                    {isCurrent && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-xs font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                        <Sparkles className="w-3 h-3" />
                        Atual
                      </span>
                    )}
                  </div>

                  <div className="mt-3 font-display text-2xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatBRL(plan.price_monthly)}
                    <span className="text-xs font-semibold text-[#334155] dark:text-slate-400"> / 30 dias</span>
                  </div>

                  <p className="mt-2 text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400 leading-relaxed">
                    {plan.description}
                  </p>

                  <dl className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs sm:text-sm">
                    <div className="flex justify-between gap-2">
                      <dt className="font-medium text-[#334155] dark:text-slate-400">Limite de usuários</dt>
                      <dd className="font-bold text-[#0F172A] dark:text-slate-100 text-right">
                        {formatPlanUsersLimit(plan.max_users)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="font-medium text-[#334155] dark:text-slate-400">Produtos/Serviços</dt>
                      <dd className="font-bold text-[#0F172A] dark:text-slate-100 text-right">
                        {formatPlanProductsLimit(plan.max_products)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="font-medium text-[#334155] dark:text-slate-400">Vendas mensais</dt>
                      <dd className="font-bold text-[#0F172A] dark:text-slate-100 text-right">
                        {formatPlanSalesLimit(plan.max_monthly_sales)}
                      </dd>
                    </div>
                  </dl>
                </div>

                <button
                  type="button"
                  disabled={Boolean(creatingPlanId)}
                  onClick={() => void handleGeneratePixCheckout(plan)}
                  style={isCurrent ? { backgroundColor: company.theme_color } : undefined}
                  className={`mt-6 w-full py-2.5 px-4 rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2 ${
                    isCurrent
                      ? 'text-white hover:opacity-90'
                      : 'bg-[#0F172A] dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-600 text-white'
                  }`}
                >
                  {isCreating ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <QrCode className="w-4 h-4" />
                  )}
                  <span>
                    {isCreating
                      ? 'Gerando PIX...'
                      : isCurrent
                        ? 'Renovar com PIX'
                        : `Assinar ${plan.name} (PIX)`}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Invoice History */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-extrabold text-[#0F172A] dark:text-slate-100">
              Histórico de Faturas e Renovações
            </h2>
            <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400">
              Registro protegido contra alterações manuais · Somente confirmações do Mercado Pago renovam o vencimento.
            </p>
          </div>
          {firebaseUser && (
            <span className="text-xs font-semibold text-[#334155] dark:text-slate-400">
              {firestoreLoading ? 'Consultando nuvem...' : `${firestoreInvoices.length} fatura(s) no Firestore`}
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800/60 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                <th className="py-3 px-5">Data</th>
                <th className="py-3 px-4">Plano / Fatura</th>
                <th className="py-3 px-4">Método</th>
                <th className="py-3 px-4">Vigência</th>
                <th className="py-3 px-4 text-right">Valor</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs sm:text-sm">
              {loading && invoices.length === 0 ? (
                <TableRowsSkeleton rows={3} columns={7} />
              ) : invoices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-0">
                    <EmptyState
                      compact
                      icon={FileText}
                      title="Nenhuma cobrança gerada ainda"
                      description="Quando você escolher ou renovar um plano acima via Pix ou Mercado Pago, as faturas e comprovantes aparecerão aqui."
                      accentColor={company.theme_color}
                    />
                  </td>
                </tr>
              ) : (
                invoices.map((inv) => {
                  const invMeta = INVOICE_STATUS_META[inv.status] || INVOICE_STATUS_META.pending;
                  return (
                    <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-5 font-mono text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {formatDateTime(inv.created_at)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 dark:text-slate-100">{inv.plan_name}</div>
                        <div className="font-mono text-xs font-medium text-slate-700 dark:text-slate-300">{inv.id}</div>
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-700 dark:text-slate-300">
                        {BILLING_METHOD_LABELS[inv.billing_type] || inv.billing_type}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {inv.period_start && inv.period_end
                          ? `${formatShortDate(inv.period_start)} → ${formatShortDate(inv.period_end)}`
                          : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                        {formatBRL(inv.amount)}
                      </td>
                      <td className={`py-3 px-4 font-bold ${invMeta.cls}`}>
                        <div>{invMeta.label}</div>
                        {inv.firestore_synced && (
                          <div className="text-xs font-medium text-slate-700 dark:text-slate-300">Nuvem OK</div>
                        )}
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap space-x-2">
                        {inv.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveInvoice(inv);
                                setTimeout(() => scrollToElement(checkoutPanelRef.current), 60);
                              }}
                              className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              Ver Cobrança
                            </button>
                            <button
                              type="button"
                              disabled={verifyingId === inv.id}
                              onClick={() => void handleVerifyInvoice(inv.id)}
                              className="px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 cursor-pointer disabled:opacity-60"
                            >
                              {verifyingId === inv.id ? 'Verificando...' : 'Verificar'}
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Billing Rules, Cancellation & Refund Summary */}
      <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xs">
        <div className="space-y-1.5 text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-300 max-w-3xl">
          <h2 className="font-display text-sm font-extrabold text-[#0F172A] dark:text-slate-100">
            Regras de Cobrança, Renovação, Inadimplência e Cancelamento
          </h2>
          <p className="leading-relaxed">
            <strong className="text-[#0F172A] dark:text-slate-100">Pagamento exclusivo via PIX:</strong> QR Code gerado na hora pelo Mercado Pago, com compensação e liberação automática de +30 dias em segundos.{' '}
            <strong className="text-[#0F172A] dark:text-slate-100">Cancelamento:</strong> sem multa ou fidelidade, com direito a reembolso integral em até 7 dias corridos na 1ª contratação paga.
          </p>
          <div className="flex flex-wrap gap-4 pt-1 text-xs">
            <button
              type="button"
              onClick={() => openLegalPolicy('billing')}
              className="font-bold text-emerald-700 dark:text-emerald-400 underline cursor-pointer"
            >
              Regras de Cobrança PIX
            </button>
            <button
              type="button"
              onClick={() => openLegalPolicy('renewal')}
              className="font-bold text-emerald-700 dark:text-emerald-400 underline cursor-pointer"
            >
              Renovação e Inadimplência
            </button>
            <button
              type="button"
              onClick={() => openLegalPolicy('cancellation')}
              className="font-bold text-emerald-700 dark:text-emerald-400 underline cursor-pointer"
            >
              Cancelamento e Reembolso
            </button>
          </div>
        </div>

        {subStatus !== 'cancelled' && (
          <button
            type="button"
            onClick={() => setCancelModalOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-red-300 dark:border-red-900/60 text-red-700 dark:text-red-300 text-xs sm:text-sm font-bold hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors self-start lg:self-center whitespace-nowrap cursor-pointer"
          >
            <Ban className="w-3.5 h-3.5" />
            <span>Cancelar Assinatura</span>
          </button>
        )}
      </section>
    </div>
  );
};
