import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Handshake,
  LogOut,
  Moon,
  RefreshCw,
  Save,
  Store,
  Sun,
  Wallet,
} from 'lucide-react';
import { apiFetch, ApiError, formatBRL, formatDate } from '../../lib/api';
import {
  type AuthSession,
  type BusinessSegment,
  RESELLER_COMMISSION_STATUS_LABELS,
  RESELLER_STATUS_LABELS,
  type Reseller,
  type ResellerCommission,
  SEGMENT_LABELS,
} from '../../types/pos';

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
  };
  companies: ResellerCompanySummary[];
  commissions: ResellerCommission[];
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

export const ResellerDashboard: React.FC<ResellerDashboardProps> = ({
  session,
  darkMode,
  onToggleTheme,
  onLogout,
}) => {
  const [data, setData] = useState<ResellerDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [pixKey, setPixKey] = useState(session.reseller?.pix_key || '');
  const [pixHolder, setPixHolder] = useState(session.reseller?.pix_holder_name || '');
  const [phone, setPhone] = useState(session.reseller?.phone || '');
  const [savingPix, setSavingPix] = useState(false);
  const [pixSaved, setPixSaved] = useState(false);
  const [pixError, setPixError] = useState('');

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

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
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Erro ao salvar dados PIX.'
      );
    } finally {
      setSavingPix(false);
    }
  }

  const statusStyle =
    reseller?.status === 'ativo'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
      : reseller?.status === 'pendente'
        ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
        : 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800';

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

        {/* KPI Cards */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
              <Store className="w-4 h-4 text-teal-700 dark:text-teal-400" />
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
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Lojas da Sua Carteira
            </h2>
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mt-0.5">
              Apenas estabelecimentos vinculados ao seu código de revendedor.
            </p>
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
                    Plano
                  </th>
                  <th className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                    Assinatura
                  </th>
                  <th className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                    Status
                  </th>
                  <th className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                    Cadastro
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
                        <td className="px-4 py-3 text-slate-900 dark:text-slate-100 font-semibold">
                          {c.plan_name || '—'}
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
                        <td className="px-4 py-3 text-slate-700 dark:text-slate-300 font-medium whitespace-nowrap">
                          {formatDate(c.created_at)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Commissions Table */}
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
    </div>
  );
};
