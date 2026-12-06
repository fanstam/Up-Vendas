import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  FileDown,
  Lock,
  Printer,
  Unlock,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { ApiError, apiFetch, formatBRL, formatDateTime } from '../../lib/api';
import { type CashClosingReport, downloadCashClosingPdf } from '../../lib/cashClosingPdf';
import type { CashMovement, CashRegister, Company } from '../../types/pos';

interface CashRegisterViewProps {
  company: Company;
}

export const CashRegisterView: React.FC<CashRegisterViewProps> = ({ company }) => {
  const [register, setRegister] = useState<CashRegister | null>(null);
  const [movements, setMovements] = useState<CashMovement[]>([]);
  const [history, setHistory] = useState<CashRegister[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [openingAmount, setOpeningAmount] = useState('200');
  const [openingNotes, setOpeningNotes] = useState('');

  const [movModal, setMovModal] = useState<'supply' | 'bleed' | null>(null);
  const [movAmount, setMovAmount] = useState('');
  const [movDesc, setMovDesc] = useState('');

  const [closeModal, setCloseModal] = useState(false);
  const [closingAmount, setClosingAmount] = useState('');
  const [closingNotes, setClosingNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [closingReport, setClosingReport] = useState<CashClosingReport | null>(null);
  const [loadingReportId, setLoadingReportId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [curr, hist] = await Promise.all([
        apiFetch<{ register: CashRegister | null; movements: CashMovement[] }>('/api/company/cash-register/current'),
        apiFetch<CashRegister[]>('/api/company/cash-register/history'),
      ]);
      setRegister(curr.register);
      setMovements(curr.movements);
      setHistory(hist);
      if (curr.register) {
        setClosingAmount(String(curr.register.expected_amount.toFixed(2)));
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar dados do caixa.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleOpenRegister(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      await apiFetch('/api/company/cash-register/open', {
        method: 'POST',
        body: JSON.stringify({ opening_amount: Number(openingAmount || 0), notes: openingNotes }),
      });
      setOpeningNotes('');
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao abrir caixa.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleMovement(e: React.FormEvent) {
    e.preventDefault();
    if (!movModal) return;
    setSubmitting(true);
    setError('');
    try {
      await apiFetch('/api/company/cash-register/movement', {
        method: 'POST',
        body: JSON.stringify({
          type: movModal,
          amount: Number(movAmount || 0),
          description: movDesc,
        }),
      });
      setMovModal(null);
      setMovAmount('');
      setMovDesc('');
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao registrar movimentação.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCloseRegister(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const res = await apiFetch<{
        closed: boolean;
        register: CashRegister;
        movements: CashMovement[];
        salesSummary?: CashClosingReport['salesSummary'];
      }>('/api/company/cash-register/close', {
        method: 'POST',
        body: JSON.stringify({
          closing_amount: Number(closingAmount || 0),
          notes: closingNotes,
        }),
      });
      setCloseModal(false);
      setClosingNotes('');
      if (res?.register) {
        setClosingReport({
          register: res.register,
          movements: Array.isArray(res.movements) ? res.movements : [],
          salesSummary: res.salesSummary,
        });
      }
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao fechar caixa.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOpenHistoryReport(registerId: string) {
    setLoadingReportId(registerId);
    setError('');
    try {
      const report = await apiFetch<CashClosingReport>(`/api/company/cash-register/${registerId}/report`);
      setClosingReport({
        register: report.register,
        movements: Array.isArray(report.movements) ? report.movements : [],
        salesSummary: report.salesSummary,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar comprovante de fechamento.');
    } finally {
      setLoadingReportId(null);
    }
  }

  if (loading) {
    return <div className="p-8 text-sm text-slate-500">Carregando controle de caixa...</div>;
  }

  return (
    <>
    <div className={closingReport ? 'space-y-6 no-print' : 'space-y-6'}>
      <div>
        <h1 className="font-display text-xl font-bold">Controle de Caixa</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Abertura, suprimentos, sangrias e fechamento de turno com conferência de gaveta.
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {!register ? (
        <div className="max-w-lg p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
          <div className="flex items-center gap-2 font-display text-lg font-bold">
            <Lock className="w-5 h-5 text-slate-400" />
            <span>Caixa Fechado — Iniciar Novo Turno</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Informe o valor em dinheiro disponível na gaveta (fundo de troco) para iniciar as operações.
          </p>
          <form onSubmit={handleOpenRegister} className="space-y-4">
            <div>
              <label className="block text-xs font-medium mb-1">Fundo de Troco Inicial (R$)</label>
              <input
                type="number"
                step="0.01"
                min={0}
                required
                value={openingAmount}
                onChange={(e) => setOpeningAmount(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Observação do Turno</label>
              <input
                value={openingNotes}
                onChange={(e) => setOpeningNotes(e.target.value)}
                placeholder="Ex: Turno Manhã · Caixa 01"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              style={{ backgroundColor: company.theme_color }}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-white text-xs font-semibold cursor-pointer"
            >
              <Unlock className="w-4 h-4" />
              <span>{submitting ? 'Abrindo...' : 'Abrir Caixa Agora'}</span>
            </button>
          </form>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Active Register Summary */}
          <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  Caixa Aberto · {register.user_name}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Aberto em {formatDateTime(register.opened_at)} {register.notes ? `· ${register.notes}` : ''}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMovModal('supply')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <ArrowUpRight className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Suprimento (+)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMovModal('bleed')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <ArrowDownLeft className="w-3.5 h-3.5 text-amber-600" />
                  <span>Sangria (-)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCloseModal(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Fechar Caixa</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
              <div>
                <div className="text-xs text-slate-500">Abertura</div>
                <div className="mt-1 font-mono font-bold tabular-nums">{formatBRL(register.opening_amount)}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Vendas Dinheiro</div>
                <div className="mt-1 font-mono font-bold tabular-nums">{formatBRL(register.total_sales_cash)}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Vendas PIX</div>
                <div className="mt-1 font-mono font-bold tabular-nums">{formatBRL(register.total_sales_pix)}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Vendas Cartão</div>
                <div className="mt-1 font-mono font-bold tabular-nums">{formatBRL(register.total_sales_card)}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Sangrias / Supr.</div>
                <div className="mt-1 font-mono font-bold tabular-nums text-xs">
                  -{formatBRL(register.total_bleeds)} / +{formatBRL(register.total_supplies)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Saldo Esperado Gaveta</div>
                <div className="mt-1 font-mono font-bold tabular-nums text-lg" style={{ color: company.theme_color }}>
                  {formatBRL(register.expected_amount)}
                </div>
              </div>
            </div>
          </div>

          {/* Shift Movements */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-display text-sm font-bold">
              Lançamentos do Caixa Atual
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {movements.map((m) => (
                <div key={m.id} className="px-5 py-3 flex items-center justify-between gap-4">
                  <div>
                    <div className="font-semibold">{m.description}</div>
                    <div className="text-slate-500">
                      {m.user_name} · {formatDateTime(m.created_at)}
                    </div>
                  </div>
                  <div
                    className={`font-mono font-bold tabular-nums ${
                      m.type === 'bleed' ? 'text-red-600' : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {m.type === 'bleed' ? '-' : '+'} {formatBRL(m.amount)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* History */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-display text-sm font-bold">
          Histórico de Turnos e Fechamentos
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <th className="py-2.5 px-5 font-medium">Operador</th>
                <th className="py-2.5 px-3 font-medium">Abertura</th>
                <th className="py-2.5 px-3 font-medium">Fechamento</th>
                <th className="py-2.5 px-3 font-medium text-right">Esperado Gaveta</th>
                <th className="py-2.5 px-3 font-medium text-right">Conferido</th>
                <th className="py-2.5 px-5 font-medium text-right">Comprovante</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {history.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-500">
                    Nenhum turno registrado.
                  </td>
                </tr>
              ) : (
                history.map((h) => (
                  <tr key={h.id}>
                    <td className="py-2.5 px-5 font-semibold">
                      {h.user_name} · {h.status === 'open' ? 'Aberto' : 'Fechado'}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-500">{formatDateTime(h.opened_at)}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-500">{formatDateTime(h.closed_at)}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatBRL(h.expected_amount)}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                      {h.closing_amount !== null ? formatBRL(h.closing_amount) : '—'}
                    </td>
                    <td className="py-2.5 px-5 text-right">
                      {h.status === 'closed' ? (
                        <button
                          type="button"
                          disabled={loadingReportId === h.id}
                          onClick={() => handleOpenHistoryReport(h.id)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>{loadingReportId === h.id ? 'Abrindo...' : 'Imprimir / PDF'}</span>
                        </button>
                      ) : (
                        <span className="text-slate-400">Em aberto</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Supply / Bleed Modal */}
      {movModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-display text-lg font-bold">
                {movModal === 'supply' ? 'Suprimento de Caixa (+)' : 'Sangria / Retirada (-)'}
              </h3>
              <button type="button" onClick={() => setMovModal(null)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleMovement} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1">Valor (R$)</label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min={0.01}
                  value={movAmount}
                  onChange={(e) => setMovAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Descrição / Motivo</label>
                <input
                  required
                  value={movDesc}
                  onChange={(e) => setMovDesc(e.target.value)}
                  placeholder={movModal === 'supply' ? 'Ex: Reforço de troco' : 'Ex: Pagamento motoboy / Depósito'}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setMovModal(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  style={{ backgroundColor: company.theme_color }}
                  className="px-4 py-2 rounded-lg text-white text-xs font-semibold cursor-pointer"
                >
                  Confirmar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Close Register Modal */}
      {closeModal && register && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-display text-lg font-bold">Fechar Caixa do Turno</h3>
              <button type="button" onClick={() => setCloseModal(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCloseRegister} className="mt-4 space-y-4">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs flex justify-between">
                <span>Saldo esperado em dinheiro:</span>
                <strong className="font-mono">{formatBRL(register.expected_amount)}</strong>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Valor Contado na Gaveta (R$)</label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min={0}
                  value={closingAmount}
                  onChange={(e) => setClosingAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Observações do Fechamento</label>
                <input
                  value={closingNotes}
                  onChange={(e) => setClosingNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCloseModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Confirmar Fechamento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>

    {/* Closing Receipt / Print & PDF Modal */}
    {closingReport && (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 print:static print:inset-auto print:block print:p-0 print:bg-transparent">
        <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 print:max-w-none print:max-h-none print:overflow-visible print:border-none print:rounded-none print:p-0 print:bg-white print:text-black">
          <div className="flex items-center justify-between no-print">
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-bold text-sm">
              <CheckCircle2 className="w-5 h-5" />
              <span>Fechamento de Caixa Concluído</span>
            </div>
            <button type="button" onClick={() => setClosingReport(null)} className="p-1 cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs space-y-3 print:bg-white print:border-slate-300 print:text-black">
            <div className="text-center border-b border-dashed border-slate-300 dark:border-slate-700 pb-3">
              <div className="font-bold text-sm">{company.trade_name}</div>
              {company.document && <div>CNPJ/CPF: {company.document}</div>}
              {company.address && <div>{company.address}</div>}
              <div className="mt-1.5 font-bold">COMPROVANTE DE FECHAMENTO DE CAIXA</div>
              <div className="mt-0.5 text-[11px] text-slate-500 print:text-slate-700">
                Operador: {closingReport.register.user_name}
              </div>
              <div className="text-[11px] text-slate-500 print:text-slate-700">
                Abertura: {formatDateTime(closingReport.register.opened_at)}
              </div>
              <div className="text-[11px] text-slate-500 print:text-slate-700">
                Fechamento: {formatDateTime(closingReport.register.closed_at)}
              </div>
            </div>

            <div className="space-y-1.5 border-b border-dashed border-slate-300 dark:border-slate-700 pb-3">
              <div className="flex justify-between">
                <span>Fundo de Troco (Abertura):</span>
                <span className="tabular-nums">{formatBRL(closingReport.register.opening_amount)}</span>
              </div>
              <div className="flex justify-between">
                <span>Vendas em Dinheiro:</span>
                <span className="tabular-nums">{formatBRL(closingReport.register.total_sales_cash)}</span>
              </div>
              <div className="flex justify-between">
                <span>Vendas em PIX:</span>
                <span className="tabular-nums">{formatBRL(closingReport.register.total_sales_pix)}</span>
              </div>
              <div className="flex justify-between">
                <span>Vendas em Cartão:</span>
                <span className="tabular-nums">{formatBRL(closingReport.register.total_sales_card)}</span>
              </div>
              <div className="flex justify-between">
                <span>Suprimentos (+):</span>
                <span className="tabular-nums">+ {formatBRL(closingReport.register.total_supplies)}</span>
              </div>
              <div className="flex justify-between">
                <span>Sangrias (-):</span>
                <span className="tabular-nums">- {formatBRL(closingReport.register.total_bleeds)}</span>
              </div>
              {closingReport.salesSummary && (
                <div className="flex justify-between pt-1 border-t border-dotted border-slate-300 dark:border-slate-700">
                  <span>Total de Vendas ({closingReport.salesSummary.count}):</span>
                  <span className="tabular-nums font-semibold">
                    {formatBRL(closingReport.salesSummary.total_amount)}
                  </span>
                </div>
              )}
            </div>

            {(() => {
              const expected = closingReport.register.expected_amount;
              const counted = closingReport.register.closing_amount ?? expected;
              const diff = Number((counted - expected).toFixed(2));
              const diffText =
                Math.abs(diff) < 0.01
                  ? 'Exato (R$ 0,00)'
                  : diff > 0
                    ? `Sobra (+ ${formatBRL(diff)})`
                    : `Falta (- ${formatBRL(Math.abs(diff))})`;

              return (
                <div className="space-y-1.5 border-b border-dashed border-slate-300 dark:border-slate-700 pb-3">
                  <div className="flex justify-between font-semibold">
                    <span>SALDO ESPERADO GAVETA:</span>
                    <span className="tabular-nums">{formatBRL(expected)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-sm">
                    <span>VALOR CONFERIDO:</span>
                    <span className="tabular-nums">{formatBRL(counted)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>DIFERENÇA:</span>
                    <span
                      className={`tabular-nums font-semibold ${
                        Math.abs(diff) < 0.01
                          ? 'text-emerald-600 dark:text-emerald-400 print:text-black'
                          : diff > 0
                            ? 'text-amber-600 dark:text-amber-400 print:text-black'
                            : 'text-red-600 dark:text-red-400 print:text-black'
                      }`}
                    >
                      {diffText}
                    </span>
                  </div>
                </div>
              );
            })()}

            {closingReport.register.notes && (
              <div className="border-b border-dashed border-slate-300 dark:border-slate-700 pb-2 text-[11px]">
                <span className="font-semibold">Obs.:</span> {closingReport.register.notes}
              </div>
            )}

            {closingReport.movements.length > 0 && (
              <div className="space-y-1 border-b border-dashed border-slate-300 dark:border-slate-700 pb-3">
                <div className="font-semibold text-[11px] uppercase tracking-wide text-slate-500 print:text-slate-700">
                  Lançamentos do Turno
                </div>
                {closingReport.movements.map((m) => (
                  <div key={m.id} className="flex justify-between gap-2 text-[11px]">
                    <span className="truncate">
                      {formatDateTime(m.created_at).slice(11, 17)} · {m.description}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {m.type === 'bleed' ? '-' : m.type === 'supply' ? '+' : ''} {formatBRL(m.amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-4 text-center text-[11px] text-slate-500 print:text-slate-700 space-y-2">
              <div className="pt-4 border-t border-slate-400 w-56 mx-auto">
                Assinatura ({closingReport.register.user_name})
              </div>
              {company.receipt_footer && <div>{company.receipt_footer}</div>}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 no-print">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Imprimir</span>
            </button>
            <button
              type="button"
              onClick={() => downloadCashClosingPdf(company, closingReport)}
              style={{ backgroundColor: company.theme_color }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-white text-xs font-semibold hover:opacity-90 cursor-pointer"
            >
              <FileDown className="w-4 h-4" />
              <span>Salvar em PDF</span>
            </button>
            <button
              type="button"
              onClick={() => setClosingReport(null)}
              className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Fechar
            </button>
          </div>
        </div>
      </div>
    )}
    </>
  );
};
