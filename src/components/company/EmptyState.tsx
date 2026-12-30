import React from 'react';
import type { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  icon?: LucideIcon | React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondaryAction?: () => void;
  accentColor?: string;
  compact?: boolean;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondaryAction,
  accentColor,
  compact = false,
}) => {
  const renderedIcon =
    icon && (typeof icon === 'function' || (typeof icon === 'object' && 'render' in icon))
      ? React.createElement(icon as LucideIcon, { className: 'w-5 h-5' })
      : (icon as React.ReactNode);

  return (
    <div
      className={`flex flex-col items-center justify-center text-center mx-auto max-w-md ${
        compact ? 'py-6 px-4 gap-2' : 'py-10 px-4 gap-3'
      }`}
    >
      {renderedIcon && (
        <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center">
          {renderedIcon}
        </div>
      )}
      <div className="space-y-1">
        <div className="font-display text-sm sm:text-base font-bold text-[#0F172A] dark:text-slate-100">
          {title}
        </div>
        <p className="text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-400 leading-relaxed">
          {description}
        </p>
      </div>
      {((actionLabel && onAction) || (secondaryLabel && onSecondaryAction)) && (
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          {actionLabel && onAction && (
            <button
              type="button"
              onClick={onAction}
              style={accentColor ? { backgroundColor: accentColor } : undefined}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2563EB] hover:opacity-90 text-white text-xs sm:text-sm font-bold transition-opacity cursor-pointer shadow-xs"
            >
              <span>{actionLabel}</span>
            </button>
          )}
          {secondaryLabel && onSecondaryAction && (
            <button
              type="button"
              onClick={onSecondaryAction}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {secondaryLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
