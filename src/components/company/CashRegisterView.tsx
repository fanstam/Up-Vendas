import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  CheckCircle2,
  Eye,
  EyeOff,
  FileDown,
  Lock,
  Printer,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, apiFetch, formatBRL, formatDateTime } from '../../lib/api';
import { type CashClosingReport, downloadCashClosingPdf } from '../../lib/cashClosingPdf';
import type { CashMovement, CashRegister, Company, CompanyUser } from '../../types/pos';
import { CompanyReceiptLogo } from '../CompanyLogo';
import { ModalDialog } from '../ui/ModalDialog';

interface CashRegisterViewProps {
  company: Company;
  currentUser?: CompanyUser;
}

const CASH_DENOMINATIONS = [200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.25, 0.1, 0.05] as const;

function formatDiffBadge(diff: number) {
  const rounded = Number(diff.toFixed(2));
  if (Math.abs(rounded) < 0.01) {
    return {
      text: 'Exato (R$ 0,00)',
      className: 'text-emerald-700 dark:text-emerald-400',
    };
  }
  if (rounded > 0) {
    return {
      text: `Sobra (+ ${formatBRL(rounded)})`,
      className: 'text-amber-700 dark:text-amber-400',
    };
  }
  return {
    text: `Quebra (- ${formatBRL(Math.abs(rounded))})`,
    className: 'text-red-700 dark:text-red-400',
  };
}

