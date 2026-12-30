import React from 'react';

interface TableSkeletonProps {
  rows?: number;
  columns?: number;
  showHeader?: boolean;
}

export const TableSkeleton: React.FC<TableSkeletonProps> = ({
  rows = 6,
  columns = 5,
  showHeader = true,
}) => (
  <div className="bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden animate-pulse">
    {showHeader && (
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 flex items-center gap-3">
        {Array.from({ length: Math.min(columns, 5) }).map((_, i) => (
          <div
            key={i}
            className="h-3 rounded bg-slate-200 dark:bg-slate-700"
            style={{ width: i === 0 ? '26%' : '14%' }}
          />
        ))}
      </div>
    )}
    <div className="divide-y divide-slate-200 dark:divide-slate-700/70">
      {Array.from({ length: rows }).map((_, rIdx) => (
        <div key={rIdx} className="px-4 py-3.5 flex items-center gap-3">
          {Array.from({ length: columns }).map((_, cIdx) => (
            <div
              key={cIdx}
              className={`h-4 rounded bg-slate-200/85 dark:bg-slate-700/70 ${
                cIdx === 0 ? 'flex-[2]' : 'flex-1'
              }`}
            />
          ))}
        </div>
      ))}
    </div>
  </div>
);

export const CardsSkeleton: React.FC<{ count?: number; columnsClass?: string }> = ({
  count = 4,
  columnsClass = 'grid-cols-2 lg:grid-cols-4',
}) => (
  <div className={`grid ${columnsClass} gap-3 animate-pulse`}>
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-2.5"
      >
        <div className="h-3 w-24 rounded bg-slate-200 dark:bg-slate-700" />
        <div className="h-7 w-28 rounded bg-slate-300/80 dark:bg-slate-600/80" />
        <div className="h-2.5 w-16 rounded bg-slate-200/70 dark:bg-slate-700/60" />
      </div>
    ))}
  </div>
);

export const PosWorkspaceSkeleton: React.FC = () => (
  <div className="min-h-screen bg-[#f0f4f8] dark:bg-slate-950 p-3 space-y-3 animate-pulse">
    <div className="h-14 rounded-xl bg-[#071E2E]/85 dark:bg-slate-800" />
    <div className="h-12 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700" />
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
      <div className="lg:col-span-2 h-64 lg:h-[60vh] rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700" />
      <div className="lg:col-span-5 h-72 lg:h-[60vh] rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700" />
      <div className="lg:col-span-5 h-72 lg:h-[60vh] rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700" />
    </div>
    <div className="h-16 rounded-xl bg-[#071E2E]/85 dark:bg-slate-800" />
  </div>
);

export const TableRowsSkeleton: React.FC<{ rows?: number; columns?: number }> = ({
  rows = 5,
  columns = 5,
}) => (
  <>
    {Array.from({ length: rows }).map((_, rIdx) => (
      <tr key={rIdx} className="animate-pulse">
        {Array.from({ length: columns }).map((__, cIdx) => (
          <td key={cIdx} className="py-3.5 px-4">
            <div
              className={`h-4 rounded bg-slate-200/85 dark:bg-slate-700/70 ${
                cIdx === columns - 1 ? 'w-16 ml-auto' : cIdx === 0 ? 'w-32' : 'w-20'
              }`}
            />
          </td>
        ))}
      </tr>
    ))}
  </>
);

export const OverviewSkeleton: React.FC = () => (
  <div className="space-y-6 animate-pulse">
    <div className="p-5 sm:p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="flex items-center gap-3.5">
        <div className="w-12 h-12 rounded-xl bg-slate-200 dark:bg-slate-700 shrink-0" />
        <div className="space-y-2">
          <div className="h-6 w-48 rounded bg-slate-200 dark:bg-slate-700" />
          <div className="h-4 w-64 max-w-[60vw] rounded bg-slate-200/70 dark:bg-slate-800" />
        </div>
      </div>
      <div className="flex items-center gap-2.5">
        <div className="h-10 w-32 rounded-lg bg-slate-200 dark:bg-slate-700" />
        <div className="h-10 w-40 rounded-lg bg-slate-300/80 dark:bg-slate-600/80" />
      </div>
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      {[1, 2, 3, 4].map((i) => (
        <div
          key={i}
          className="h-28 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2.5"
        >
          <div className="h-3.5 w-24 rounded bg-slate-200 dark:bg-slate-700" />
          <div className="h-7 w-28 rounded bg-slate-300/80 dark:bg-slate-600/80" />
          <div className="h-3 w-20 rounded bg-slate-200/70 dark:bg-slate-800" />
        </div>
      ))}
    </div>
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
      <div className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
    </div>
  </div>
);
