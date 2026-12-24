import { CheckCircle2, Unlock } from 'lucide-react';
import React, { useEffect, useRef } from 'react';
import { formatBRL } from '../../lib/api';

interface CashOpenedCelebrationProps {
  open: boolean;
  operatorName: string;
  openingAmount: number;
  isDemo?: boolean;
  durationMs?: number;
  onDismiss: () => void;
}

export const CashOpenedCelebration: React.FC<CashOpenedCelebrationProps> = ({
  open,
  operatorName,
  openingAmount,
  isDemo = false,
  durationMs = 1250,
  onDismiss,
}) => {
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      onDismissRef.current();
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [open, durationMs]);

  if (!open) return null;

  return (
    <div
      className="no-print fixed inset-x-0 top-5 sm:top-7 z-[60] flex justify-center px-4 pointer-events-none"
      aria-live="polite"
      role="status"
    >
      <button
        type="button"
        onClick={onDismiss}
        title="Clique para fechar"
        className="pointer-events-auto animate-cash-open-card group relative w-full max-w-sm overflow-hidden rounded-2xl border border-emerald-300/90 dark:border-emerald-700/80 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shadow-2xl shadow-emerald-950/15 dark:shadow-black/50 px-5 py-4 text-left cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-500"
      >
        <div className="flex items-center gap-4">
          <div className="relative flex h-12 w-12 shrink-0 items-center justify-center">
            <span
              aria-hidden="true"
              className="animate-cash-open-ring absolute inset-0 rounded-full bg-emerald-400/35 dark:bg-emerald-500/30"
            />
            <span className="animate-cash-open-pop relative flex h-12 w-12 items-center justify-center rounded-full bg-emerald-600 text-white shadow-md shadow-emerald-600/30">
              <CheckCircle2 className="h-6 w-6 stroke-[2.5]" />
            </span>
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="font-display text-base sm:text-lg font-extrabold tracking-tight text-[#0F172A] dark:text-slate-50 leading-tight">
                Caixa Aberto!
              </span>
              {isDemo ? (
                <span className="inline-flex items-center rounded bg-emerald-100 dark:bg-emerald-950/80 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  Demo
                </span>
              ) : (
                <Unlock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              )}
            </div>

            <div className="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs">
              <span className="truncate font-semibold text-[#334155] dark:text-slate-300">
                {operatorName || 'Operador'}
              </span>
              <span className="font-mono font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                Troco: {formatBRL(openingAmount)}
              </span>
            </div>
          </div>
        </div>

        <span
          aria-hidden="true"
          className="animate-cash-open-bar absolute inset-x-0 bottom-0 h-1 bg-gradient-to-r from-emerald-500 to-teal-400"
        />
      </button>
    </div>
  );
};
