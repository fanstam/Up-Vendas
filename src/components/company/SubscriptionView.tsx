import {
  AlertCircle,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  QrCode,
  RefreshCw,
  Repeat,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import QRCode from 'qrcode';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFirebase } from '../../contexts/FirebaseContext';
import { ApiError, apiFetch, formatBRL, formatDateTime, formatShortDate } from '../../lib/api';
import { listFaturasFirestore } from '../../services/firebase';
import type { FaturaEmpresaDoc } from '../../services/firebase/types';
import type { Company, MpReturnContext, Plan, SubscriptionInvoice, SubscriptionStatus } from '../../types/pos';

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
    subscription_synced_at: string | null;
  };
  plans: Plan[];
  invoices: SubscriptionInvoice[];
}

type BillingType = 'pix' | 'recurring' | 'checkout';

interface CredentialStatus {
  configured: boolean;
  tokenValid: boolean;
  pixMethodActive: boolean;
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
  rejected: { label: 'Recusado', cls: 'text-red-600 dark:text-red-400' },
  cancelled: { label: 'Cancelado', cls: 'text-slate-500 dark:text-slate-400' },
  refunded: { label: 'Reembolsado', cls: 'text-slate-500 dark:text-slate-400' },
};

const BILLING_METHOD_LABELS: Record<BillingType, string> = {
  pix: 'Pix Mensal',
  recurring: 'Assinatura Recorrente',
  checkout: 'Checkout Mercado Pago',
};

