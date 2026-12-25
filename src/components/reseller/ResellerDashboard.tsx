import React, { useCallback, useEffect, useState } from 'react';
import {
  CalendarPlus,
  Check,
  Coins,
  Copy,
  Handshake,
  LogOut,
  Moon,
  Package,
  RefreshCw,
  Save,
  Sparkles,
  Store,
  Sun,
  Wallet,
} from 'lucide-react';
import { apiFetch, ApiError, formatBRL, formatDate, formatDateTime } from '../../lib/api';
import {
  type AuthSession,
  type BusinessSegment,
  RESELLER_BILLING_MODE_LABELS,
  RESELLER_COMMISSION_STATUS_LABELS,
  RESELLER_CREDIT_PLANS,
  RESELLER_CREDIT_TX_TYPE_LABELS,
  RESELLER_STATUS_LABELS,
  type Reseller,
  type ResellerCommission,
  type ResellerCreditPackage,
  type ResellerCreditPlanDef,
  type ResellerCreditPlanSlug,
  type ResellerCreditTransaction,
  type ResellerCreditTxType,
  SEGMENT_LABELS,
  resolveResellerCreditPlan,
} from '../../types/pos';
import { ModalDialog } from '../ui/ModalDialog';

interface ResellerDashboardProps {
  session: AuthSession;
  darkMode: boolean;
  onToggleTheme: () => void;
  onLogout: () => void;
}

interface ResellerCompanySummary {
  id: string;
  trade_name: string;
  name: string;
  segment: string;
  status: string;
  plan_name: string;
  credit_plan?: ResellerCreditPlanSlug;
  credit_cost?: number;
  subscription_status: string;
  subscription_expires_at: string | null;
  created_at: string;
}

interface ResellerDashboardData {
  reseller: Reseller;
  summary: {
    total_companies: number;
    active_companies: number;
    pending_commission_total: number;
    paid_commission_total: number;
    credit_balance: number;
  };
  companies: ResellerCompanySummary[];
  commissions: ResellerCommission[];
  credit_plans: ResellerCreditPlanDef[];
  credit_packages: ResellerCreditPackage[];
  credit_transactions: ResellerCreditTransaction[];
}

