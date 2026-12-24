import { Unlock } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { ApiError, apiFetch, formatBRL } from '../../lib/api';
import type { CashMovement, CashRegister, Company } from '../../types/pos';
import { ModalDialog } from '../ui/ModalDialog';

interface OpenCashRegisterModalProps {
  open: boolean;
  company: Company;
  onClose: () => void;
  onOpened?: (register: CashRegister, openingAmount: number) => void;
  dismissLabel?: string;
  successActionLabel?: string;
  subtitle?: string;
}

const AMOUNT_PRESETS = ['0.00', '100.00', '200.00', '300.00', '500.00'] as const;

export const OpenCashRegisterModal: React.FC<OpenCashRegisterModalProps> = ({
  open,
  company,
  onClose,
  onOpened,
  dismissLabel = 'Cancelar',
  subtitle,
}) => {
  const [openingAmount, setOpeningAmount] = useState('200.00');
  const [openingNotes, setOpeningNotes] = useState('');
  const [openError, setOpenError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    setOpeningAmount('200.00');
    setOpeningNotes('');
    setOpenError('');
    setSubmitting(false);
    submitLockRef.current = false;
  }, [open]);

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
    try {
      const normalizedAmount = Number(parsedAmount.toFixed(2));
      const res = await apiFetch<{ register: CashRegister; movements: CashMovement[] }>(
        '/api/company/cash-register/open',
        {
          method: 'POST',
          body: JSON.stringify({ opening_amount: normalizedAmount, notes: openingNotes.trim() }),
        }
      );
      onOpened?.(res.register, normalizedAmount);
      onClose();
    } catch (err) {
      setOpenError(err instanceof ApiError ? err.message : 'Erro ao abrir caixa.');
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      disableClose={submitting}
      size="md"
      icon={<Unlock className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />}
      title="Abertura de caixa"
      subtitle={subtitle || 'Informe o valor inicial em dinheiro disponível na gaveta (fundo de troco).'}
      footer={
        <>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-semibold text-[#334155] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
          >
            {dismissLabel}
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
      }
    >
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
              {AMOUNT_PRESETS.map((preset) => (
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
    </ModalDialog>
  );
};