export const CashRegisterView: React.FC<CashRegisterViewProps> = ({ company, currentUser }) => {
  const [register, setRegister] = useState<CashRegister | null>(null);
  const [movements, setMovements] = useState<CashMovement[]>([]);
  const [history, setHistory] = useState<CashRegister[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successNotice, setSuccessNotice] = useState('');

  // Open Register Modal State
  const [openModal, setOpenModal] = useState(false);
  const [openStep, setOpenStep] = useState<'form' | 'success'>('form');
  const [openingAmount, setOpeningAmount] = useState('200.00');
  const [openingNotes, setOpeningNotes] = useState('');
  const [openError, setOpenError] = useState('');
  const [openedSuccessRegister, setOpenedSuccessRegister] = useState<CashRegister | null>(null);

  // Supply / Bleed Modal State
  const [movModal, setMovModal] = useState<'supply' | 'bleed' | null>(null);
  const [movAmount, setMovAmount] = useState('');
  const [movDesc, setMovDesc] = useState('');

  // Close Register Modal State
  const [closeModal, setCloseModal] = useState(false);
  const [closeStep, setCloseStep] = useState<'form' | 'confirm'>('form');
  const [blindMode, setBlindMode] = useState(false);
  const [cashCounted, setCashCounted] = useState('');
  const [pixCounted, setPixCounted] = useState('');
  const [debitCounted, setDebitCounted] = useState('');
  const [creditCounted, setCreditCounted] = useState('');
  const [closingNotes, setClosingNotes] = useState('');
  const [closeError, setCloseError] = useState('');
  const [drawerCounterOpen, setDrawerCounterOpen] = useState(false);
  const [denomCounts, setDenomCounts] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  const [closingReport, setClosingReport] = useState<CashClosingReport | null>(null);
  const [closingJustCompleted, setClosingJustCompleted] = useState(false);
  const [loadingReportId, setLoadingReportId] = useState<string | null>(null);

  const isStrictBlindOperator = currentUser?.role === 'cashier';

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
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar dados do caixa.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function openOpenModal() {
    setOpenStep('form');
    setOpeningAmount('200.00');
    setOpeningNotes('');
    setOpenError('');
    setOpenedSuccessRegister(null);
    setOpenModal(true);
  }

  function openCloseModal() {
    if (!register) return;
    const expDebit = Number(register.total_sales_debit ?? 0);
    const expCredit = Number(register.total_sales_credit ?? register.total_sales_card ?? 0);

    setCloseStep('form');
    setBlindMode(isStrictBlindOperator);
    setCashCounted('');
    if (isStrictBlindOperator) {
      setPixCounted('');
      setDebitCounted('');
      setCreditCounted('');
    } else {
      setPixCounted(Number(register.total_sales_pix || 0).toFixed(2));
      setDebitCounted(expDebit.toFixed(2));
      setCreditCounted(expCredit.toFixed(2));
    }
    setClosingNotes('');
    setCloseError('');
    setDrawerCounterOpen(false);
    setDenomCounts({});
    setCloseModal(true);
  }

  function fillExpectedAmounts(reg: CashRegister) {
    if (isStrictBlindOperator) return;
    const expDebit = Number(reg.total_sales_debit ?? 0);
    const expCredit = Number(reg.total_sales_credit ?? reg.total_sales_card ?? 0);
    setCashCounted(Number(reg.expected_amount || 0).toFixed(2));
    setPixCounted(Number(reg.total_sales_pix || 0).toFixed(2));
    setDebitCounted(expDebit.toFixed(2));
    setCreditCounted(expCredit.toFixed(2));
    setCloseError('');
  }

  async function handleOpenRegister(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || submitLockRef.current) return;

    const parsedAmount = Number(openingAmount);
    if (openingAmount.trim() === '' || Number.isNaN(parsedAmount) || parsedAmount < 0) {
      setOpenError('Informe um valor inicial em dinheiro válido (igual ou maior que R$ 0,00).');
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    setOpenError('');
    setError('');
    try {
      const normalizedAmount = Number(parsedAmount.toFixed(2));
      const res = await apiFetch<{ register: CashRegister; movements: CashMovement[] }>(
        '/api/company/cash-register/open',
        {
          method: 'POST',
          body: JSON.stringify({ opening_amount: normalizedAmount, notes: openingNotes.trim() }),
        }
      );
      setOpenedSuccessRegister(res.register);
      setOpenStep('success');
      setSuccessNotice(`Caixa aberto com sucesso com fundo inicial de ${formatBRL(normalizedAmount)}.`);
      await loadData();
    } catch (err) {
      setOpenError(err instanceof ApiError ? err.message : 'Erro ao abrir caixa.');
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  }

  async function handleMovement(e: React.FormEvent) {
    e.preventDefault();
    if (!movModal || submitting || submitLockRef.current) return;
    submitLockRef.current = true;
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
      setSuccessNotice(
        movModal === 'supply'
          ? `Suprimento de ${formatBRL(Number(movAmount || 0))} registrado.`
          : `Sangria de ${formatBRL(Number(movAmount || 0))} registrada.`
      );
      setMovModal(null);
      setMovAmount('');
      setMovDesc('');
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao registrar movimentação.');
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  }

  function validateClosingFields(): boolean {
    const rawFields = [cashCounted, pixCounted, debitCounted, creditCounted];
    if (rawFields.some((val) => val.trim() === '' || Number.isNaN(Number(val)) || Number(val) < 0)) {
      setCloseError(
        'Preencha todos os valores contados com números válidos (digite 0 se não houve movimento na forma de pagamento).'
      );
      return false;
    }
    return true;
  }

  function handleAdvanceToCloseConfirm(e: React.FormEvent) {
    e.preventDefault();
    setCloseError('');
    if (!validateClosingFields()) return;
    setCloseStep('confirm');
  }

  async function handleConfirmCloseRegister() {
    if (submitting || submitLockRef.current) return;
    setCloseError('');
    if (!validateClosingFields()) {
      setCloseStep('form');
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    setError('');
    try {
      const cashVal = Number(Number(cashCounted).toFixed(2));
      const pixVal = Number(Number(pixCounted).toFixed(2));
      const debitVal = Number(Number(debitCounted).toFixed(2));
      const creditVal = Number(Number(creditCounted).toFixed(2));

      const res = await apiFetch<{
        closed: boolean;
        register: CashRegister;
        movements: CashMovement[];
        salesSummary?: CashClosingReport['salesSummary'];
      }>('/api/company/cash-register/close', {
        method: 'POST',
        body: JSON.stringify({
          closing_amount: cashVal,
          closing_breakdown: {
            cash_counted: cashVal,
            pix_counted: pixVal,
            debit_counted: debitVal,
            credit_counted: creditVal,
            blind_count: blindMode,
          },
          notes: closingNotes.trim(),
        }),
      });
      setCloseModal(false);
      setCloseStep('form');
      setClosingNotes('');
      setSuccessNotice('Fechamento de caixa concluído com sucesso.');
      if (res?.register) {
        setClosingJustCompleted(true);
        setClosingReport({
          register: res.register,
          movements: Array.isArray(res.movements) ? res.movements : [],
          salesSummary: res.salesSummary,
        });
      }
      await loadData();
    } catch (err) {
      setCloseError(err instanceof ApiError ? err.message : 'Erro ao fechar caixa.');
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  }

  async function handleOpenHistoryReport(registerId: string) {
    setLoadingReportId(registerId);
    setError('');
    try {
      const report = await apiFetch<CashClosingReport>(`/api/company/cash-register/${registerId}/report`);
      setClosingJustCompleted(false);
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
    return (
      <div className="p-8 text-sm font-semibold text-[#334155] dark:text-slate-300">
        Carregando controle de caixa...
      </div>
    );
  }

  const activeExpDebit = register ? Number(register.total_sales_debit ?? 0) : 0;
  const activeExpCredit = register ? Number(register.total_sales_credit ?? register.total_sales_card ?? 0) : 0;
  const activeExpCrediario = register ? Number(register.total_sales_crediario ?? 0) : 0;
  const activeTotalSold = register
    ? Number(
        (
          Number(register.total_sales_cash || 0) +
          Number(register.total_sales_pix || 0) +
          activeExpDebit +
          activeExpCredit +
          activeExpCrediario
        ).toFixed(2)
      )
    : 0;

  return (
    <>
      <div className={closingReport ? 'space-y-6 no-print' : 'space-y-6'}>
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#0F172A] dark:text-slate-100">
            Controle de Caixa
          </h1>
          <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400 mt-0.5">
            Abertura com troco inicial, suprimentos, sangrias e fechamento com conferência por forma de pagamento.
          </p>
        </div>

        {successNotice && (
          <div className="p-3.5 rounded-lg border border-emerald-300 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 text-xs sm:text-sm font-semibold text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>{successNotice}</span>
            </span>
            <button type="button" onClick={() => setSuccessNotice('')} className="underline font-bold cursor-pointer">
              Fechar
            </button>
          </div>
        )}

        {error && (
          <div className="p-3.5 rounded-lg border border-red-300 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs sm:text-sm font-semibold text-red-800 dark:text-red-300 flex items-center justify-between gap-3">
            <span>{error}</span>
            <button type="button" onClick={() => setError('')} className="underline font-bold cursor-pointer">
              Fechar
            </button>
          </div>
        )}

        {!register ? (
          <div className="max-w-xl p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 font-display text-lg font-extrabold text-[#0F172A] dark:text-slate-100">
                <Lock className="w-5 h-5 text-[#334155] dark:text-slate-400" />
                <span>Caixa Fechado</span>
              </div>
              <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400">
                Nenhum turno ativo para {company.trade_name}. Abra o caixa informando o valor inicial em dinheiro para começar as vendas.
              </p>
            </div>
            <button
              type="button"
              onClick={openOpenModal}
              style={{ backgroundColor: company.theme_color }}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-white text-xs sm:text-sm font-bold cursor-pointer shadow-xs hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
            >
              <Unlock className="w-4 h-4" />
              <span>Abrir caixa</span>
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Active Register Summary */}
            <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-5 shadow-xs">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <div className="text-xs sm:text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
                    Caixa Aberto · {register.user_name}
                  </div>
                  <div className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400 mt-0.5">
                    Aberto em {formatDateTime(register.opened_at)} {register.notes ? `· ${register.notes}` : ''}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMovModal('supply')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <ArrowUpRight className="w-4 h-4 text-emerald-600" />
                    <span>Suprimento (+)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMovModal('bleed')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <ArrowDownLeft className="w-4 h-4 text-amber-600" />
                    <span>Sangria (-)</span>
                  </button>
                  <button
                    type="button"
                    onClick={openCloseModal}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-red-700 hover:bg-slate-800 text-white text-xs sm:text-sm font-bold cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Fechar caixa</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-4">
                <div>
                  <div className="text-xs font-semibold text-[#334155] dark:text-slate-400">Abertura</div>
                  <div className="mt-1 font-mono font-extrabold text-sm sm:text-base text-[#0F172A] dark:text-slate-100 tabular-nums">
                    {formatBRL(register.opening_amount)}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-semibold text-[#334155] dark:text-slate-400">Dinheiro</div>
                  <div className="mt-1 font-mono font-extrabold text-sm sm:text-base text-[#0F172A] dark:text-slate-100 tabular-nums">
                    {isStrictBlindOperator ? '•••••' : formatBRL(register.total_sales_cash)}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-semibold text-[#334155] dark:text-slate-400">PIX</div>
                  <div className="mt-1 font-mono font-extrabold text-sm sm:text-base text-[#0F172A] dark:text-slate-100 tabular-nums">
                    {isStrictBlindOperator ? '•••••' : formatBRL(register.total_sales_pix)}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-semibold text-[#334155] dark:text-slate-400">Débito</div>
                  <div className="mt-1 font-mono font-extrabold text-sm sm:text-base text-[#0F172A] dark:text-slate-100 tabular-nums">
                    {isStrictBlindOperator ? '•••••' : formatBRL(activeExpDebit)}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-semibold text-[#334155] dark:text-slate-400">Crédito</div>
                  <div className="mt-1 font-mono font-extrabold text-sm sm:text-base text-[#0F172A] dark:text-slate-100 tabular-nums">
                    {isStrictBlindOperator ? '•••••' : formatBRL(activeExpCredit)}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-semibold text-[#334155] dark:text-slate-400">Crediário</div>
                  <div className="mt-1 font-mono font-extrabold text-sm sm:text-base text-[#0F172A] dark:text-slate-100 tabular-nums">
                    {isStrictBlindOperator ? '•••••' : formatBRL(activeExpCrediario)}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-semibold text-[#334155] dark:text-slate-400">Sangr. / Supr.</div>
                  <div className="mt-1 font-mono font-bold tabular-nums text-xs sm:text-sm text-[#0F172A] dark:text-slate-100">
                    -{formatBRL(register.total_bleeds)} / +{formatBRL(register.total_supplies)}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-semibold text-[#334155] dark:text-slate-400">Esperado Gaveta</div>
                  <div
                    className="mt-1 font-mono font-extrabold tabular-nums text-lg sm:text-xl"
                    style={{ color: isStrictBlindOperator ? undefined : company.theme_color }}
                  >
                    {isStrictBlindOperator ? (
                      <span className="text-xs sm:text-sm text-[#334155] dark:text-slate-400">Oculto (Conf. Cega)</span>
                    ) : (
                      formatBRL(register.expected_amount)
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Shift Movements */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-display text-sm sm:text-base font-extrabold text-[#0F172A] dark:text-slate-100">
                Lançamentos do Caixa Atual
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs sm:text-sm">
                {movements.map((m) => (
                  <div key={m.id} className="px-5 py-3 flex items-center justify-between gap-4">
                    <div>
                      <div className="font-bold text-[#0F172A] dark:text-slate-100">{m.description}</div>
                      <div className="text-xs font-medium text-[#334155] dark:text-slate-400">
                        {m.user_name} · {formatDateTime(m.created_at)}
                      </div>
                    </div>
                    <div
                      className={`font-mono font-extrabold tabular-nums ${
                        m.type === 'bleed'
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-emerald-700 dark:text-emerald-400'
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
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-display text-sm sm:text-base font-extrabold text-[#0F172A] dark:text-slate-100">
            Histórico de Turnos e Fechamentos
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 text-xs font-bold uppercase tracking-wider text-[#334155] dark:text-slate-300">
                  <th className="py-3 px-5">Operador</th>
                  <th className="py-3 px-3">Abertura</th>
                  <th className="py-3 px-3">Fechamento</th>
                  <th className="py-3 px-3 text-right">Esperado Gaveta</th>
                  <th className="py-3 px-3 text-right">Conferido / Diferença</th>
                  <th className="py-3 px-5 text-right">Comprovante</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs sm:text-sm">
                {history.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 text-center font-medium text-[#334155] dark:text-slate-400">
                      Nenhum turno registrado.
                    </td>
                  </tr>
                ) : (
                  history.map((h) => {
                    const diffVal =
                      h.closing_breakdown?.total_diff ??
                      (h.closing_amount !== null ? h.closing_amount - h.expected_amount : 0);
                    const badge = formatDiffBadge(diffVal);

                    return (
                      <tr key={h.id} className="hover:bg-[#F8FAFC] dark:hover:bg-slate-800/40">
                        <td className="py-3 px-5 font-bold text-[#0F172A] dark:text-slate-100">
                          {h.user_name} · {h.status === 'open' ? 'Aberto' : 'Fechado'}
                        </td>
                        <td className="py-3 px-3 font-mono text-xs font-medium text-[#334155] dark:text-slate-400">
                          {formatDateTime(h.opened_at)}
                        </td>
                        <td className="py-3 px-3 font-mono text-xs font-medium text-[#334155] dark:text-slate-400">
                          {formatDateTime(h.closed_at)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#0F172A] dark:text-slate-100">
                          {formatBRL(h.expected_amount)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          {h.closing_amount !== null ? (
                            <div>
                              <div className="font-bold text-[#0F172A] dark:text-slate-100">
                                {formatBRL(h.closing_breakdown?.total_counted ?? h.closing_amount)}
                              </div>
                              <div className={`text-xs font-semibold ${badge.className}`}>{badge.text}</div>
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-3 px-5 text-right">
                          {h.status === 'closed' ? (
                            <button
                              type="button"
                              disabled={loadingReportId === h.id}
                              onClick={() => handleOpenHistoryReport(h.id)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>{loadingReportId === h.id ? 'Abrindo...' : 'Imprimir / PDF'}</span>
                            </button>
                          ) : (
                            <span className="text-xs font-semibold text-[#334155] dark:text-slate-400">Em aberto</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Open Cash Register Modal */}
        <ModalDialog
          open={openModal}
          onClose={() => setOpenModal(false)}
          disableClose={submitting}
          size="md"
          icon={
            openStep === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Unlock className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            )
          }
          title={openStep === 'success' ? 'Caixa aberto com sucesso' : 'Abertura de caixa'}
          subtitle={
            openStep === 'success'
              ? `${company.trade_name} · Turno pronto para registrar vendas.`
              : 'Informe o valor inicial em dinheiro disponível na gaveta (fundo de troco).'
          }
          footer={
            openStep === 'success' ? (
              <button
                type="button"
                onClick={() => setOpenModal(false)}
                style={{ backgroundColor: company.theme_color }}
                className="px-5 py-2 rounded-lg text-white text-xs sm:text-sm font-bold cursor-pointer hover:opacity-90 transition-opacity"
              >
                Concluir
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setOpenModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  form="open-cash-register-form"
                  disabled={submitting}
                  style={{ backgroundColor: company.theme_color }}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-lg text-white text-xs sm:text-sm font-bold cursor-pointer hover:opacity-90 transition-opacity disabled:opacity-60"
                >
                  <Unlock className="w-4 h-4" />
                  <span>{submitting ? 'Abrindo caixa...' : 'Confirmar abertura'}</span>
                </button>
              </>
            )
          }
        >
          {openStep === 'form' ? (
            <form id="open-cash-register-form" onSubmit={handleOpenRegister} className="space-y-4">
              {openError && (
                <div className="p-3 rounded-lg border border-red-300 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs sm:text-sm font-semibold text-red-800 dark:text-red-300">
                  {openError}
                </div>
              )}

              <div>
                <label
                  htmlFor="opening-amount-input"
                  className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1.5"
                >
                  Valor inicial em dinheiro (R$)
                </label>
                <input
                  id="opening-amount-input"
                  type="number"
                  step="0.01"
                  min={0}
                  required
                  autoFocus
                  value={openingAmount}
                  onChange={(e) => {
                    setOpenError('');
                    setOpeningAmount(e.target.value);
                  }}
                  className="w-full px-3.5 py-2.5 text-base font-extrabold text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {['0.00', '100.00', '200.00', '300.00', '500.00'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setOpenError('');
                        setOpeningAmount(preset);
                      }}
                      className={`px-2.5 py-1 rounded-md border text-xs font-mono font-semibold cursor-pointer transition-colors ${
                        openingAmount === preset
                          ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                          : 'border-slate-300 dark:border-slate-700 text-[#334155] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {formatBRL(Number(preset))}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="opening-notes-input"
                  className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1.5"
                >
                  Observação do turno (opcional)
                </label>
                <input
                  id="opening-notes-input"
                  value={openingNotes}
                  onChange={(e) => setOpeningNotes(e.target.value)}
                  placeholder="Ex: Turno Manhã · Caixa 01"
                  className="w-full px-3.5 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="p-4 rounded-xl border border-emerald-300 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="text-sm font-extrabold text-emerald-950 dark:text-emerald-100">
                    Turno iniciado e caixa aberto com sucesso!
                  </div>
                  <p className="text-xs font-medium text-emerald-900 dark:text-emerald-200">
                    O PDV e os lançamentos de suprimento e sangria já estão liberados para esta empresa.
                  </p>
                </div>
              </div>

              {openedSuccessRegister && (
                <dl className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 text-xs sm:text-sm">
                  <div className="px-4 py-2.5 flex justify-between gap-3">
                    <dt className="font-medium text-[#334155] dark:text-slate-400">Operador</dt>
                    <dd className="font-bold text-[#0F172A] dark:text-slate-100">{openedSuccessRegister.user_name}</dd>
                  </div>
                  <div className="px-4 py-2.5 flex justify-between gap-3">
                    <dt className="font-medium text-[#334155] dark:text-slate-400">Valor inicial em dinheiro</dt>
                    <dd className="font-mono font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatBRL(openedSuccessRegister.opening_amount)}
                    </dd>
                  </div>
                  <div className="px-4 py-2.5 flex justify-between gap-3">
                    <dt className="font-medium text-[#334155] dark:text-slate-400">Horário de abertura</dt>
                    <dd className="font-mono font-medium text-[#0F172A] dark:text-slate-200">
                      {formatDateTime(openedSuccessRegister.opened_at)}
                    </dd>
                  </div>
                  {openedSuccessRegister.notes && (
                    <div className="px-4 py-2.5 flex justify-between gap-3">
                      <dt className="font-medium text-[#334155] dark:text-slate-400">Observação</dt>
                      <dd className="font-medium text-[#0F172A] dark:text-slate-200 text-right">
                        {openedSuccessRegister.notes}
                      </dd>
                    </div>
                  )}
                </dl>
              )}
            </div>
          )}
        </ModalDialog>

        {/* Supply / Bleed Modal */}
        <ModalDialog
          open={Boolean(movModal)}
          onClose={() => setMovModal(null)}
          disableClose={submitting}
          size="md"
          icon={
            movModal === 'supply' ? (
              <ArrowUpRight className="w-5 h-5 text-emerald-600" />
            ) : (
              <ArrowDownLeft className="w-5 h-5 text-amber-600" />
            )
          }
          title={movModal === 'supply' ? 'Suprimento de Caixa (+)' : 'Sangria / Retirada (-)'}
          subtitle={
            movModal === 'supply'
              ? 'Adicione dinheiro à gaveta para reforço de troco.'
              : 'Registre retiradas ou pagamentos em dinheiro da gaveta.'
          }
          footer={
            <>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setMovModal(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                form="cash-movement-form"
                disabled={submitting}
                style={{ backgroundColor: company.theme_color }}
                className="px-5 py-2 rounded-lg text-white text-xs sm:text-sm font-bold cursor-pointer hover:opacity-90 disabled:opacity-60"
              >
                {submitting ? 'Registrando...' : 'Confirmar'}
              </button>
            </>
          }
        >
          <form id="cash-movement-form" onSubmit={handleMovement} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1.5">Valor (R$)</label>
              <input
                required
                autoFocus
                type="number"
                step="0.01"
                min={0.01}
                value={movAmount}
                onChange={(e) => setMovAmount(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-bold text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1.5">
                Descrição / Motivo
              </label>
              <input
                required
                value={movDesc}
                onChange={(e) => setMovDesc(e.target.value)}
                placeholder={movModal === 'supply' ? 'Ex: Reforço de troco' : 'Ex: Pagamento motoboy / Depósito'}
                className="w-full px-3.5 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </form>
        </ModalDialog>

        {/* Cash Register Closing Modal (Summary -> Counted Input -> Explicit Confirmation) */}
        <ModalDialog
          open={Boolean(closeModal && register)}
          onClose={() => {
            setCloseModal(false);
            setCloseStep('form');
          }}
          disableClose={submitting}
          size="2xl"
          icon={<ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />}
          title={
            closeStep === 'confirm'
              ? 'Confirmar fechamento do caixa'
              : 'Fechamento de caixa · Resumo e conferência'
          }
          subtitle={
            closeStep === 'confirm'
              ? 'Revise os valores contados antes de encerrar definitivamente este turno.'
              : 'Confira o resumo do turno, informe o valor contado na gaveta e avance para confirmar.'
          }
          footer={
            closeStep === 'confirm' ? (
              <>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setCloseStep('form')}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                >
                  Voltar
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleConfirmCloseRegister()}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-slate-900 dark:bg-red-700 hover:bg-slate-800 dark:hover:bg-red-600 text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-60"
                >
                  <Lock className="w-4 h-4" />
                  <span>{submitting ? 'Efetivando fechamento...' : 'Confirmar fechamento'}</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setCloseModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  form="close-cash-register-form"
                  disabled={submitting}
                  className="px-5 py-2 rounded-lg bg-slate-900 dark:bg-red-700 hover:bg-slate-800 dark:hover:bg-red-600 text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-60"
                >
                  Revisar e confirmar fechamento
                </button>
              </>
            )
          }
        >
          {register && closeStep === 'form' && (
            <form id="close-cash-register-form" onSubmit={handleAdvanceToCloseConfirm} className="space-y-4">
              {/* Current Register Summary */}
              {!isStrictBlindOperator ? (
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/70 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wide text-[#334155] dark:text-slate-400">
                        Resumo do Caixa Atual
                      </div>
                      <div className="text-xs font-medium text-[#334155] dark:text-slate-400 mt-0.5">
                        Operador {register.user_name} · Abertura {formatBRL(register.opening_amount)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setBlindMode((prev) => !prev)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-[#0F172A] dark:text-slate-200 cursor-pointer whitespace-nowrap"
                      >
                        {blindMode ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        <span>{blindMode ? 'Mostrar esperados' : 'Modo cego'}</span>
                      </button>
                      {!blindMode && (
                        <button
                          type="button"
                          onClick={() => fillExpectedAmounts(register)}
                          className="text-xs font-bold underline cursor-pointer whitespace-nowrap"
                          style={{ color: company.theme_color }}
                        >
                          Preencher esperados
                        </button>
                      )}
                    </div>
                  </div>

                  {!blindMode ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                      <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                        <div className="text-[#334155] dark:text-slate-400 font-semibold">Total Vendido</div>
                        <div className="mt-0.5 font-mono font-extrabold text-sm text-[#0F172A] dark:text-slate-100 tabular-nums">
                          {formatBRL(activeTotalSold)}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                        <div className="text-[#334155] dark:text-slate-400 font-semibold">Valor em Dinheiro (Gaveta)</div>
                        <div
                          className="mt-0.5 font-mono font-extrabold text-sm tabular-nums"
                          style={{ color: company.theme_color }}
                        >
                          {formatBRL(register.expected_amount)}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                        <div className="text-[#334155] dark:text-slate-400 font-semibold">Vendas em Dinheiro</div>
                        <div className="mt-0.5 font-mono font-bold text-sm text-[#0F172A] dark:text-slate-100 tabular-nums">
                          {formatBRL(register.total_sales_cash)}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                        <div className="text-[#334155] dark:text-slate-400 font-semibold">PIX</div>
                        <div className="mt-0.5 font-mono font-bold text-sm text-[#0F172A] dark:text-slate-100 tabular-nums">
                          {formatBRL(register.total_sales_pix)}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                        <div className="text-[#334155] dark:text-slate-400 font-semibold">Débito</div>
                        <div className="mt-0.5 font-mono font-bold text-sm text-[#0F172A] dark:text-slate-100 tabular-nums">
                          {formatBRL(activeExpDebit)}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                        <div className="text-[#334155] dark:text-slate-400 font-semibold">Crédito</div>
                        <div className="mt-0.5 font-mono font-bold text-sm text-[#0F172A] dark:text-slate-100 tabular-nums">
                          {formatBRL(activeExpCredit)}
                        </div>
                      </div>
                      {activeExpCrediario > 0 && (
                        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                          <div className="text-[#334155] dark:text-slate-400 font-semibold">Crediário</div>
                          <div className="mt-0.5 font-mono font-bold text-sm text-[#0F172A] dark:text-slate-100 tabular-nums">
                            {formatBRL(activeExpCrediario)}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-xs font-medium text-[#334155] dark:text-slate-300">
                      <strong>Modo conferência cega ativo:</strong> os valores esperados ficam ocultos durante a digitação da contagem.
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-3.5 rounded-xl border border-emerald-300 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-xs font-medium text-emerald-950 dark:text-emerald-200">
                  <strong>Conferência cega ativa:</strong> informe os valores contados na gaveta e nos comprovantes. O sistema apurará sobras ou quebras após a confirmação.
                </div>
              )}

              {closeError && (
                <div className="p-3 rounded-lg border border-red-300 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs sm:text-sm font-semibold text-red-800 dark:text-red-300">
                  {closeError}
                </div>
              )}

              {/* Optional Drawer Bill/Coin Counter */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/70">
                <button
                  type="button"
                  onClick={() => setDrawerCounterOpen((prev) => !prev)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-[#0F172A] dark:text-slate-200 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Banknote className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Contar cédulas e moedas da gaveta (Opcional)</span>
                  </span>
                  <span className="text-emerald-700 dark:text-emerald-400">
                    {drawerCounterOpen ? 'Fechar' : 'Abrir contador'}
                  </span>
                </button>
                {drawerCounterOpen &&
                  (() => {
                    const drawerSum = Number(
                      CASH_DENOMINATIONS.reduce(
                        (sum, denom) => sum + denom * Math.max(0, Number(denomCounts[String(denom)] || 0)),
                        0
                      ).toFixed(2)
                    );
                    return (
                      <div className="px-3.5 pb-3.5 pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-3">
                        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                          {CASH_DENOMINATIONS.map((denom) => (
                            <div
                              key={denom}
                              className="flex items-center justify-between gap-1.5 p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs"
                            >
                              <span className="font-mono font-bold text-[#0F172A] dark:text-slate-200 whitespace-nowrap">
                                {denom >= 1 ? `R$ ${denom}` : `${Math.round(denom * 100)}¢`}
                              </span>
                              <input
                                type="number"
                                min={0}
                                step="1"
                                placeholder="0"
                                value={denomCounts[String(denom)] || ''}
                                onChange={(e) =>
                                  setDenomCounts((prev) => ({ ...prev, [String(denom)]: e.target.value }))
                                }
                                className="w-14 px-1.5 py-1 text-right font-mono font-bold text-[#0F172A] dark:text-slate-100 rounded border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950"
                              />
                            </div>
                          ))}
                        </div>
                        <div className="flex items-center justify-between gap-3 pt-1">
                          <div className="text-xs font-semibold text-[#334155] dark:text-slate-300">
                            Total contado na gaveta:{' '}
                            <strong className="font-mono text-sm text-[#0F172A] dark:text-slate-100">
                              {formatBRL(drawerSum)}
                            </strong>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setCashCounted(drawerSum.toFixed(2));
                              setDrawerCounterOpen(false);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                          >
                            Aplicar na Gaveta
                          </button>
                        </div>
                      </div>
                    );
                  })()}
              </div>

              {(() => {
                const rows = [
                  {
                    label: 'Dinheiro contado (Gaveta)',
                    hint: 'Cédulas + moedas físicas na gaveta',
                    expected: Number(register.expected_amount || 0),
                    value: cashCounted,
                    onChange: setCashCounted,
                    autoFocus: true,
                  },
                  {
                    label: 'PIX',
                    hint: 'Total conferido no extrato / maquininha',
                    expected: Number(register.total_sales_pix || 0),
                    value: pixCounted,
                    onChange: setPixCounted,
                    autoFocus: false,
                  },
                  {
                    label: 'Cartão de Débito',
                    hint: 'Fechamento da maquininha (Débito)',
                    expected: activeExpDebit,
                    value: debitCounted,
                    onChange: setDebitCounted,
                    autoFocus: false,
                  },
                  {
                    label: 'Cartão de Crédito',
                    hint: 'Fechamento da maquininha (Crédito)',
                    expected: activeExpCredit,
                    value: creditCounted,
                    onChange: setCreditCounted,
                    autoFocus: false,
                  },
                ];

                const totalExpected = rows.reduce((s, r) => s + r.expected, 0);
                const totalCounted = rows.reduce((s, r) => s + (r.value.trim() === '' ? 0 : Number(r.value || 0)), 0);
                const showSystemAmounts = !blindMode && !isStrictBlindOperator;
                const totalDiffBadge = formatDiffBadge(totalCounted - totalExpected);

                return (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs sm:text-sm">
                      <thead>
                        <tr className="bg-[#F8FAFC] dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 font-bold text-[#334155] dark:text-slate-300">
                          <th className="py-2.5 px-3">Forma de Pagamento</th>
                          <th className="py-2.5 px-3 text-right">
                            {showSystemAmounts ? 'Esperado' : 'Sistema'}
                          </th>
                          <th className="py-2.5 px-3 text-right">Valor Contado (R$)</th>
                          {showSystemAmounts && <th className="py-2.5 px-3 text-right">Diferença</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {rows.map((row) => {
                          const countedNum = row.value.trim() === '' ? 0 : Number(row.value || 0);
                          const badge = formatDiffBadge(countedNum - row.expected);
                          return (
                            <tr key={row.label}>
                              <td className="py-2.5 px-3">
                                <div className="font-bold text-[#0F172A] dark:text-slate-100">{row.label}</div>
                                <div className="text-[11px] font-medium text-[#334155] dark:text-slate-400">
                                  {row.hint}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-[#334155] dark:text-slate-400">
                                {showSystemAmounts ? formatBRL(row.expected) : 'Oculto'}
                              </td>
                              <td className="py-2 px-3 text-right">
                                <input
                                  required
                                  autoFocus={row.autoFocus}
                                  type="number"
                                  step="0.01"
                                  min={0}
                                  placeholder="0,00"
                                  value={row.value}
                                  onChange={(e) => {
                                    setCloseError('');
                                    row.onChange(e.target.value);
                                  }}
                                  className="w-28 sm:w-32 ml-auto px-2.5 py-1.5 text-xs sm:text-sm font-mono font-bold text-[#0F172A] dark:text-slate-100 text-right rounded-md border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                                />
                              </td>
                              {showSystemAmounts && (
                                <td className={`py-2.5 px-3 text-right font-mono tabular-nums font-bold ${badge.className}`}>
                                  {badge.text}
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="bg-[#F8FAFC] dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 font-extrabold text-[#0F172A] dark:text-slate-100">
                          <td className="py-3 px-3">TOTAL CONFERIDO</td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-[#334155] dark:text-slate-400">
                            {showSystemAmounts ? formatBRL(totalExpected) : '•••••'}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums">
                            {formatBRL(totalCounted)}
                          </td>
                          {showSystemAmounts && (
                            <td className={`py-3 px-3 text-right font-mono tabular-nums ${totalDiffBadge.className}`}>
                              {totalDiffBadge.text}
                            </td>
                          )}
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                );
              })()}

              <div>
                <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1.5">
                  Observações do Fechamento
                </label>
                <input
                  value={closingNotes}
                  onChange={(e) => setClosingNotes(e.target.value)}
                  placeholder="Ex: Contagem final do turno, moedas separadas para troco"
                  className="w-full px-3.5 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </form>
          )}

          {register && closeStep === 'confirm' && (() => {
            const cashVal = Number(Number(cashCounted || 0).toFixed(2));
            const pixVal = Number(Number(pixCounted || 0).toFixed(2));
            const debitVal = Number(Number(debitCounted || 0).toFixed(2));
            const creditVal = Number(Number(creditCounted || 0).toFixed(2));
            const totalCounted = Number((cashVal + pixVal + debitVal + creditVal).toFixed(2));
            const showSystemAmounts = !blindMode && !isStrictBlindOperator;
            const totalExpected = Number(
              (
                Number(register.expected_amount || 0) +
                Number(register.total_sales_pix || 0) +
                activeExpDebit +
                activeExpCredit
              ).toFixed(2)
            );
            const totalDiffBadge = formatDiffBadge(totalCounted - totalExpected);

            return (
              <div className="space-y-4">
                {closeError && (
                  <div className="p-3 rounded-lg border border-red-300 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs sm:text-sm font-semibold text-red-800 dark:text-red-300">
                    {closeError}
                  </div>
                )}

                <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1 text-xs sm:text-sm text-amber-950 dark:text-amber-100">
                    <div className="font-extrabold">Deseja realmente encerrar este caixa?</div>
                    <p className="font-medium">
                      Após confirmar o fechamento, o turno de <strong>{register.user_name}</strong> será finalizado e o comprovante com os resultados ficará disponível para impressão.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 text-xs sm:text-sm">
                  {showSystemAmounts && (
                    <div className="px-4 py-2.5 flex justify-between gap-3 bg-[#F8FAFC] dark:bg-slate-950/60">
                      <span className="font-semibold text-[#334155] dark:text-slate-300">Total vendido no turno</span>
                      <span className="font-mono font-extrabold tabular-nums text-[#0F172A] dark:text-slate-100">
                        {formatBRL(activeTotalSold)}
                      </span>
                    </div>
                  )}
                  <div className="px-4 py-2.5 flex justify-between gap-3">
                    <span className="font-medium text-[#334155] dark:text-slate-400">Dinheiro contado (Gaveta)</span>
                    <span className="font-mono font-bold tabular-nums text-[#0F172A] dark:text-slate-100">
                      {formatBRL(cashVal)}
                    </span>
                  </div>
                  <div className="px-4 py-2.5 flex justify-between gap-3">
                    <span className="font-medium text-[#334155] dark:text-slate-400">PIX conferido</span>
                    <span className="font-mono font-bold tabular-nums text-[#0F172A] dark:text-slate-100">
                      {formatBRL(pixVal)}
                    </span>
                  </div>
                  <div className="px-4 py-2.5 flex justify-between gap-3">
                    <span className="font-medium text-[#334155] dark:text-slate-400">Cartão de Débito</span>
                    <span className="font-mono font-bold tabular-nums text-[#0F172A] dark:text-slate-100">
                      {formatBRL(debitVal)}
                    </span>
                  </div>
                  <div className="px-4 py-2.5 flex justify-between gap-3">
                    <span className="font-medium text-[#334155] dark:text-slate-400">Cartão de Crédito</span>
                    <span className="font-mono font-bold tabular-nums text-[#0F172A] dark:text-slate-100">
                      {formatBRL(creditVal)}
                    </span>
                  </div>
                  <div className="px-4 py-3 flex justify-between gap-3 bg-[#F8FAFC] dark:bg-slate-950/60 font-extrabold">
                    <span className="text-[#0F172A] dark:text-slate-100">Total conferido no fechamento</span>
                    <span className="font-mono tabular-nums text-base text-[#0F172A] dark:text-slate-100">
                      {formatBRL(totalCounted)}
                    </span>
                  </div>
                  {showSystemAmounts && (
                    <div className="px-4 py-2.5 flex justify-between gap-3">
                      <span className="font-semibold text-[#334155] dark:text-slate-300">Diferença apurada</span>
                      <span className={`font-mono font-extrabold tabular-nums ${totalDiffBadge.className}`}>
                        {totalDiffBadge.text}
                      </span>
                    </div>
                  )}
                  {closingNotes.trim() && (
                    <div className="px-4 py-2.5 flex justify-between gap-3">
                      <span className="font-medium text-[#334155] dark:text-slate-400">Observações</span>
                      <span className="font-medium text-[#0F172A] dark:text-slate-200 text-right">
                        {closingNotes.trim()}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}
        </ModalDialog>
      </div>

      {/* Closing Receipt / Print & PDF Modal */}
      <ModalDialog
        open={Boolean(closingReport)}
        onClose={() => setClosingReport(null)}
        size="xl"
        printFullscreen
        icon={<CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />}
        title={
          closingJustCompleted
            ? 'Fechamento de caixa concluído com sucesso'
            : closingReport?.register.closing_breakdown?.blind_count
              ? 'Comprovante · Conferência Cega'
              : 'Comprovante de Fechamento de Caixa'
        }
        subtitle={
          closingReport
            ? `Operador ${closingReport.register.user_name} · Encerrado em ${formatDateTime(closingReport.register.closed_at)}`
            : undefined
        }
        footer={
          closingReport ? (
            <>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir</span>
              </button>
              <button
                type="button"
                onClick={() => downloadCashClosingPdf(company, closingReport)}
                style={{ backgroundColor: company.theme_color }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-white text-xs sm:text-sm font-bold hover:opacity-90 cursor-pointer"
              >
                <FileDown className="w-4 h-4" />
                <span>Salvar em PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setClosingReport(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Fechar
              </button>
            </>
          ) : undefined
        }
      >
        {closingReport && (
          <div className="space-y-4">
            {closingReport.register.closing_breakdown && (() => {
              const bd = closingReport.register.closing_breakdown;
              const overallBadge = formatDiffBadge(bd.total_diff);
              const isExact = Math.abs(Number(bd.total_diff.toFixed(2))) < 0.01;
              const isSurplus = Number(bd.total_diff.toFixed(2)) > 0;
              const items = [
                { key: 'Dinheiro (Gaveta)', data: bd.cash },
                { key: 'PIX', data: bd.pix },
                { key: 'Débito', data: bd.debit },
                { key: 'Crédito', data: bd.credit },
              ];

              return (
                <div
                  className={`p-4 rounded-xl border space-y-3 no-print ${
                    isExact
                      ? 'border-emerald-300 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30'
                      : isSurplus
                        ? 'border-amber-300 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30'
                        : 'border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2">
                      {isExact ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle
                          className={`w-5 h-5 shrink-0 mt-0.5 ${
                            isSurplus ? 'text-amber-700 dark:text-amber-400' : 'text-red-700 dark:text-red-400'
                          }`}
                        />
                      )}
                      <div>
                        <div className="text-sm font-extrabold text-[#0F172A] dark:text-slate-100">
                          {isExact
                            ? 'Caixa fechado sem divergências!'
                            : isSurplus
                              ? `Sobra identificada na conferência: ${overallBadge.text}`
                              : `Quebra identificada na conferência: ${overallBadge.text}`}
                        </div>
                        <div className="text-xs font-medium text-[#334155] dark:text-slate-300">
                          Total esperado: <strong className="font-mono">{formatBRL(bd.total_expected)}</strong> ·
                          Total informado: <strong className="font-mono">{formatBRL(bd.total_counted)}</strong>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {items.map((entry) => {
                      const b = formatDiffBadge(entry.data.diff);
                      return (
                        <div
                          key={entry.key}
                          className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs space-y-0.5"
                        >
                          <div className="font-bold text-[#0F172A] dark:text-slate-100">{entry.key}</div>
                          <div className="font-mono text-[11px] text-[#334155] dark:text-slate-400">
                            Esp: {formatBRL(entry.data.expected)} · Inf: {formatBRL(entry.data.counted)}
                          </div>
                          <div className={`font-mono font-extrabold ${b.className}`}>{b.text}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            <div className="p-4 rounded-lg bg-[#F8FAFC] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs text-[#0F172A] dark:text-slate-100 space-y-3 print:bg-white print:border-slate-300 print:text-black">
              <div className="text-center border-b border-dashed border-slate-300 dark:border-slate-700 pb-3">
                <CompanyReceiptLogo logoUrl={company.logo_url} tradeName={company.trade_name} />
                <div className="font-bold text-sm">{company.trade_name}</div>
                {company.document && <div>CNPJ/CPF: {company.document}</div>}
                {company.address && <div>{company.address}</div>}
                <div className="mt-1.5 font-bold">COMPROVANTE DE FECHAMENTO DE CAIXA</div>
                <div className="mt-0.5 text-xs text-[#334155] dark:text-slate-400 print:text-slate-700">
                  Operador: {closingReport.register.user_name}
                </div>
                <div className="text-xs text-[#334155] dark:text-slate-400 print:text-slate-700">
                  Abertura: {formatDateTime(closingReport.register.opened_at)}
                </div>
                <div className="text-xs text-[#334155] dark:text-slate-400 print:text-slate-700">
                  Fechamento: {formatDateTime(closingReport.register.closed_at)}
                </div>
                {closingReport.register.closing_breakdown?.blind_count && (
                  <div className="text-xs font-bold text-[#0F172A] dark:text-slate-200 print:text-black">
                    Modo: Conferência Cega
                  </div>
                )}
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
                  <span>Vendas em Débito:</span>
                  <span className="tabular-nums">{formatBRL(closingReport.register.total_sales_debit ?? 0)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Vendas em Crédito:</span>
                  <span className="tabular-nums">
                    {formatBRL(
                      closingReport.register.total_sales_credit ?? closingReport.register.total_sales_card ?? 0
                    )}
                  </span>
                </div>
                {(closingReport.register.total_sales_crediario ?? 0) > 0 && (
                  <div className="flex justify-between">
                    <span>Vendas Crediário / Fiado:</span>
                    <span className="tabular-nums">{formatBRL(closingReport.register.total_sales_crediario)}</span>
                  </div>
                )}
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
                    <span className="tabular-nums font-bold">
                      {formatBRL(closingReport.salesSummary.total_amount)}
                    </span>
                  </div>
                )}
              </div>

              {closingReport.register.closing_breakdown ? (
                <div className="space-y-1.5 border-b border-dashed border-slate-300 dark:border-slate-700 pb-3">
                  <div className="font-bold text-xs uppercase tracking-wide">
                    Conferência por Forma de Pagamento
                  </div>
                  {(
                    [
                      ['Dinheiro (Gaveta)', closingReport.register.closing_breakdown.cash],
                      ['PIX', closingReport.register.closing_breakdown.pix],
                      ['Cartão Débito', closingReport.register.closing_breakdown.debit],
                      ['Cartão Crédito', closingReport.register.closing_breakdown.credit],
                    ] as const
                  ).map(([label, item]) => {
                    const badge = formatDiffBadge(item.diff);
                    return (
                      <div key={label} className="text-xs space-y-0.5 py-1 border-b border-dotted border-slate-200 dark:border-slate-800 last:border-none">
                        <div className="flex justify-between font-bold">
                          <span>{label}</span>
                          <span className={`${badge.className} print:text-black`}>{badge.text}</span>
                        </div>
                        <div className="flex justify-between text-[#334155] dark:text-slate-400 print:text-slate-700">
                          <span>Esperado: {formatBRL(item.expected)}</span>
                          <span>Conferido: {formatBRL(item.counted)}</span>
                        </div>
                      </div>
                    );
                  })}
                  <div className="pt-1.5 flex justify-between font-bold text-sm">
                    <span>TOTAL CONFERIDO:</span>
                    <span className="tabular-nums">
                      {formatBRL(closingReport.register.closing_breakdown.total_counted)}
                    </span>
                  </div>
                  <div className="flex justify-between font-bold">
                    <span>DIFERENÇA GERAL:</span>
                    <span
                      className={`tabular-nums ${
                        formatDiffBadge(closingReport.register.closing_breakdown.total_diff).className
                      } print:text-black`}
                    >
                      {formatDiffBadge(closingReport.register.closing_breakdown.total_diff).text}
                    </span>
                  </div>
                </div>
              ) : (
                (() => {
                  const expected = closingReport.register.expected_amount;
                  const counted = closingReport.register.closing_amount ?? expected;
                  const badge = formatDiffBadge(counted - expected);
                  return (
                    <div className="space-y-1.5 border-b border-dashed border-slate-300 dark:border-slate-700 pb-3">
                      <div className="flex justify-between font-bold">
                        <span>SALDO ESPERADO GAVETA:</span>
                        <span className="tabular-nums">{formatBRL(expected)}</span>
                      </div>
                      <div className="flex justify-between font-bold text-sm">
                        <span>VALOR CONFERIDO:</span>
                        <span className="tabular-nums">{formatBRL(counted)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>DIFERENÇA:</span>
                        <span className={`tabular-nums font-bold ${badge.className} print:text-black`}>
                          {badge.text}
                        </span>
                      </div>
                    </div>
                  );
                })()
              )}

              {closingReport.register.notes && (
                <div className="border-b border-dashed border-slate-300 dark:border-slate-700 pb-2 text-xs">
                  <span className="font-bold">Obs.:</span> {closingReport.register.notes}
                </div>
              )}

              {closingReport.movements.length > 0 && (
                <div className="space-y-1 border-b border-dashed border-slate-300 dark:border-slate-700 pb-3">
                  <div className="font-bold text-xs uppercase tracking-wide text-[#334155] dark:text-slate-400 print:text-slate-700">
                    Lançamentos do Turno
                  </div>
                  {closingReport.movements.map((m) => (
                    <div key={m.id} className="flex justify-between gap-2 text-xs">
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

              <div className="pt-4 text-center text-xs text-[#334155] dark:text-slate-400 print:text-slate-700 space-y-2">
                <div className="pt-4 border-t border-slate-400 w-56 mx-auto">
                  Assinatura ({closingReport.register.user_name})
                </div>
                {company.receipt_footer && <div>{company.receipt_footer}</div>}
              </div>
            </div>
          </div>
        )}
      </ModalDialog>
    </>
  );
};