const COMPANY_STATUS_META: Record<string, { label: string; className: string }> = {
  active: {
    label: 'Ativa',
    className:
      'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  },
  suspended: {
    label: 'Suspensa',
    className:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  },
  blocked: {
    label: 'Bloqueada',
    className:
      'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800',
  },
};

const SUB_STATUS_LABELS: Record<string, string> = {
  active: 'Ativa',
  trial: 'Em teste',
  past_due: 'Em atraso',
  cancelled: 'Cancelada',
  pending: 'Pendente',
};

const TX_TYPE_BADGE: Record<ResellerCreditTxType, string> = {
  recarga:
    'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  consumo:
    'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  ajuste:
    'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
};

function estimateNextExpiry(currentIso: string | null): string {
  const parsed = currentIso ? Date.parse(currentIso) : NaN;
  const baseMs = Number.isFinite(parsed) && parsed > Date.now() ? parsed : Date.now();
  return new Date(baseMs + 30 * 86400_000).toISOString();
}

export const ResellerDashboard: React.FC<ResellerDashboardProps> = ({
  session,
  darkMode,
  onToggleTheme,
  onLogout,
}) => {
  const [data, setData] = useState<ResellerDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [pixKey, setPixKey] = useState(session.reseller?.pix_key || '');
  const [pixHolder, setPixHolder] = useState(session.reseller?.pix_holder_name || '');
  const [phone, setPhone] = useState(session.reseller?.phone || '');
  const [savingPix, setSavingPix] = useState(false);
  const [pixSaved, setPixSaved] = useState(false);
  const [pixError, setPixError] = useState('');

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const [renewTarget, setRenewTarget] = useState<ResellerCompanySummary | null>(null);
  const [renewing, setRenewing] = useState(false);
  const [renewError, setRenewError] = useState('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<ResellerDashboardData>('/api/reseller/dashboard');
      setData(res);
      setPixKey(res.reseller.pix_key || '');
      setPixHolder(res.reseller.pix_holder_name || '');
      setPhone(res.reseller.phone || '');
    } catch (err) {
      setError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Não foi possível carregar os dados do painel de revendedor.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const reseller = data?.reseller || session.reseller;
  const creditBalance = data?.summary.credit_balance ?? reseller?.credit_balance ?? 0;
  const creditPlans = data?.credit_plans?.length ? data.credit_plans : RESELLER_CREDIT_PLANS;
  const creditPackages = data?.credit_packages ?? [];
  const creditTransactions = data?.credit_transactions ?? [];

  const referralCode = reseller?.codigo_indicacao || '';
  const referralOrigin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://upvendasapp.com.br';
  const referralLink = referralCode ? `${referralOrigin}/?ref=${encodeURIComponent(referralCode)}` : '';

  async function handleCopy(text: string, type: 'code' | 'link') {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'code') {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 1800);
      } else {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 1800);
      }
    } catch {
      // Clipboard blocked in restricted browser contexts
    }
  }

  async function handleSavePix(e: React.FormEvent) {
    e.preventDefault();
    setSavingPix(true);
    setPixError('');
    setPixSaved(false);
    try {
      const res = await apiFetch<{ reseller: Reseller }>('/api/reseller/pix', {
        method: 'PATCH',
        body: JSON.stringify({
          pix_key: pixKey,
          pix_holder_name: pixHolder,
          phone,
        }),
      });
      setData((prev) => (prev ? { ...prev, reseller: res.reseller } : prev));
      setPixSaved(true);
      setTimeout(() => setPixSaved(false), 2500);
    } catch (err) {
      setPixError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Erro ao salvar dados PIX.'
      );
    } finally {
      setSavingPix(false);
    }
  }

  async function handleConfirmRenew() {
    if (!renewTarget) return;
    setRenewing(true);
    setRenewError('');
    setNotice('');
    try {
      const res = await apiFetch<{
        reseller: Reseller;
        company: ResellerCompanySummary;
        transaction: ResellerCreditTransaction;
        plan: ResellerCreditPlanDef;
        cost: number;
      }>(`/api/reseller/companies/${renewTarget.id}/renew`, {
        method: 'POST',
      });
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          reseller: res.reseller,
          summary: {
            ...prev.summary,
            credit_balance: res.reseller.credit_balance,
            active_companies: prev.companies
              .map((c) => (c.id === res.company.id ? res.company : c))
              .filter((c) => c.status === 'active').length,
          },
          companies: prev.companies.map((c) => (c.id === res.company.id ? res.company : c)),
          credit_transactions: [res.transaction, ...prev.credit_transactions],
        };
      });
      setNotice(
        `Loja "${res.company.trade_name}" ativada/renovada por +30 dias (-${res.cost} crédito${res.cost > 1 ? 's' : ''} · Plano ${res.plan.label}). Nova validade: ${formatDate(res.company.subscription_expires_at || '')}.`
      );
      setRenewTarget(null);
    } catch (err) {
      setRenewError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Não foi possível renovar esta loja.'
      );
    } finally {
      setRenewing(false);
    }
  }

  const statusStyle =
    reseller?.status === 'ativo'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
      : reseller?.status === 'pendente'
        ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
        : 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800';

  const renewPlan = renewTarget ? resolveResellerCreditPlan(renewTarget.credit_plan) : null;
  const renewCanAfford = renewPlan ? creditBalance >= renewPlan.credit_cost : false;

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-20 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/logo.jpg"
              alt="Up Vendas"
              className="w-9 h-9 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100 truncate">
                  Painel do Revendedor
                </h1>
                {reseller && (
                  <span
                    className={`hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border ${statusStyle}`}
                  >
                    {RESELLER_STATUS_LABELS[reseller.status]}
                  </span>
                )}
                {reseller && (
                  <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700">
                    {RESELLER_BILLING_MODE_LABELS[reseller.billing_mode || 'commission']}
                  </span>
                )}
              </div>
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate">
                {reseller?.name} · {reseller?.email}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadDashboard()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
              title="Atualizar dados"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Atualizar</span>
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label={darkMode ? 'Ativar modo claro' : 'Ativar modo escuro'}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {error && (
          <div
            role="alert"
            className="p-4 rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-sm font-medium text-red-800 dark:text-red-200"
          >
            {error}
          </div>
        )}
        {notice && (
          <div className="p-4 rounded-xl border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-sm font-bold text-emerald-900 dark:text-emerald-200">
            {notice}
          </div>
        )}

        {/* KPI Cards */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-teal-200 dark:border-teal-800/80 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                Saldo de Créditos
              </span>
              <Coins className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            </div>
            <div className="mt-2 font-mono text-2xl font-extrabold text-teal-800 dark:text-teal-300 tabular-nums">
              {creditBalance} <span className="text-sm font-bold">crédito{creditBalance === 1 ? '' : 's'}</span>
            </div>
            <p className="mt-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              Use para ativar ou renovar lojas por +30 dias
            </p>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                Pendente
              </span>
              <Wallet className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            </div>
            <div className="mt-2 font-mono text-2xl font-extrabold text-amber-700 dark:text-amber-300 tabular-nums">
              {formatBRL(data?.summary.pending_commission_total ?? 0)}
            </div>
            <p className="mt-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              Comissões aguardando repasse PIX
            </p>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                Pago
              </span>
              <Handshake className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="mt-2 font-mono text-2xl font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
              {formatBRL(data?.summary.paid_commission_total ?? 0)}
            </div>
            <p className="mt-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              Total acumulado já repassado
            </p>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                Total de lojas ativas
              </span>
              <Store className="w-4 h-4 text-slate-700 dark:text-slate-300" />
            </div>
            <div className="mt-2 font-mono text-2xl font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
              {data?.summary.active_companies ?? 0}
            </div>
            <p className="mt-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              {data?.summary.total_companies ?? 0} loja(s) vinculada(s) · Comissão{' '}
              {Number(reseller?.percentual_comissao ?? 0).toFixed(1)}%
            </p>
          </div>
        </section>

        {/* Plans & Credit Packages */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  <span>Planos e Custo em Créditos</span>
                </h2>
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mt-0.5">
                  Cada ativação ou renovação concede +30 dias de acesso à loja.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {creditPlans.map((plan) => (
                <div
                  key={plan.slug}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 flex flex-col justify-between gap-2"
                >
                  <div>
                    <div className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                      {plan.label}
                    </div>
                    <p className="mt-1 text-xs font-medium text-slate-700 dark:text-slate-300 leading-snug">
                      {plan.description}
                    </p>
                  </div>
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex items-baseline justify-between gap-1">
                    <span className="font-mono text-lg font-extrabold text-teal-800 dark:text-teal-300">
                      {plan.credit_cost} cr
                    </span>
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      / {plan.days} dias
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-4">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Package className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <span>Pacotes de Recarga (Referência)</span>
              </h2>
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mt-0.5">
                Solicite a recarga do pacote desejado ao administrador Master.
              </p>
            </div>
            {creditPackages.length === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 text-center">
                Nenhum pacote de créditos ativo no momento.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {creditPackages.map((pkg) => {
                  const unitCost = pkg.credits > 0 ? pkg.price_brl / pkg.credits : 0;
                  return (
                    <div
                      key={pkg.id}
                      className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/50 dark:bg-emerald-950/20 flex flex-col justify-between gap-2"
                    >
                      <div>
                        <div className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                          {pkg.name}
                        </div>
                        <div className="mt-1 font-mono text-lg font-extrabold text-emerald-800 dark:text-emerald-300">
                          {pkg.credits} cr
                        </div>
                      </div>
                      <div className="pt-2 border-t border-emerald-200/80 dark:border-emerald-800/60">
                        <div className="font-mono text-sm font-extrabold text-slate-900 dark:text-slate-100">
                          {formatBRL(pkg.price_brl)}
                        </div>
                        <div className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                          {formatBRL(unitCost)} / crédito
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Referral & PIX */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-4">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Código e Link de Indicação
              </h2>
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mt-0.5">
                Compartilhe com novos estabelecimentos para vincular à sua carteira.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Seu Código
                </label>
                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    value={referralCode}
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-950 font-mono text-sm font-bold text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopy(referralCode, 'code')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-xs font-bold hover:bg-slate-800 dark:hover:bg-emerald-700 cursor-pointer whitespace-nowrap"
                  >
                    {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedCode ? 'Copiado!' : 'Copiar'}</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Seu Link
                </label>
                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    value={referralLink}
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopy(referralLink, 'link')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
                  >
                    {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedLink ? 'Copiado!' : 'Copiar link'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <form
            onSubmit={handleSavePix}
            className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-3"
          >
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Dados PIX para Repasse
              </h2>
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mt-0.5">
                Mantenha sua chave PIX atualizada para recebimento das comissões.
              </p>
            </div>

            {pixError && (
              <div className="p-2.5 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs font-medium text-red-800 dark:text-red-200">
                {pixError}
              </div>
            )}
            {pixSaved && (
              <div className="p-2.5 rounded-lg border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs font-bold text-emerald-800 dark:text-emerald-200">
                Dados PIX atualizados com sucesso.
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Chave PIX
                </label>
                <input
                  value={pixKey}
                  onChange={(e) => setPixKey(e.target.value)}
                  placeholder="CPF, CNPJ, e-mail, telefone ou chave aleatória"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Nome do Titular
                </label>
                <input
                  value={pixHolder}
                  onChange={(e) => setPixHolder(e.target.value)}
                  placeholder="Nome completo ou razão social"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Telefone / WhatsApp
                </label>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="(00) 00000-0000"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={savingPix}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingPix ? 'Salvando...' : 'Salvar dados PIX'}</span>
              </button>
            </div>
          </form>
        </section>

        {/* Linked Stores Table */}
        <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Lojas da Sua Carteira
              </h2>
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mt-0.5">
                Ative ou renove estabelecimentos vinculados por +30 dias usando seus créditos.
              </p>
            </div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 text-xs font-bold text-teal-900 dark:text-teal-200 self-start sm:self-auto">
              <Coins className="w-3.5 h-3.5" />
              <span>Saldo: {creditBalance} cr</span>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-100 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80">
                  <th className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                    Loja
                  </th>
                  <th className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                    Segmento
                  </th>
                  <th className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                    Plano (Créditos)
                  </th>
                  <th className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                    Assinatura
                  </th>
                  <th className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                    Status
                  </th>
                  <th className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300 text-right">
                    Renovação
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-sm">
                {loading && !data ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-700 dark:text-slate-300 font-medium">
                      Carregando carteira de lojas...
                    </td>
                  </tr>
                ) : !data || data.companies.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-700 dark:text-slate-300 font-medium">
                      Nenhuma loja vinculada à sua carteira ainda. Compartilhe seu código de indicação.
                    </td>
                  </tr>
                ) : (
                  data.companies.map((c) => {
                    const meta = COMPANY_STATUS_META[c.status] || COMPANY_STATUS_META.active;
                    const planDef = resolveResellerCreditPlan(c.credit_plan);
                    const cost = c.credit_cost ?? planDef.credit_cost;
                    const canAfford = creditBalance >= cost;
                    return (
                      <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900 dark:text-slate-100">{c.trade_name}</div>
                          {c.name && c.name !== c.trade_name && (
                            <div className="text-xs font-medium text-slate-700 dark:text-slate-300">{c.name}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-700 dark:text-slate-300 font-medium">
                          {SEGMENT_LABELS[c.segment as BusinessSegment] || c.segment}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            {planDef.label}
                          </div>
                          <div className="text-xs font-mono font-bold text-teal-800 dark:text-teal-300">
                            {cost} crédito{cost > 1 ? 's' : ''} / 30d
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-700 dark:text-slate-300 font-medium">
                          {SUB_STATUS_LABELS[c.subscription_status] || c.subscription_status}
                          {c.subscription_expires_at && (
                            <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                              Até {formatDate(c.subscription_expires_at)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold border ${meta.className}`}
                          >
                            {meta.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setRenewError('');
                              setRenewTarget(c);
                            }}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                              canAfford
                                ? 'bg-teal-700 hover:bg-teal-800 text-white'
                                : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-300 dark:hover:bg-slate-700'
                            }`}
                          >
                            <CalendarPlus className="w-3.5 h-3.5" />
                            <span>+30 dias ({cost} cr)</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Credit Transactions Statement */}
        <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Extrato de Movimentação de Créditos
            </h2>
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mt-0.5">
              Histórico completo de recargas, consumos de renovação e ajustes manuais.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-100 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80">
                  <th className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                    Data
                  </th>
                  <th className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                    Tipo
                  </th>
                  <th className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                    Loja / Pacote
                  </th>
                  <th className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300 text-right">
                    Créditos
                  </th>
                  <th className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300 text-right">
                    Valor Pago
                  </th>
                  <th className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                    Descrição
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-sm">
                {loading && !data ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-700 dark:text-slate-300 font-medium">
                      Carregando extrato de créditos...
                    </td>
                  </tr>
                ) : creditTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-700 dark:text-slate-300 font-medium">
                      Nenhuma movimentação de créditos registrada até o momento.
                    </td>
                  </tr>
                ) : (
                  creditTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {formatDateTime(tx.created_at)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold border ${TX_TYPE_BADGE[tx.type]}`}
                        >
                          {RESELLER_CREDIT_TX_TYPE_LABELS[tx.type]}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">
                        {tx.company_name || tx.package_name || '—'}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono font-extrabold whitespace-nowrap ${
                          tx.amount >= 0
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {tx.amount > 0 ? `+${tx.amount}` : tx.amount}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {tx.amount_paid !== null ? formatBRL(tx.amount_paid) : '—'}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-slate-700 dark:text-slate-300">
                        {tx.description || '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Commissions Table (V1 kept intact) */}
        <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Extrato de Comissões e Repasses
            </h2>
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mt-0.5">
              Acompanhe competências pendentes e pagamentos já efetuados via PIX.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-100 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80">
                  <th className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                    Competência
                  </th>
                  <th className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                    Loja
                  </th>
                  <th className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300 text-right">
                    Valor Base
                  </th>
                  <th className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300 text-right">
                    %
                  </th>
                  <th className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300 text-right">
                    Comissão
                  </th>
                  <th className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                    Status
                  </th>
                  <th className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                    Pagamento / Obs.
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-sm">
                {loading && !data ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-700 dark:text-slate-300 font-medium">
                      Carregando comissões...
                    </td>
                  </tr>
                ) : !data || data.commissions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-700 dark:text-slate-300 font-medium">
                      Nenhuma comissão lançada até o momento.
                    </td>
                  </tr>
                ) : (
                  data.commissions.map((rc) => (
                    <tr key={rc.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 font-mono font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {rc.competencia}
                      </td>
                      <td className="px-4 py-3 font-bold text-slate-900 dark:text-slate-100">
                        {rc.company_name || '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {formatBRL(rc.valor_base)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {rc.percentual.toFixed(1)}%
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-extrabold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatBRL(rc.valor_comissao)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold border ${
                            rc.status === 'pago'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                              : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
                          }`}
                        >
                          {RESELLER_COMMISSION_STATUS_LABELS[rc.status]}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300 text-xs font-medium">
                        {rc.paid_at ? (
                          <div>Pago em {formatDate(rc.paid_at)}</div>
                        ) : (
                          <div>Aguardando repasse</div>
                        )}
                        {rc.obs && <div className="mt-0.5 text-slate-700 dark:text-slate-300">{rc.obs}</div>}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      {/* Renew +30 days confirmation modal */}
      <ModalDialog
        open={Boolean(renewTarget)}
        onClose={() => {
          if (!renewing) setRenewTarget(null);
        }}
        title="Ativar / Renovar Loja (+30 dias)"
        subtitle={renewTarget ? renewTarget.trade_name : ''}
        size="sm"
      >
        {renewTarget && renewPlan && (
          <div className="space-y-4">
            {renewError && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs font-medium text-red-800 dark:text-red-200"
              >
                {renewError}
              </div>
            )}

            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Plano aplicado</span>
                <span className="font-extrabold text-slate-900 dark:text-slate-100">{renewPlan.label}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Custo da renovação</span>
                <span className="font-mono font-extrabold text-teal-800 dark:text-teal-300">
                  {renewPlan.credit_cost} crédito{renewPlan.credit_cost > 1 ? 's' : ''}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Seu saldo atual</span>
                <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                  {creditBalance} crédito{creditBalance === 1 ? '' : 's'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Saldo após operação</span>
                <span
                  className={`font-mono font-extrabold ${
                    renewCanAfford
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-red-700 dark:text-red-300'
                  }`}
                >
                  {creditBalance - renewPlan.credit_cost} crédito
                  {Math.abs(creditBalance - renewPlan.credit_cost) === 1 ? '' : 's'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Nova validade estimada</span>
                <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                  {formatDate(estimateNextExpiry(renewTarget.subscription_expires_at))}
                </span>
              </div>
            </div>

            {!renewCanAfford && (
              <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-xs font-medium text-amber-900 dark:text-amber-200">
                Saldo insuficiente para esta renovação. Solicite uma recarga de créditos ao administrador Master.
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700/80">
              <button
                type="button"
                disabled={renewing}
                onClick={() => setRenewTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={renewing || !renewCanAfford}
                onClick={() => void handleConfirmRenew()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                <CalendarPlus className="w-3.5 h-3.5" />
                <span>{renewing ? 'Renovando...' : 'Confirmar +30 dias'}</span>
              </button>
            </div>
          </div>
        )}
      </ModalDialog>
    </div>
  );
};
