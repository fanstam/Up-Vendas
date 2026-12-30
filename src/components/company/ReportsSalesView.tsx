import { Ban, Download, MessageCircle, Printer } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError, apiFetch, downloadCsv, formatBRL, formatDateTime } from '../../lib/api';
import { buildWhatsAppUrl, formatSaleWhatsAppText } from '../../lib/whatsappReceipt';
import type { Company, Customer, Sale } from '../../types/pos';
import { CompanyReceiptLogo } from '../CompanyLogo';
import { ModalDialog } from '../ui/ModalDialog';
import { EmptyState } from './EmptyState';
import { CardsSkeleton } from './TableSkeleton';

interface ReportsSalesViewProps {
  company: Company;
  onNavigate?: (tab: string) => void;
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
  dailySeries?: Array<{ date: string; count: number; revenue: number }>;
  topProducts?: Array<{ product_name: string; unit: string; quantity_sold: number; revenue: number }>;
}

export const ReportsSalesView: React.FC<ReportsSalesViewProps> = ({ company, onNavigate }) => {
  const [days, setDays] = useState(30);
  const [report, setReport] = useState<ReportData | null>(null);
  const [sales, setSales] = useState<Sale[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);
  const [thermalWidth, setThermalWidth] = useState<'58' | '80'>(() => {
    if (company.niche_settings?.printer_paper_width === '58' || company.niche_settings?.printer_paper_width === '80') {
      return company.niche_settings.printer_paper_width;
    }
    if (typeof window === 'undefined') return '80';
    return window.localStorage.getItem('upvendas_thermal_width') === '58' ? '58' : '80';
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [rep, sal, custs] = await Promise.all([
        apiFetch<ReportData>(`/api/company/reports?days=${days}`),
        apiFetch<Sale[]>('/api/company/sales'),
        apiFetch<Customer[]>('/api/company/customers'),
      ]);
      setReport(rep);
      setSales(sal);
      setCustomers(custs);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar relatórios.');
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function handleThermalWidthChange(width: '58' | '80') {
    setThermalWidth(width);
    try {
      window.localStorage.setItem('upvendas_thermal_width', width);
    } catch {
      // Ignore storage errors
    }
  }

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

  const selectedSaleWhatsAppUrl = useMemo(() => {
    if (!selectedSale) return '#';
    const phone = selectedSale.customer_id
      ? customers.find((c) => c.id === selectedSale.customer_id)?.phone || ''
      : '';
    return buildWhatsAppUrl(phone, formatSaleWhatsAppText(company, selectedSale));
  }, [selectedSale, customers, company]);

  return (
    <>
      <div className={selectedSale ? 'space-y-6 no-print' : 'space-y-6'}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#0F172A] dark:text-slate-100">
              Relatórios e Histórico de Vendas
            </h1>
            <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400">
              Desempenho por período, formas de pagamento, categorias e equipe.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-1 p-1 bg-slate-200/80 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
              {[7, 30, 90].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDays(d)}
                  className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer ${
                    days === d
                      ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white shadow-xs'
                      : 'text-[#334155] dark:text-slate-400 hover:text-[#0F172A]'
                  }`}
                >
                  {d} dias
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar CSV</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-lg border border-red-300 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs sm:text-sm font-medium text-red-800 dark:text-red-300">
            {error}
          </div>
        )}

        {loading && !report ? (
          <CardsSkeleton count={4} columnsClass="grid-cols-1 sm:grid-cols-2 lg:grid-cols-4" />
        ) : report ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-xs">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-300">Faturamento ({days}d)</div>
                <div className="mt-2 font-display text-2xl font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                  {formatBRL(report.summary.total_revenue)}
                </div>
              </div>
              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-xs">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-300">Vendas Concluídas</div>
                <div className="mt-2 font-display text-2xl font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                  {report.summary.total_sales}
                </div>
              </div>
              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-xs">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-300">Ticket Médio</div>
                <div className="mt-2 font-display text-2xl font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                  {formatBRL(report.summary.avg_ticket)}
                </div>
              </div>
              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-xs">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-300">Descontos Concedidos</div>
                <div className="mt-2 font-display text-2xl font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                  {formatBRL(report.summary.total_discounts)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-xs">
                <h3 className="font-display text-sm font-extrabold text-slate-900 dark:text-slate-100 mb-3">
                  Por Forma de Pagamento
                </h3>
                {report.byPayment.length === 0 ? (
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 py-4 text-center">
                    Nenhuma venda no período ainda.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs sm:text-sm">
                    {report.byPayment.map((p) => (
                      <div key={p.payment_method} className="py-2.5 flex justify-between">
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {p.payment_method} ({p.count})
                        </span>
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                          {formatBRL(p.total)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-xs">
                <h3 className="font-display text-sm font-extrabold text-slate-900 dark:text-slate-100 mb-3">
                  Desempenho por Operador
                </h3>
                {report.byEmployee.length === 0 ? (
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 py-4 text-center">
                    Nenhuma venda por operador neste período.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs sm:text-sm">
                    {report.byEmployee.map((e) => (
                      <div key={e.user_name} className="py-2.5 flex justify-between">
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {e.user_name} ({e.sales_count} vendas)
                        </span>
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                          {formatBRL(e.revenue)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-xs">
                <h3 className="font-display text-sm font-extrabold text-slate-900 dark:text-slate-100 mb-3">
                  Receita por Categoria
                </h3>
                {report.byCategory.length === 0 ? (
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 py-4 text-center">
                    Nenhuma categoria vendida no período ainda.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs sm:text-sm">
                    {report.byCategory.map((c) => (
                      <div key={c.category_name} className="py-2.5 flex justify-between">
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {c.category_name} ({c.items_sold} un)
                        </span>
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                          {formatBRL(c.revenue)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-xs">
                <h3 className="font-display text-sm font-extrabold text-slate-900 dark:text-slate-100 mb-3">
                  Top Produtos ({days}d)
                </h3>
                {!report.topProducts || report.topProducts.length === 0 ? (
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 py-4 text-center">
                    Nenhum produto vendido no período ainda.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs sm:text-sm">
                    {report.topProducts.map((item, idx) => (
                      <div key={`${item.product_name}-${idx}`} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-xs font-bold text-slate-400 shrink-0">#{idx + 1}</span>
                          <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                            {item.product_name}
                          </span>
                        </div>
                        <div className="shrink-0 text-right font-mono tabular-nums">
                          <span className="text-slate-500 dark:text-slate-400 mr-2">
                            {item.quantity_sold} {item.unit || 'UN'}
                          </span>
                          <span className="font-bold text-slate-900 dark:text-slate-100">
                            {formatBRL(item.revenue)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-xs">
                <h3 className="font-display text-sm font-extrabold text-slate-900 dark:text-slate-100 mb-3">
                  Vendas por Dia ({days}d)
                </h3>
                {!report.dailySeries || report.dailySeries.length === 0 ? (
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 py-4 text-center">
                    Nenhuma venda no período ainda.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-700/80 max-h-64 overflow-y-auto text-xs sm:text-sm">
                    {[...report.dailySeries].reverse().map((day) => {
                      const [y, m, d] = String(day.date || '').split('-');
                      const label = d && m && y ? `${d}/${m}/${y}` : day.date;
                      return (
                        <div key={day.date} className="py-2.5 flex items-center justify-between gap-3">
                          <span className="font-mono font-medium text-slate-700 dark:text-slate-300">
                            {label} · {day.count} {day.count === 1 ? 'venda' : 'vendas'}
                          </span>
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                            {formatBRL(day.revenue)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </>
        ) : null}

        {/* Sales Ledger */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 font-display text-base font-extrabold text-[#0F172A] dark:text-slate-100">
            Histórico de Transações
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800/60 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  <th className="py-3 px-5">Pedido</th>
                  <th className="py-3 px-4">Data</th>
                  <th className="py-3 px-4">Cliente / Operador</th>
                  <th className="py-3 px-4">Pagamento</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-5 text-right">Cupom</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs sm:text-sm">
                {loading ? (
                  Array.from({ length: 5 }).map((_, idx) => (
                    <tr key={idx} className="animate-pulse">
                      <td className="py-3 px-5"><div className="h-4 w-14 rounded bg-slate-200 dark:bg-slate-700" /></td>
                      <td className="py-3 px-4"><div className="h-4 w-28 rounded bg-slate-200/70 dark:bg-slate-800" /></td>
                      <td className="py-3 px-4">
                        <div className="h-4 w-32 rounded bg-slate-200 dark:bg-slate-700 mb-1.5" />
                        <div className="h-3 w-20 rounded bg-slate-200/70 dark:bg-slate-800" />
                      </td>
                      <td className="py-3 px-4"><div className="h-4 w-20 rounded bg-slate-200 dark:bg-slate-700" /></td>
                      <td className="py-3 px-4"><div className="h-4 w-16 rounded bg-slate-200 dark:bg-slate-700" /></td>
                      <td className="py-3 px-4 text-right"><div className="h-4 w-20 ml-auto rounded bg-slate-200 dark:bg-slate-700" /></td>
                      <td className="py-3 px-5 text-right"><div className="h-4 w-16 ml-auto rounded bg-slate-200 dark:bg-slate-700" /></td>
                    </tr>
                  ))
                ) : sales.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-0">
                      <EmptyState
                        icon={Printer}
                        title="Nenhuma venda neste período"
                        description="Finalize vendas pelo PDV ou amplie o período de filtro acima para consultar o histórico."
                        actionLabel={onNavigate && company.features.pos ? 'Ir para o PDV' : undefined}
                        onAction={onNavigate && company.features.pos ? () => onNavigate('pos') : undefined}
                        accentColor={company.theme_color}
                      />
                    </td>
                  </tr>
                ) : (
                  sales.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-5 font-mono font-bold text-slate-900 dark:text-slate-100">
                        #{s.sale_number}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs font-medium text-slate-700 dark:text-slate-300">
                        {formatDateTime(s.created_at)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 dark:text-slate-100">
                          {s.customer_name || 'Consumidor Final'}
                        </div>
                        <div className="text-xs font-medium text-slate-700 dark:text-slate-300">Por {s.user_name}</div>
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-700 dark:text-slate-300">{s.payment_method}</td>
                      <td className="py-3 px-4 font-bold">
                        <span className={s.status === 'completed' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}>
                          {s.status === 'completed' ? 'Concluída' : 'Cancelada'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-extrabold text-slate-900 dark:text-slate-100">
                        {formatBRL(s.total)}
                      </td>
                      <td className="py-3 px-5 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedSale(s)}
                          className="font-bold hover:underline cursor-pointer"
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
      </div>

      {/* Sale Detail / Thermal Print & WhatsApp Modal */}
      <ModalDialog
        open={Boolean(selectedSale)}
        onClose={() => setSelectedSale(null)}
        size="md"
        printFullscreen
        title={selectedSale ? `Pedido #${selectedSale.sale_number}` : ''}
        subtitle="Comprovante não fiscal para impressão ou envio no WhatsApp."
        footer={
          selectedSale ? (
            <div className="w-full flex flex-wrap items-center justify-between gap-2">
              {selectedSale.status === 'completed' ? (
                <button
                  type="button"
                  onClick={() => handleCancelSale(selectedSale)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-300 dark:border-red-900/50 text-red-700 dark:text-red-400 text-xs font-bold hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>Cancelar</span>
                </button>
              ) : (
                <span className="text-xs text-red-700 dark:text-red-400 font-bold">Venda já cancelada</span>
              )}

              <div className="flex flex-wrap items-center gap-2 ml-auto">
                <a
                  href={selectedSaleWhatsAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold whitespace-nowrap"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </a>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white text-xs sm:text-sm font-bold cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Imprimir ({thermalWidth}mm)</span>
                </button>
              </div>
            </div>
          ) : null
        }
      >
        {selectedSale && (
          <div className="space-y-4">
            <div className="flex items-center justify-between text-xs no-print">
              <span className="font-bold text-[#334155] dark:text-slate-400">Bobina térmica:</span>
              <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[#F8FAFC] dark:bg-slate-800 border border-slate-300 dark:border-slate-700">
                {(['58', '80'] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => handleThermalWidthChange(w)}
                    className={`px-2.5 py-1 rounded-md text-xs font-mono font-bold cursor-pointer ${
                      thermalWidth === w
                        ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white shadow-xs'
                        : 'text-[#334155] dark:text-slate-400'
                    }`}
                  >
                    {w}mm
                  </button>
                ))}
              </div>
            </div>

            <div
              className={`p-4 rounded-lg bg-[#F8FAFC] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs text-[#0F172A] dark:text-slate-100 space-y-2 ${
                thermalWidth === '58' ? 'thermal-print-58' : 'thermal-print-80'
              }`}
            >
              <div className="text-center border-b border-dashed border-slate-300 dark:border-slate-700 pb-2">
                <CompanyReceiptLogo logoUrl={company.logo_url} tradeName={company.trade_name} />
                <div className="font-bold text-sm">{company.trade_name}</div>
                {company.document && <div>CNPJ/CPF: {company.document}</div>}
                {company.address && <div>{company.address}</div>}
                <div className="mt-1">
                  CUPOM #{selectedSale.sale_number} · {formatDateTime(selectedSale.created_at)}
                </div>
                <div>Cliente: {selectedSale.customer_name || 'Consumidor Final'}</div>
                <div>Operador: {selectedSale.user_name}</div>
              </div>

              <div className="space-y-1 border-b border-dashed border-slate-300 dark:border-slate-700 pb-2">
                {(selectedSale.items || []).map((it) => (
                  <div key={it.id} className="flex justify-between gap-2">
                    <span className="truncate">
                      {it.quantity} {it.unit} x {it.product_name}
                    </span>
                    <span className="shrink-0 tabular-nums">{formatBRL(it.total_price)}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-1">
                <div className="flex justify-between">
                  <span>Subtotal:</span>
                  <span>{formatBRL(selectedSale.subtotal)}</span>
                </div>
                {selectedSale.discount > 0 && (
                  <div className="flex justify-between">
                    <span>Desconto:</span>
                    <span>- {formatBRL(selectedSale.discount)}</span>
                  </div>
                )}
                {selectedSale.payment_details?.card_fee_amount ? (
                  <div className="flex justify-between">
                    <span>Taxa cartão ({selectedSale.payment_details.card_fee_percent ?? 0}%):</span>
                    <span>+ {formatBRL(selectedSale.payment_details.card_fee_amount)}</span>
                  </div>
                ) : null}
                <div className="flex justify-between font-bold text-sm pt-1">
                  <span>Total ({selectedSale.payment_method}):</span>
                  <span>{formatBRL(selectedSale.total)}</span>
                </div>
                {selectedSale.payment_details?.mixed_payments &&
                  selectedSale.payment_details.mixed_payments.length > 0 && (
                    <div className="pt-1 space-y-0.5 text-[11px] text-[#334155] dark:text-slate-400 print:text-black">
                      {selectedSale.payment_details.mixed_payments.map((mp, idx) => (
                        <div key={idx} className="flex justify-between">
                          <span>· {mp.method}:</span>
                          <span>{formatBRL(mp.amount)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                {selectedSale.payment_details?.change_amount ? (
                  <div className="flex justify-between">
                    <span>Troco:</span>
                    <span>{formatBRL(selectedSale.payment_details.change_amount)}</span>
                  </div>
                ) : null}
              </div>

              <div className="text-center pt-2 border-t border-dashed border-slate-300 dark:border-slate-700 text-[11px] text-[#334155] dark:text-slate-400 print:text-black">
                <div>{company.receipt_footer}</div>
                <div>{company.niche_settings.default_tax_note}</div>
                <div className="font-bold mt-1">COMPROVANTE SEM VALOR FISCAL</div>
              </div>
            </div>
          </div>
        )}
      </ModalDialog>
    </>
  );
};
