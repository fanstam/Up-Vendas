import { AlertTriangle, ArrowRight, ShoppingCart, Wallet } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { ApiError, apiFetch, formatBRL, formatDateTime, formatShortDate } from '../../lib/api';
import type { Company } from '../../types/pos';

interface OverviewViewProps {
  company: Company;
  onNavigate: (tab: string) => void;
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
  topProducts: Array<{ product_name: string; qty_sold: number; revenue: number }>;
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

export const OverviewView: React.FC<OverviewViewProps> = ({ company, onNavigate }) => {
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
          <div key={i} className="h-28 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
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

  return (
    <div className="space-y-6">
      {/* Quick Action Banner */}
      <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold">{company.trade_name}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {data.activeRegister
              ? `Caixa aberto por ${data.activeRegister.user_name} · Saldo esperado em dinheiro: ${formatBRL(data.activeRegister.expected_amount)}`
              : 'Nenhum caixa aberto no momento. Abra o caixa para registrar vendas em dinheiro.'}
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('cash_register')}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Wallet className="w-4 h-4" />
            <span>{data.activeRegister ? 'Gerenciar Caixa' : 'Abrir Caixa'}</span>
          </button>
          {company.features.pos && (
            <button
              type="button"
              onClick={() => onNavigate('pos')}
              style={{ backgroundColor: company.theme_color }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-white text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
            >
              <ShoppingCart className="w-4 h-4" />
              <span>Abrir Frente de Caixa</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Vendas Hoje</div>
          <div className="mt-2 font-display text-2xl font-bold tabular-nums">
            {formatBRL(data.kpis.todayRevenue)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {data.kpis.todaySalesCount} vendas realizadas hoje
          </div>
        </div>

        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Faturamento Acumulado</div>
          <div className="mt-2 font-display text-2xl font-bold tabular-nums">
            {formatBRL(data.kpis.totalRevenue)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {data.kpis.totalSalesCount} pedidos concluídos
          </div>
        </div>

        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Ticket Médio</div>
          <div className="mt-2 font-display text-2xl font-bold tabular-nums">
            {formatBRL(data.kpis.avgTicket)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {data.kpis.customersCount} clientes cadastrados
          </div>
        </div>

        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Alertas de Estoque</div>
          <div
            className={`mt-2 font-display text-2xl font-bold tabular-nums ${
              data.kpis.lowStockCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {data.kpis.lowStockCount}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {data.kpis.productsCount} itens no catálogo
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Revenue Bar Chart */}
        <div className="lg:col-span-7 p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <h2 className="font-display text-base font-bold">Evolução de Vendas (Últimos Dias)</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-6">
            Receita diária das vendas concluídas
          </p>
          {data.revenueByDay.length === 0 ? (
            <div className="h-44 flex items-center justify-center text-xs text-slate-500">
              Realize vendas no PDV para visualizar o gráfico de desempenho.
            </div>
          ) : (
            <div className="h-48 flex items-end gap-2">
              {data.revenueByDay.map((d) => {
                const h = Math.max(8, Math.round((d.revenue / maxDayRev) * 100));
                return (
                  <div key={d.date} className="flex-1 flex flex-col items-center gap-2 min-w-0 group">
                    <div className="text-[11px] font-mono tabular-nums text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity truncate">
                      {formatBRL(d.revenue)}
                    </div>
                    <div className="w-full h-32 flex items-end justify-center">
                      <div
                        style={{ height: `${h}%`, backgroundColor: company.theme_color }}
                        className="w-full max-w-[30px] rounded-t-md"
                        title={`${formatShortDate(d.date)}: ${formatBRL(d.revenue)} (${d.sales_count} vendas)`}
                      />
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {formatShortDate(d.date)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Payment Breakdown & Low Stock */}
        <div className="lg:col-span-5 space-y-6">
          <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <h2 className="font-display text-base font-bold mb-4">Formas de Pagamento</h2>
            {data.paymentBreakdown.length === 0 ? (
              <div className="text-xs text-slate-500">Sem pagamentos registrados.</div>
            ) : (
              <div className="space-y-3">
                {data.paymentBreakdown.map((pm) => {
                  const pct =
                    data.kpis.totalRevenue > 0 ? Math.round((pm.total / data.kpis.totalRevenue) * 100) : 0;
                  return (
                    <div key={pm.payment_method} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-medium">
                          {pm.payment_method} ({pm.count})
                        </span>
                        <span className="font-mono tabular-nums font-semibold">
                          {formatBRL(pm.total)} · {pct}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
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

          <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-base font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-500" />
                <span>Estoque Baixo</span>
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="text-xs font-semibold hover:underline inline-flex items-center gap-1 cursor-pointer"
                style={{ color: company.theme_color }}
              >
                <span>Gerenciar</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
            {data.lowStockProducts.length === 0 ? (
              <div className="text-xs text-slate-500">Todos os produtos estão acima do estoque mínimo.</div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {data.lowStockProducts.slice(0, 4).map((p) => (
                  <div key={p.id} className="py-2 flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{p.name}</span>
                    <span className="font-mono tabular-nums text-amber-600 dark:text-amber-400 shrink-0">
                      {p.stock_qty} / mín {p.min_stock} {p.unit}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Recent Sales */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="font-display text-base font-bold">Últimas Vendas</h2>
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="text-xs font-semibold hover:underline cursor-pointer"
            style={{ color: company.theme_color }}
          >
            Ver histórico completo
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <th className="py-3 px-6 font-medium">Pedido</th>
                <th className="py-3 px-4 font-medium">Data</th>
                <th className="py-3 px-4 font-medium">Cliente</th>
                <th className="py-3 px-4 font-medium">Operador</th>
                <th className="py-3 px-4 font-medium">Pagamento</th>
                <th className="py-3 px-6 font-medium text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {data.recentSales.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                    Nenhuma venda registrada ainda.
                  </td>
                </tr>
              ) : (
                data.recentSales.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-6 font-mono text-xs font-semibold">#{s.sale_number}</td>
                    <td className="py-3 px-4 text-xs font-mono text-slate-500">{formatDateTime(s.created_at)}</td>
                    <td className="py-3 px-4 text-xs">{s.customer_name || 'Consumidor Final'}</td>
                    <td className="py-3 px-4 text-xs">{s.user_name}</td>
                    <td className="py-3 px-4 text-xs">{s.payment_method}</td>
                    <td className="py-3 px-6 text-right font-mono tabular-nums font-semibold">
                      {formatBRL(s.total)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
