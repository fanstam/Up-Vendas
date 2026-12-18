import { AlertTriangle, ArrowRight, ShoppingCart, Sparkles, TrendingUp, Users, Wallet } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { ApiError, apiFetch, formatBRL, formatDateTime, formatShortDate } from '../../lib/api';
import { formatCompactLimit, getLimitStatus, UNLIMITED_PLAN_LIMIT } from '../../lib/planLimits';
import type { Company, PlanLimitResource, PlanUsageSummary } from '../../types/pos';
import { CompanyLogo } from '../CompanyLogo';

interface OverviewViewProps {
  company: Company;
  onNavigate: (tab: string) => void;
  planUsage?: PlanUsageSummary | null;
  onOpenUpgrade?: (reason: PlanLimitResource, mode: 'near' | 'reached') => void;
}

interface CompanyDashboardData {
  kpis: {
    todayRevenue: number;
    todaySalesCount: number;
    totalRevenue: number;
    totalSalesCount: number;
    avgTicket: number;
    lowStockCount: number;
    productsCount: number;
    customersCount: number;
    totalReceivable?: number;
    debtorsCount?: number;
  };
  activeRegister: {
    id: string;
    user_name: string;
    expected_amount: number;
    opened_at: string;
  } | null;
  lowStockProducts: Array<{
    id: string;
    name: string;
    sku: string;
    stock_qty: number;
    min_stock: number;
    unit: string;
  }>;
  revenueByDay: Array<{ date: string; sales_count: number; revenue: number }>;
  paymentBreakdown: Array<{ payment_method: string; count: number; total: number }>;
  topProducts: Array<{ product_name: string; unit?: string; qty_sold: number; revenue: number }>;
  recentSales: Array<{
    id: string;
    sale_number: number;
    user_name: string;
    customer_name: string | null;
    total: number;
    payment_method: string;
    status: string;
    created_at: string;
  }>;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  company,
  onNavigate,
  planUsage,
  onOpenUpgrade,
}) => {
  const [data, setData] = useState<CompanyDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    apiFetch<CompanyDashboardData>('/api/company/dashboard')
      .then(setData)
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Erro ao carregar painel.'))
      .finally(() => setLoading(false));
  }, [company.id]);

  if (loading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="h-28 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
          />
        ))}
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-4 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-sm text-red-700 dark:text-red-300">
        {error || 'Sem dados disponíveis.'}
      </div>
    );
  }

  const maxDayRev = Math.max(1, ...data.revenueByDay.map((d) => d.revenue));
  const maxTopQty = Math.max(1, ...data.topProducts.map((t) => Number(t.qty_sold || 0)));
  const totalReceivable = Number(data.kpis.totalReceivable || 0);
  const debtorsCount = Number(data.kpis.debtorsCount || 0);

  const usersLimit = getLimitStatus(
    planUsage?.users_used ?? 0,
    planUsage?.max_users ?? company.max_users
  );
  const productsLimit = getLimitStatus(
    Math.max(data.kpis.productsCount, planUsage?.products_used ?? 0),
    planUsage?.max_products ?? company.max_products
  );
  const salesLimit = getLimitStatus(
    planUsage?.monthly_sales_used ?? 0,
    planUsage?.max_monthly_sales ?? company.max_monthly_sales ?? UNLIMITED_PLAN_LIMIT
  );

  const quotaAlerts = [
    { key: 'users' as const, label: 'Usuários', status: usersLimit },
    { key: 'products' as const, label: 'Produtos e Serviços', status: productsLimit },
    { key: 'monthly_sales' as const, label: 'Vendas no Mês', status: salesLimit },
  ].filter((item) => !item.status.isUnlimited && (item.status.isReached || item.status.isNear));

  const anyQuotaReached = quotaAlerts.some((item) => item.status.isReached);
  const highestPriorityAlert = quotaAlerts.find((item) => item.status.isReached) || quotaAlerts[0] || null;

  return (
    <div className="space-y-6">
      {/* Quick Action Banner */}
      <div className="p-5 sm:p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
        <div className="flex items-center gap-3.5 min-w-0">
          <CompanyLogo
            logoUrl={company.logo_url}
            logoInitials={company.logo_initials}
            tradeName={company.trade_name}
            themeColor={company.theme_color}
            size="lg"
          />
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#0F172A] dark:text-slate-100 truncate">
              {company.trade_name}
            </h1>
            <p className="text-sm font-medium text-[#334155] dark:text-slate-300 mt-1">
              {data.activeRegister
                ? `Caixa aberto por ${data.activeRegister.user_name} · Saldo esperado em dinheiro: ${formatBRL(data.activeRegister.expected_amount)}`
                : 'Nenhum caixa aberto no momento. Abra o caixa para registrar vendas em dinheiro.'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('cash_register')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Wallet className="w-4 h-4" />
            <span>{data.activeRegister ? 'Gerenciar Caixa' : 'Abrir Caixa'}</span>
          </button>
          {company.features.pos && (
            <button
              type="button"
              onClick={() => onNavigate('pos')}
              style={{ backgroundColor: company.theme_color }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-white text-sm font-bold hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap shadow-xs"
            >
              <ShoppingCart className="w-4 h-4" />
              <span>Abrir Frente de Caixa</span>
            </button>
          )}
        </div>
      </div>

      {/* Plan Capacity Warning Card */}
      {highestPriorityAlert && (
        <div
          className={`p-5 rounded-xl border shadow-xs space-y-4 ${
            anyQuotaReached
              ? 'border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30'
              : 'border-amber-300 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle
                className={`w-5 h-5 shrink-0 mt-0.5 ${
                  anyQuotaReached ? 'text-red-700 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'
                }`}
              />
              <div>
                <h2 className="font-display text-sm sm:text-base font-extrabold text-[#0F172A] dark:text-slate-100">
                  Capacidade do Plano {planUsage?.plan_name || company.plan_name}
                </h2>
                <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-300 mt-0.5">
                  {anyQuotaReached
                    ? 'Um ou mais recursos da sua loja atingiram o teto do plano atual. Faça upgrade para continuar crescendo sem bloqueios.'
                    : 'Sua loja está se aproximando dos limites do plano atual. Garanta mais capacidade com antecedência.'}
                </p>
              </div>
            </div>
            {onOpenUpgrade && (
              <button
                type="button"
                onClick={() => onOpenUpgrade(highestPriorityAlert.key, anyQuotaReached ? 'reached' : 'near')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold whitespace-nowrap self-start sm:self-center cursor-pointer shadow-xs"
              >
                <Sparkles className="w-4 h-4" />
                <span>Fazer Upgrade do Plano</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {quotaAlerts.map((item) => (
              <div
                key={item.key}
                className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#0F172A] dark:text-slate-100">{item.label}</span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      item.status.isReached
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {item.status.used.toLocaleString('pt-BR')} / {formatCompactLimit(item.status.max)}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    style={{ width: `${Math.max(6, item.status.percent)}%` }}
                    className={`h-full rounded-full ${
                      item.status.isReached ? 'bg-red-600' : 'bg-amber-600'
                    }`}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recent Sales */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="font-display text-base sm:text-lg font-extrabold text-[#0F172A] dark:text-slate-100">
            Últimas Vendas
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="text-xs sm:text-sm font-bold hover:underline cursor-pointer"
            style={{ color: company.theme_color }}
          >
            Ver histórico completo
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 text-xs font-bold uppercase tracking-wider text-[#334155] dark:text-slate-300">
                <th className="py-3 px-6">Pedido</th>
                <th className="py-3 px-4">Data</th>
                <th className="py-3 px-4">Cliente</th>
                <th className="py-3 px-4">Operador</th>
                <th className="py-3 px-4">Pagamento</th>
                <th className="py-3 px-6 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
              {data.recentSales.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm font-medium text-[#334155] dark:text-slate-400">
                    Nenhuma venda registrada ainda.
                  </td>
                </tr>
              ) : (
                data.recentSales.map((s) => (
                  <tr key={s.id} className="hover:bg-[#F8FAFC] dark:hover:bg-slate-800/40">
                    <td className="py-3 px-6 font-mono text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-100">
                      #{s.sale_number}
                    </td>
                    <td className="py-3 px-4 text-xs sm:text-sm font-mono font-medium text-[#334155] dark:text-slate-300">
                      {formatDateTime(s.created_at)}
                    </td>
                    <td className="py-3 px-4 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-100">
                      {s.customer_name || 'Consumidor Final'}
                    </td>
                    <td className="py-3 px-4 text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-300">
                      {s.user_name}
                    </td>
                    <td className="py-3 px-4 text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-300">
                      {s.payment_method}
                    </td>
                    <td className="py-3 px-6 text-right font-mono tabular-nums font-extrabold text-[#0F172A] dark:text-slate-100">
                      {formatBRL(s.total)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
          <div className="text-xs sm:text-sm font-semibold text-[#334155] dark:text-slate-300">Vendas Hoje</div>
          <div className="mt-2 font-display text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-slate-100 tabular-nums">
            {formatBRL(data.kpis.todayRevenue)}
          </div>
          <div className="mt-1.5 text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400 tabular-nums">
            {data.kpis.todaySalesCount} vendas realizadas hoje
          </div>
        </div>

        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
          <div className="text-xs sm:text-sm font-semibold text-[#334155] dark:text-slate-300">
            Faturamento Acumulado
          </div>
          <div className="mt-2 font-display text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-slate-100 tabular-nums">
            {formatBRL(data.kpis.totalRevenue)}
          </div>
          <div className="mt-1.5 text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400 tabular-nums">
            {data.kpis.totalSalesCount} pedidos concluídos
          </div>
        </div>

        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
          <div className="text-xs sm:text-sm font-semibold text-[#334155] dark:text-slate-300">Crediário a Receber</div>
          <div
            className={`mt-2 font-display text-2xl sm:text-3xl font-extrabold tabular-nums ${
              totalReceivable > 0
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-[#0F172A] dark:text-slate-100'
            }`}
          >
            {formatBRL(totalReceivable)}
          </div>
          <div className="mt-1.5 flex items-center justify-between text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400 tabular-nums">
            <span>{debtorsCount} cliente(s) em aberto</span>
            {company.features.customers && (
              <button
                type="button"
                onClick={() => onNavigate('customers')}
                className="font-bold hover:underline inline-flex items-center gap-1 cursor-pointer"
                style={{ color: company.theme_color }}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Cobrar</span>
              </button>
            )}
          </div>
        </div>

        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
          <div className="text-xs sm:text-sm font-semibold text-[#334155] dark:text-slate-300">Alertas de Estoque</div>
          <div
            className={`mt-2 font-display text-2xl sm:text-3xl font-extrabold tabular-nums ${
              data.kpis.lowStockCount > 0
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {data.kpis.lowStockCount}
          </div>
          <div className="mt-1.5 text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400 tabular-nums">
            Ticket médio: {formatBRL(data.kpis.avgTicket)}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Revenue Bar Chart + Top Selling Products Ranking */}
        <div className="lg:col-span-7 space-y-6">
          <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
            <h2 className="font-display text-base sm:text-lg font-extrabold text-[#0F172A] dark:text-slate-100">
              Evolução de Vendas (Últimos Dias)
            </h2>
            <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400 mb-6">
              Receita diária das vendas concluídas
            </p>
            {data.revenueByDay.length === 0 ? (
              <div className="h-44 flex items-center justify-center text-sm font-medium text-[#334155] dark:text-slate-400">
                Realize vendas no PDV para visualizar o gráfico de desempenho.
              </div>
            ) : (
              <div className="h-48 flex items-end gap-2">
                {data.revenueByDay.map((d) => {
                  const h = Math.max(8, Math.round((d.revenue / maxDayRev) * 100));
                  return (
                    <div key={d.date} className="flex-1 flex flex-col items-center gap-2 min-w-0 group">
                      <div className="text-xs font-mono font-bold tabular-nums text-[#0F172A] dark:text-slate-200 opacity-0 group-hover:opacity-100 transition-opacity truncate">
                        {formatBRL(d.revenue)}
                      </div>
                      <div className="w-full h-32 flex items-end justify-center">
                        <div
                          style={{ height: `${h}%`, backgroundColor: company.theme_color }}
                          className="w-full max-w-[30px] rounded-t-md"
                          title={`${formatShortDate(d.date)}: ${formatBRL(d.revenue)} (${d.sales_count} vendas)`}
                        />
                      </div>
                      <div className="text-xs font-mono font-semibold text-[#334155] dark:text-slate-400">
                        {formatShortDate(d.date)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Ranking dos Produtos Mais Vendidos */}
          <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-base sm:text-lg font-extrabold text-[#0F172A] dark:text-slate-100 flex items-center gap-2">
                <TrendingUp className="w-4 h-4" style={{ color: company.theme_color }} />
                <span>Ranking dos Produtos Mais Vendidos</span>
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="text-xs sm:text-sm font-bold hover:underline inline-flex items-center gap-1 cursor-pointer"
                style={{ color: company.theme_color }}
              >
                <span>Ver relatórios</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {data.topProducts.length === 0 ? (
              <div className="py-6 text-sm font-medium text-[#334155] dark:text-slate-400 text-center">
                Registre vendas para montar o ranking dos campeões de venda.
              </div>
            ) : (
              <div className="space-y-3.5">
                {data.topProducts.map((tp, idx) => {
                  const pct = Math.max(6, Math.round((Number(tp.qty_sold || 0) / maxTopQty) * 100));
                  return (
                    <div key={tp.product_name} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-3 text-xs sm:text-sm">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-md font-mono font-bold text-xs flex items-center justify-center shrink-0 ${
                              idx === 0
                                ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                                : 'bg-slate-200 text-[#0F172A] dark:bg-slate-800 dark:text-slate-200'
                            }`}
                          >
                            #{idx + 1}
                          </span>
                          <span className="font-bold text-[#0F172A] dark:text-slate-100 truncate">
                            {tp.product_name}
                          </span>
                        </div>
                        <div className="shrink-0 font-mono tabular-nums text-right text-[#0F172A] dark:text-slate-100">
                          <span className="font-bold">{tp.qty_sold}</span>{' '}
                          <span className="text-[#334155] dark:text-slate-400">{tp.unit || 'UN'}</span> ·{' '}
                          <span className="font-bold">{formatBRL(tp.revenue)}</span>
                        </div>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          style={{ width: `${pct}%`, backgroundColor: company.theme_color }}
                          className="h-full rounded-full"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Payment Breakdown & Visual Low Stock Alerts */}
        <div className="lg:col-span-5 space-y-6">
          <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
            <h2 className="font-display text-base sm:text-lg font-extrabold text-[#0F172A] dark:text-slate-100 mb-4">
              Formas de Pagamento
            </h2>
            {data.paymentBreakdown.length === 0 ? (
              <div className="text-sm font-medium text-[#334155] dark:text-slate-400">Sem pagamentos registrados.</div>
            ) : (
              <div className="space-y-3.5">
                {data.paymentBreakdown.map((pm) => {
                  const pct =
                    data.kpis.totalRevenue > 0 ? Math.round((pm.total / data.kpis.totalRevenue) * 100) : 0;
                  return (
                    <div key={pm.payment_method} className="space-y-1.5">
                      <div className="flex justify-between text-xs sm:text-sm">
                        <span className="font-bold text-[#0F172A] dark:text-slate-100">
                          {pm.payment_method} ({pm.count})
                        </span>
                        <span className="font-mono tabular-nums font-bold text-[#0F172A] dark:text-slate-100">
                          {formatBRL(pm.total)} · {pct}%
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          style={{ width: `${Math.max(4, pct)}%`, backgroundColor: company.theme_color }}
                          className="h-full rounded-full"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div
            className={`p-6 rounded-xl border bg-white dark:bg-slate-900 shadow-xs ${
              data.lowStockProducts.length > 0
                ? 'border-amber-300 dark:border-amber-900/60'
                : 'border-slate-200 dark:border-slate-800'
            }`}
          >
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-base sm:text-lg font-extrabold text-[#0F172A] dark:text-slate-100 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                <span>Alertas de Estoque Mínimo</span>
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="text-xs sm:text-sm font-bold hover:underline inline-flex items-center gap-1 cursor-pointer"
                style={{ color: company.theme_color }}
              >
                <span>Repor</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {data.lowStockProducts.length === 0 ? (
              <div className="text-sm font-medium text-[#334155] dark:text-slate-400">
                Todos os produtos estão acima do estoque mínimo.
              </div>
            ) : (
              <div className="space-y-2.5 text-xs sm:text-sm">
                {data.lowStockProducts.slice(0, 6).map((p) => {
                  const isOut = p.stock_qty <= 0;
                  const fillPct =
                    p.min_stock > 0 ? Math.min(100, Math.max(4, Math.round((p.stock_qty / p.min_stock) * 100))) : 0;

                  return (
                    <div
                      key={p.id}
                      className={`p-3 rounded-lg border ${
                        isOut
                          ? 'border-red-300 dark:border-red-900/50 bg-red-50 dark:bg-red-950/20'
                          : 'border-amber-300 dark:border-amber-900/40 bg-amber-50 dark:bg-amber-950/20'
                      } space-y-1.5`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-bold text-[#0F172A] dark:text-slate-100">{p.name}</span>
                        <span
                          className={`px-2 py-0.5 rounded text-xs font-bold uppercase shrink-0 ${
                            isOut ? 'bg-red-600 text-white' : 'bg-amber-700 text-white'
                          }`}
                        >
                          {isOut ? 'Esgotado' : 'Mínimo'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-xs font-mono font-semibold tabular-nums text-[#334155] dark:text-slate-300">
                        <span>Atual: {p.stock_qty} {p.unit}</span>
                        <span>Mínimo: {p.min_stock} {p.unit}</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-white dark:bg-slate-800 overflow-hidden">
                        <div
                          style={{ width: `${isOut ? 4 : fillPct}%` }}
                          className={`h-full rounded-full ${isOut ? 'bg-red-600' : 'bg-amber-600'}`}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
