import { AlertCircle, Maximize2, Minimize2, X } from 'lucide-react';
import React from 'react';
import { useFullscreen } from '../hooks/useFullscreen';

interface FullscreenButtonProps {
  className?: string;
  compactOnMobile?: boolean;
}

export const FullscreenButton: React.FC<FullscreenButtonProps> = ({
  className = '',
  compactOnMobile = true,
}) => {
  const { isFullscreen, isSupported, warning, clearWarning, toggleFullscreen } = useFullscreen();

  const label = isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia';
  const tooltip = !isSupported && !isFullscreen ? 'Tela Cheia (pode exigir abrir em nova aba)' : label;

  return (
    <div className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => void toggleFullscreen()}
        title={tooltip}
        aria-label={label}
        aria-pressed={isFullscreen}
        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-[#334155] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap ${className}`}
      >
        {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
        <span className={compactOnMobile ? 'hidden sm:inline' : ''}>{label}</span>
      </button>

      {warning && (
        <div
          role="status"
          aria-live="polite"
          className="absolute right-0 top-full mt-2 z-50 w-72 p-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-slate-900 shadow-lg text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <span className="flex-1 leading-relaxed">{warning}</span>
          <button
            type="button"
            onClick={clearWarning}
            aria-label="Fechar aviso"
            className="p-0.5 rounded hover:bg-amber-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