function sanitizeBase64Png(raw?: string): string | null {
  if (!raw) return null;
  const withoutPrefix = raw.trim().replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/i, '');
  const cleaned = withoutPrefix.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  return cleaned.length > 0 && /^[A-Za-z0-9+/=]+$/.test(cleaned) ? cleaned : null;
}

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

  const [billingType, setBillingType] = useState<BillingType>('pix');
  const [subData, setSubData] = useState<SubscriptionPayload | null>(null);
  const [activeInvoice, setActiveInvoice] = useState<SubscriptionInvoice | null>(null);
  const [fallbackQrDataUrl, setFallbackQrDataUrl] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [credentialStatus, setCredentialStatus] = useState<CredentialStatus | null>(null);

  const [firestoreInvoices, setFirestoreInvoices] = useState<FaturaEmpresaDoc[]>([]);
  const [firestoreLoading, setFirestoreLoading] = useState(false);

  const companyRef = useRef(company);
  companyRef.current = company;
  const onCompanyUpdatedRef = useRef(onCompanyUpdated);
  onCompanyUpdatedRef.current = onCompanyUpdated;

  const feedbackRef = useRef<HTMLDivElement | null>(null);
  const pixPanelRef = useRef<HTMLElement | null>(null);
  const handledReturnKeyRef = useRef<string | null>(null);

  const scrollToElement = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    requestAnimationFrame(() => {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }, []);

  const loadSubscription = useCallback(
    async (options?: { preserveMessages?: boolean }) => {
      setLoading(true);
      if (!options?.preserveMessages) {
        setError('');
      }
      try {
        const current = companyRef.current;
        const data = await apiFetch<SubscriptionPayload>(
          `/api/mercadopago/subscription?companyId=${encodeURIComponent(current.id)}`
        );
        setSubData(data);

        // Keep shell company summary aligned with latest subscription info without re-triggering loadSubscription
        if (
          data.company &&
          (data.company.plan_id !== current.plan_id ||
            data.company.subscription_status !== current.subscription_status ||
            data.company.subscription_expires_at !== current.subscription_expires_at ||
            data.company.max_users !== current.max_users ||
            data.company.max_products !== current.max_products)
        ) {
          onCompanyUpdatedRef.current({
            ...current,
            plan_id: data.company.plan_id,
            plan_name: data.company.plan_name,
            subscription_status: data.company.subscription_status,
            subscription_expires_at: data.company.subscription_expires_at,
            max_users: data.company.max_users,
            max_products: data.company.max_products,
            subscription_synced_at: data.company.subscription_synced_at,
          });
        }

        const firstPending = data.invoices.find((inv) => inv.status === 'pending');
        setActiveInvoice((prev) => {
          if (prev) {
            const updatedPrev = data.invoices.find((i) => i.id === prev.id);
            if (updatedPrev) {
              return {
                ...updatedPrev,
                pix_qr_code: updatedPrev.pix_qr_code || prev.pix_qr_code,
                pix_qr_code_base64: updatedPrev.pix_qr_code_base64 || prev.pix_qr_code_base64,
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
    },
    []
  );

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

  const safePixBase64 = sanitizeBase64Png(activeInvoice?.pix_qr_code_base64);
  const safeCheckoutUrl = sanitizeExternalUrl(activeInvoice?.checkout_url);

  useEffect(() => {
    let cancelled = false;
    const code = activeInvoice?.pix_qr_code?.trim();
    if (!code || safePixBase64) {
      setFallbackQrDataUrl(null);
      return;
    }
    void QRCode.toDataURL(code, { width: 320, margin: 2 })
      .then((url) => {
        if (!cancelled) setFallbackQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setFallbackQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeInvoice?.pix_qr_code, safePixBase64]);

  async function handleGenerateCharge(plan: Plan) {
    setCreatingPlanId(plan.id);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{
        invoice: SubscriptionInvoice;
        pix?: {
          id?: string;
          payment_id?: string;
          status?: string;
          qr_code?: string;
          qr_code_base64?: string;
          ticket_url?: string;
          expiration?: string | null;
        };
      }>('/api/mercadopago/create-checkout', {
        method: 'POST',
        body: JSON.stringify({
          companyId: company.id,
          planId: plan.id,
          billingType,
        }),
      });

      const mergedInvoice: SubscriptionInvoice = {
        ...res.invoice,
        pix_qr_code: res.invoice.pix_qr_code || res.pix?.qr_code || '',
        pix_qr_code_base64: res.invoice.pix_qr_code_base64 || res.pix?.qr_code_base64 || undefined,
        checkout_url: res.invoice.checkout_url || res.pix?.ticket_url || '',
        pix_expiration: res.invoice.pix_expiration ?? res.pix?.expiration ?? null,
      };

      setActiveInvoice(mergedInvoice);

      if (billingType === 'pix') {
        if (mergedInvoice.pix_qr_code || mergedInvoice.pix_qr_code_base64) {
          setNoticeTone('info');
          setNotice(
            `Cobrança Pix gerada para o plano ${plan.name}. Escaneie o QR Code ou copie o código Copia e Cola abaixo.`
          );
        } else if (mergedInvoice.checkout_url) {
          setNoticeTone('info');
          setNotice(
            `Cobrança Pix gerada para o plano ${plan.name}. Use o link "Abrir Ticket Pix" ou clique em Verificar Pagamento.`
          );
        } else {
          setError(
            'A cobrança foi criada, mas o Mercado Pago não retornou o QR Code Pix. Clique em "Verificar Pagamento" ou tente via Checkout MP.'
          );
        }
      } else {
        setNoticeTone('info');
        setNotice(`Link de pagamento gerado para o plano ${plan.name}. Conclua o pagamento no Mercado Pago.`);
      }

      await loadSubscription({ preserveMessages: true });
      setTimeout(() => scrollToElement(pixPanelRef.current || feedbackRef.current), 60);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível gerar a cobrança no Mercado Pago.');
      setTimeout(() => scrollToElement(feedbackRef.current), 60);
    } finally {
      setCreatingPlanId(null);
    }
  }

  const handleVerifyInvoice = useCallback(
    async (invoiceId: string, returnHint?: MpReturnContext['statusHint']) => {
      setVerifyingId(invoiceId);
      setError('');
      setNotice('');
      try {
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
        }>(`/api/mercadopago/verify-invoice/${encodeURIComponent(invoiceId)}`, {
          method: 'POST',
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
            'Pagamento recusado pelo Mercado Pago. Gere uma nova cobrança ou escolha outra forma de pagamento.'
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

    if (mpReturn.invoiceId) {
      void handleVerifyInvoice(mpReturn.invoiceId, mpReturn.statusHint).finally(() => {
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
      setNotice('Selecione o código exibido na caixa acima para copiar manualmente.');
    }
  }

  const currentCompany = subData?.company;
  const subStatus: SubscriptionStatus = currentCompany?.subscription_status || company.subscription_status || 'active';
  const statusMeta = SUB_STATUS_META[subStatus] || SUB_STATUS_META.pending;

  const daysRemaining = useMemo(() => {
    const exp = currentCompany?.subscription_expires_at || company.subscription_expires_at;
    if (!exp) return null;
    const ms = Date.parse(exp) - Date.now();
    return Math.ceil(ms / 86400_000);
  }, [currentCompany?.subscription_expires_at, company.subscription_expires_at]);

  const plans = subData?.plans || [];
  const invoices = subData?.invoices || [];
  const pixQrImageSrc = safePixBase64 ? `data:image/png;base64,${safePixBase64}` : fallbackQrDataUrl;

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold">Assinatura, Planos e Faturas</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Gerencie seu plano mensal no Up Vendas, gere cobranças via Pix ou Assinatura Recorrente e acompanhe suas faturas.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            void loadSubscription();
            void loadCredentialStatus();
          }}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Atualizar Status</span>
        </button>
      </div>

      {credentialStatus && billingType === 'pix' && (!credentialStatus.tokenValid || !credentialStatus.pixMethodActive) && (
        <div className="p-3.5 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{credentialStatus.message}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setBillingType('checkout');
              setNoticeTone('info');
              setNotice('Modo alterado para Checkout MP. Clique no plano desejado para gerar o link de pagamento.');
            }}
            className="px-3 py-1.5 rounded-md bg-amber-700 hover:bg-amber-800 text-white font-semibold whitespace-nowrap cursor-pointer self-start sm:self-auto"
          >
            Usar Checkout MP
          </button>
        </div>
      )}

      <div ref={feedbackRef} className="space-y-2">
        {error && (
          <div className="p-3.5 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
            {billingType === 'pix' && (
              <button
                type="button"
                onClick={() => {
                  setBillingType('checkout');
                  setError('');
                  setNoticeTone('info');
                  setNotice('Modo alterado para Checkout MP. Clique no plano desejado para gerar o link de pagamento.');
                }}
                className="px-3 py-1.5 rounded-md bg-red-700 hover:bg-red-800 text-white font-semibold whitespace-nowrap cursor-pointer self-start sm:self-auto"
              >
                Usar Checkout MP
              </button>
            )}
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
      <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-start gap-3">
            <div
              style={{ backgroundColor: company.theme_color }}
              className="w-10 h-10 rounded-lg text-white flex items-center justify-center shrink-0"
            >
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-display text-lg font-bold">
                  Plano {currentCompany?.plan_name || company.plan_name || 'Atual'}
                </h2>
                <span className={`px-2.5 py-0.5 rounded-md border text-[11px] font-semibold ${statusMeta.badgeCls}`}>
                  {statusMeta.label}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Empresa: <strong>{company.trade_name}</strong> · Integração protegida via Mercado Pago
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <ShieldCheck className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            <span>
              {currentCompany?.subscription_synced_at
                ? `Sincronizada no Firestore em ${formatDateTime(currentCompany.subscription_synced_at)}`
                : 'Aguardando sincronização em nuvem pelo Painel Master'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-5">
          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <CalendarClock className="w-3.5 h-3.5" />
              <span>Vencimento da Assinatura</span>
            </div>
            <div className="mt-1.5 font-mono text-sm font-bold">
              {currentCompany?.subscription_expires_at
                ? formatDateTime(currentCompany.subscription_expires_at)
                : 'Sem vencimento definido'}
            </div>
            {daysRemaining !== null && (
              <div
                className={`mt-1 text-[11px] font-medium ${
                  daysRemaining <= 5 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {daysRemaining > 0
                  ? `${daysRemaining} dia(s) restante(s) no ciclo atual`
                  : 'Ciclo expirado — renove para manter acesso completo'}
              </div>
            )}
          </div>

          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">Limite de Usuários</div>
            <div className="mt-1.5 font-mono text-lg font-bold tabular-nums">
              {currentCompany?.max_users ?? company.max_users}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Operadores, gerentes e estoquistas
            </div>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">Limite de Produtos e Serviços</div>
            <div className="mt-1.5 font-mono text-lg font-bold tabular-nums">
              {(currentCompany?.max_products ?? company.max_products).toLocaleString('pt-BR')}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Itens ativos no catálogo
            </div>
          </div>
        </div>
      </section>

      {/* Active Checkout / Pix Panel */}
      {activeInvoice &&
        (activeInvoice.status === 'pending' ||
          (activeInvoice.billing_type === 'pix' &&
            Boolean(activeInvoice.pix_qr_code || pixQrImageSrc || safeCheckoutUrl))) && (
          <section
            ref={pixPanelRef}
            className="p-6 rounded-xl border-2 border-teal-600/40 bg-white dark:bg-slate-900 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                    {activeInvoice.status === 'approved' ? 'Cobrança Paga' : 'Cobrança em Aberto'} ·{' '}
                    {BILLING_METHOD_LABELS[activeInvoice.billing_type]}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded border text-[10px] font-semibold bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 ${(INVOICE_STATUS_META[activeInvoice.status] || INVOICE_STATUS_META.pending).cls}`}
                  >
                    Status: {(INVOICE_STATUS_META[activeInvoice.status] || INVOICE_STATUS_META.pending).label}
                  </span>
                </div>
                <h3 className="font-display text-lg font-bold mt-0.5">
                  Plano {activeInvoice.plan_name} · {formatBRL(activeInvoice.amount)}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Fatura <span className="font-mono">{activeInvoice.id}</span>
                  {activeInvoice.mp_payment_id ? (
                    <>
                      {' '}
                      · Pagamento MP <span className="font-mono">#{activeInvoice.mp_payment_id}</span>
                    </>
                  ) : null}{' '}
                  · Assim que o pagamento for aprovado, seu plano é renovado por +30 dias automaticamente.
                </p>
              </div>
              {activeInvoice.status === 'pending' && (
                <button
                  type="button"
                  onClick={() => void handleVerifyInvoice(activeInvoice.id)}
                  disabled={verifyingId === activeInvoice.id}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer self-start"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${verifyingId === activeInvoice.id ? 'animate-spin' : ''}`} />
                  <span>{verifyingId === activeInvoice.id ? 'Consultando...' : 'Verificar Pagamento'}</span>
                </button>
              )}
            </div>

            {activeInvoice.billing_type === 'pix' && (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-5 pt-2">
                {pixQrImageSrc && (
                  <div className="md:col-span-4 flex flex-col items-center justify-center p-4 rounded-lg bg-white border border-slate-200">
                    <img
                      src={pixQrImageSrc}
                      alt="QR Code Pix Mercado Pago"
                      className="w-44 h-44 object-contain"
                    />
                    {activeInvoice.pix_expiration && (
                      <span className="mt-2 text-[11px] text-slate-500">
                        Expira em {formatDateTime(activeInvoice.pix_expiration)}
                      </span>
                    )}
                  </div>
                )}
                <div className={`${pixQrImageSrc ? 'md:col-span-8' : 'md:col-span-12'} space-y-3`}>
                  <div className="text-xs font-semibold">Pix Copia e Cola</div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs break-all max-h-28 overflow-y-auto select-all">
                    {activeInvoice.pix_qr_code ||
                      'Código Pix Copia e Cola não retornado pelo Mercado Pago. Use "Verificar Pagamento" ou o link abaixo.'}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {activeInvoice.pix_qr_code && (
                      <button
                        type="button"
                        onClick={() => void handleCopyText(activeInvoice.pix_qr_code)}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedCode ? 'Código Pix Copiado' : 'Copiar Código Pix'}</span>
                      </button>
                    )}
                    {safeCheckoutUrl && (
                      <a
                        href={safeCheckoutUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Abrir Ticket Pix</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setBillingType('checkout');
                        setNoticeTone('info');
                        setNotice('Modo alterado para Checkout MP. Escolha o plano desejado para gerar o link de pagamento.');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>Usar Checkout MP</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

          {activeInvoice.billing_type !== 'pix' && safeCheckoutUrl && (
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <a
                href={safeCheckoutUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{ backgroundColor: company.theme_color }}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-white text-xs font-semibold hover:opacity-90 transition-opacity"
              >
                <ExternalLink className="w-4 h-4" />
                <span>Pagar no Checkout Seguro do Mercado Pago</span>
              </a>
              <button
                type="button"
                onClick={() => handleCopyText(safeCheckoutUrl)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCode ? 'Link Copiado' : 'Copiar Link de Pagamento'}</span>
              </button>
            </div>
          )}
        </section>
      )}

      {/* Plan Selection + Billing Type */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-bold">Escolher ou Renovar Plano Mensal</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Selecione a forma de pagamento desejada e clique no plano para gerar a cobrança.
            </p>
          </div>

          <div className="inline-flex p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 self-start">
            <button
              type="button"
              onClick={() => setBillingType('pix')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                billingType === 'pix'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Pix Mensal</span>
            </button>
            <button
              type="button"
              onClick={() => setBillingType('recurring')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                billingType === 'recurring'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Repeat className="w-3.5 h-3.5" />
              <span>Recorrente</span>
            </button>
            <button
              type="button"
              onClick={() => setBillingType('checkout')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                billingType === 'checkout'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>Checkout MP</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {plans.map((plan) => {
            const isCurrent = plan.id === (currentCompany?.plan_id || company.plan_id);
            const isCreating = creatingPlanId === plan.id;
            return (
              <div
                key={plan.id}
                className={`p-6 rounded-xl border bg-white dark:bg-slate-900 flex flex-col justify-between transition-colors ${
                  isCurrent
                    ? 'border-teal-600 dark:border-teal-500 ring-1 ring-teal-600/20'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-lg font-bold">{plan.name}</h3>
                    {isCurrent && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300">
                        <Sparkles className="w-3 h-3" />
                        Atual
                      </span>
                    )}
                  </div>

                  <div className="mt-3 font-display text-2xl font-bold tabular-nums text-teal-700 dark:text-teal-400">
                    {formatBRL(plan.price_monthly)}
                    <span className="text-xs font-normal text-slate-500 dark:text-slate-400"> / mês</span>
                  </div>

                  <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{plan.description}</p>

                  <dl className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
                    <div className="flex justify-between">
                      <dt className="text-slate-500 dark:text-slate-400">Usuários incluídos</dt>
                      <dd className="font-mono font-semibold tabular-nums">{plan.max_users}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500 dark:text-slate-400">Produtos/Serviços</dt>
                      <dd className="font-mono font-semibold tabular-nums">
                        {plan.max_products.toLocaleString('pt-BR')}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500 dark:text-slate-400">Vendas/mês</dt>
                      <dd className="font-mono font-semibold tabular-nums">
                        {plan.max_monthly_sales.toLocaleString('pt-BR')}
                      </dd>
                    </div>
                  </dl>
                </div>

                <button
                  type="button"
                  disabled={Boolean(creatingPlanId)}
                  onClick={() => void handleGenerateCharge(plan)}
                  style={isCurrent ? { backgroundColor: company.theme_color } : undefined}
                  className={`mt-6 w-full py-2.5 px-4 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                    isCurrent
                      ? 'text-white hover:opacity-90'
                      : 'bg-slate-900 dark:bg-teal-700 hover:bg-slate-800 dark:hover:bg-teal-600 text-white'
                  }`}
                >
                  {isCreating
                    ? 'Gerando cobrança...'
                    : isCurrent
                      ? `Renovar via ${BILLING_METHOD_LABELS[billingType]}`
                      : `Mudar para ${plan.name}`}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Invoice History */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-bold">Histórico de Faturas e Renovações</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Registro protegido contra alterações manuais · Somente confirmações do Mercado Pago renovam o vencimento.
            </p>
          </div>
          {firebaseUser && (
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {firestoreLoading ? 'Consultando nuvem...' : `${firestoreInvoices.length} fatura(s) no Firestore`}
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-3 px-5 font-medium">Data</th>
                <th className="py-3 px-4 font-medium">Plano / Fatura</th>
                <th className="py-3 px-4 font-medium">Método</th>
                <th className="py-3 px-4 font-medium">Vigência</th>
                <th className="py-3 px-4 font-medium text-right">Valor</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-5 font-medium text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {invoices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    Nenhuma cobrança gerada ainda para esta empresa.
                  </td>
                </tr>
              ) : (
                invoices.map((inv) => {
                  const invMeta = INVOICE_STATUS_META[inv.status] || INVOICE_STATUS_META.pending;
                  return (
                    <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-5 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatDateTime(inv.created_at)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold">{inv.plan_name}</div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{inv.id}</div>
                      </td>
                      <td className="py-3 px-4">{BILLING_METHOD_LABELS[inv.billing_type] || inv.billing_type}</td>
                      <td className="py-3 px-4 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {inv.period_start && inv.period_end
                          ? `${formatShortDate(inv.period_start)} → ${formatShortDate(inv.period_end)}`
                          : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
                        {formatBRL(inv.amount)}
                      </td>
                      <td className={`py-3 px-4 font-semibold ${invMeta.cls}`}>
                        <div>{invMeta.label}</div>
                        {inv.firestore_synced && (
                          <div className="text-[10px] font-normal text-slate-400">Nuvem OK</div>
                        )}
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap space-x-2">
                        {inv.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveInvoice(inv);
                                setTimeout(() => scrollToElement(pixPanelRef.current), 60);
                              }}
                              className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              Ver Cobrança
                            </button>
                            <button
                              type="button"
                              disabled={verifyingId === inv.id}
                              onClick={() => void handleVerifyInvoice(inv.id)}
                              className="px-2.5 py-1 rounded bg-teal-700 text-white font-medium hover:bg-teal-800 cursor-pointer disabled:opacity-60"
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
    </div>
  );
};
