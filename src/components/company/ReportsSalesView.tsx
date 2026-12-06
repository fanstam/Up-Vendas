import { Ban, Download, Printer, X } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { ApiError, apiFetch, downloadCsv, formatBRL, formatDateTime } from '../../lib/api';
import type { Company, Sale } from '../../types/pos';

interface ReportsSalesViewProps {
  company: Company;
}

interface ReportData {
  days: number;
  summary: {
    total_sales: number;
    total_revenue: number;
    total_discounts: number;
    avg_ticket: number;
  };
  byPayment: Array<{ payment_method: string; count: number; total: number }>;
  byEmployee: Array<{ user_name: string; sales_count: number; revenue: number }>;
  byCategory: Array<{ category_name: string; items_sold: number; revenue: number }>;
}

export const ReportsSalesView: React.FC<ReportsSalesViewProps> = ({ company }) => {
  const [days, setDays] = useState(30);
  const [report, setReport] = useState<ReportData | null>(null);
  const [sales, setSales] = useState<Sale[]>([]);
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [rep, sal] = await Promise.all([
        apiFetch<ReportData>(`/api/company/reports?days=${days}`),
        apiFetch<Sale[]>('/api/company/sales'),
      ]);
      setReport(rep);
      setSales(sal);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar relatórios.');
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleCancelSale(sale: Sale) {
    try {
      await apiFetch(`/api/company/sales/${sale.id}/cancel`, { method: 'POST' });
      setSelectedSale(null);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao cancelar venda.');
    }
  }

  function handleExportCsv() {
    downloadCsv(
      `vendas_${company.logo_initials.toLowerCase()}.csv`,
      ['Pedido', 'Data', 'Cliente', 'Operador', 'Pagamento', 'Subtotal', 'Desconto', 'Total', 'Status'],
      sales.map((s) => [
        s.sale_number,
        formatDateTime(s.created_at),
        s.customer_name || 'Consumidor Final',
        s.user_name,
        s.payment_method,
        s.subtotal.toFixed(2),
        s.discount.toFixed(2),
        s.total.toFixed(2),
        s.status === 'completed' ? 'Concluída' : 'Cancelada',
      ])
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold">Relatórios e Histórico de Vendas</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Desempenho por período, formas de pagamento, categorias e equipe.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 bg-slate-200/60 dark:bg-slate-800 rounded-lg">
            {[7, 30, 90].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  days === d ? 'bg-white dark:bg-slate-900 shadow-xs' : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {d} dias
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exportar CSV</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {report && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="text-xs text-slate-500">Faturamento ({days}d)</div>
              <div className="mt-2 font-display text-2xl font-bold tabular-nums">
                {formatBRL(report.summary.total_revenue)}
              </div>
            </div>
            <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="text-xs text-slate-500">Vendas Concluídas</div>
              <div className="mt-2 font-display text-2xl font-bold tabular-nums">{report.summary.total_sales}</div>
            </div>
            <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="text-xs text-slate-500">Ticket Médio</div>
              <div className="mt-2 font-display text-2xl font-bold tabular-nums">
                {formatBRL(report.summary.avg_ticket)}
              </div>
            </div>
            <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="text-xs text-slate-500">Descontos Concedidos</div>
              <div className="mt-2 font-display text-2xl font-bold tabular-nums">
                {formatBRL(report.summary.total_discounts)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <h3 className="font-display text-sm font-bold mb-3">Por Forma de Pagamento</h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {report.byPayment.map((p) => (
                  <div key={p.payment_method} className="py-2.5 flex justify-between">
                    <span>
                      {p.payment_method} ({p.count})
                    </span>
                    <span className="font-mono font-semibold tabular-nums">{formatBRL(p.total)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <h3 className="font-display text-sm font-bold mb-3">Desempenho por Operador</h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {report.byEmployee.map((e) => (
                  <div key={e.user_name} className="py-2.5 flex justify-between">
                    <span>
                      {e.user_name} ({e.sales_count} vendas)
                    </span>
                    <span className="font-mono font-semibold tabular-nums">{formatBRL(e.revenue)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <h3 className="font-display text-sm font-bold mb-3">Receita por Categoria</h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {report.byCategory.map((c) => (
                  <div key={c.category_name} className="py-2.5 flex justify-between">
                    <span>
                      {c.category_name} ({c.items_sold} un)
                    </span>
                    <span className="font-mono font-semibold tabular-nums">{formatBRL(c.revenue)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Sales Ledger */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 font-display text-base font-bold">
          Histórico de Transações
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <th className="py-3 px-5 font-medium">Pedido</th>
                <th className="py-3 px-4 font-medium">Data</th>
                <th className="py-3 px-4 font-medium">Cliente / Operador</th>
                <th className="py-3 px-4 font-medium">Pagamento</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Total</th>
                <th className="py-3 px-5 font-medium text-right">Cupom</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    Carregando...
                  </td>
                </tr>
              ) : (
                sales.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-5 font-mono font-bold">#{s.sale_number}</td>
                    <td className="py-3 px-4 font-mono text-slate-500">{formatDateTime(s.created_at)}</td>
                    <td className="py-3 px-4">
                      <div className="font-semibold">{s.customer_name || 'Consumidor Final'}</div>
                      <div className="text-slate-500">Por {s.user_name}</div>
                    </td>
                    <td className="py-3 px-4">{s.payment_method}</td>
                    <td className="py-3 px-4 font-semibold">
                      <span className={s.status === 'completed' ? 'text-emerald-600' : 'text-red-600'}>
                        {s.status === 'completed' ? 'Concluída' : 'Cancelada'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold">{formatBRL(s.total)}</td>
                    <td className="py-3 px-5 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedSale(s)}
                        className="font-semibold hover:underline cursor-pointer"
                        style={{ color: company.theme_color }}
                      >
                        Detalhes
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Sale Detail / Cancel Modal */}
      {selectedSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-display text-lg font-bold">Pedido #{selectedSale.sale_number}</h3>
              <button type="button" onClick={() => setSelectedSale(null)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="text-xs space-y-2">
              <div className="flex justify-between">
                <span className="text-slate-500">Data:</span>
                <span className="font-mono">{formatDateTime(selectedSale.created_at)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Cliente:</span>
                <span>{selectedSale.customer_name || 'Consumidor Final'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Pagamento:</span>
                <span>{selectedSale.payment_method}</span>
              </div>
              {selectedSale.payment_details?.mixed_payments &&
                selectedSale.payment_details.mixed_payments.length > 0 && (
                  <div className="pt-1.5 mt-1 border-t border-slate-100 dark:border-slate-800 space-y-1">
                    {selectedSale.payment_details.mixed_payments.map((mp, idx) => (
                      <div key={idx} className="flex justify-between text-slate-500">
                        <span>· {mp.method}</span>
                        <span className="font-mono tabular-nums">{formatBRL(mp.amount)}</span>
                      </div>
                    ))}
                  </div>
                )}
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {(selectedSale.items || []).map((it) => (
                <div key={it.id} className="py-1.5 flex justify-between">
                  <span>
                    {it.quantity} {it.unit} x {it.product_name}
                  </span>
                  <span className="font-mono tabular-nums">{formatBRL(it.total_price)}</span>
                </div>
              ))}
              <div className="pt-2 flex justify-between font-bold text-sm">
                <span>Total</span>
                <span className="font-mono">{formatBRL(selectedSale.total)}</span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2">
              {selectedSale.status === 'completed' ? (
                <button
                  type="button"
                  onClick={() => handleCancelSale(selectedSale)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 text-red-600 text-xs font-semibold hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>Cancelar e Estornar Estoque</span>
                </button>
              ) : (
                <span className="text-xs text-red-600 font-semibold">Venda já cancelada</span>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Imprimir</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
