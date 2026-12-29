import { X } from 'lucide-react';
import React, { useEffect } from 'react';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '5xl';

interface ModalDialogProps {
  open: boolean;
  onClose?: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  size?: ModalSize;
  disableClose?: boolean;
  closeOnBackdrop?: boolean;
  printFullscreen?: boolean;
  headerActions?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: 'w-full max-w-sm max-h-[92dvh]',
  md: 'w-full max-w-md max-h-[92dvh]',
  lg: 'w-full max-w-lg max-h-[92dvh]',
  xl: 'w-full max-w-xl max-h-[92dvh]',
  '2xl': 'w-full max-w-2xl max-h-[92dvh]',
  '5xl': 'w-[95vw] max-w-5xl max-h-[90dvh]',
};

export const ModalDialog: React.FC<ModalDialogProps> = ({
  open,
  onClose,
  title,
  subtitle,
  icon,
  size = 'md',
  disableClose = false,
  closeOnBackdrop = true,
  printFullscreen = false,
  headerActions,
  footer,
  children,
}) => {
  useEffect(() => {
    if (!open) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !disableClose && onClose) {
        e.preventDefault();
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, disableClose, onClose]);

  if (!open) return null;

  const backdropPrintCls = printFullscreen
    ? 'print:static print:inset-auto print:block print:p-0 print:bg-transparent print:backdrop-blur-none'
    : '';
  const panelPrintCls = printFullscreen
    ? 'print:max-w-none print:max-h-none print:overflow-visible print:border-none print:rounded-none print:shadow-none print:bg-white print:text-black'
    : '';

  return (
    <div
      role="dialog"
      aria-modal="true"
      className={`fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/60 backdrop-blur-[2px] animate-modal-backdrop ${backdropPrintCls}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && closeOnBackdrop && !disableClose && onClose) {
          onClose();
        }
      }}
    >
      <div
        className={`${SIZE_CLASSES[size]} flex flex-col overflow-hidden rounded-xl border border-slate-300/80 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl animate-modal-panel ${panelPrintCls}`}
      >
        {(title || onClose) && (
          <div
            className={`px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-start justify-between gap-3 shrink-0 ${
              printFullscreen ? 'no-print' : ''
            }`}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              {icon && <div className="shrink-0 mt-0.5">{icon}</div>}
              <div className="min-w-0">
                {title && (
                  <h3 className="font-display text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100 leading-snug">
                    {title}
                  </h3>
                )}
                {subtitle && (
                  <p className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300 mt-0.5 leading-relaxed">
                    {subtitle}
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {headerActions}
              {onClose && (
                <button
                  type="button"
                  disabled={disableClose}
                  onClick={onClose}
                  aria-label="Fechar janela"
                  className="p-1.5 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <X className="w-5 h-5" />
                </button>
              )}
            </div>
          </div>
        )}

        <div
          className={`flex-1 overflow-y-auto px-5 py-4 ${
            printFullscreen ? 'print:p-0 print:overflow-visible' : ''
          }`}
        >
          {children}
        </div>

        {footer && (
          <div
            className={`px-5 py-3.5 border-t border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-950/60 rounded-b-xl flex flex-wrap items-center justify-end gap-2.5 shrink-0 ${
              printFullscreen ? 'no-print' : ''
            }`}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
