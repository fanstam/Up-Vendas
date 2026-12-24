import { ArrowLeft, Moon, RotateCcw, Sparkles, Sun } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import {
  createDemoClassicPreset,
  DEMO_CLASSIC_SEGMENT_TABS,
  type DemoClassicSegment,
} from '../data/demoClassicPosPresets';
import { CashOpenedCelebration } from './company/CashOpenedCelebration';
import { SupermarketPosView } from './company/SupermarketPosView';

interface DemoPosScreenProps {
  darkMode: boolean;
  onToggleTheme: () => void;
  onExitDemo: () => void;
  onStartFreeTrial: () => void;
}

export const DemoPosScreen: React.FC<DemoPosScreenProps> = ({
  darkMode,
  onToggleTheme,
  onExitDemo,
  onStartFreeTrial,
}) => {
  const [segment, setSegment] = useState<DemoClassicSegment>('supermercado');
  const [resetVersion, setResetVersion] = useState(0);
  const [showOpenCelebration, setShowOpenCelebration] = useState(true);
  const [celebrationKey, setCelebrationKey] = useState(0);

  const preset = useMemo(() => createDemoClassicPreset(segment), [segment, resetVersion]);

  const handleResetDemo = () => {
    setResetVersion((v) => v + 1);
    setCelebrationKey((k) => k + 1);
    setShowOpenCelebration(true);
  };

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden print:h-auto print:overflow-visible flex flex-col bg-[#E6ECF2] dark:bg-slate-950 text-[#0F172A] dark:text-slate-100">
      {/* Compact Demo Control Bar: Segment Switcher + Reset + Trial CTA */}
      <div className="no-print shrink-0 border-b border-emerald-300/70 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/70 px-3 sm:px-5 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <img
              src="/logo.jpg"
              alt="Up Vendas"
              className="w-7 h-7 rounded-md object-cover border border-emerald-200 dark:border-emerald-800 shrink-0"
            />
            <button
              type="button"
              onClick={onExitDemo}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 text-xs font-bold text-[#0F172A] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Voltar</span>
            </button>

            <span className="hidden xl:inline-block text-xs font-extrabold text-emerald-900 dark:text-emerald-200 uppercase tracking-wide">
              Demo Local:
            </span>

            <div className="flex flex-wrap items-center gap-1 p-0.5 rounded-lg bg-white/80 dark:bg-slate-900/90 border border-emerald-200 dark:border-emerald-800/80">
              {DEMO_CLASSIC_SEGMENT_TABS.map((tab) => {
                const active = segment === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSegment(tab.id)}
                    className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-[#334155] dark:text-slate-300 hover:bg-emerald-100/70 dark:hover:bg-slate-800'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleResetDemo}
              title="Restaurar estoque inicial, limpar carrinho e reabrir caixa demo"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 text-xs font-bold text-[#0F172A] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Resetar demo</span>
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={darkMode ? 'Ativar tema claro' : 'Ativar tema escuro'}
              className="p-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 text-[#334155] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onStartFreeTrial}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold transition-colors whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Escolher Plano</span>
            </button>
          </div>
        </div>
      </div>

      {/* Full Classic POS running 100% in local mock memory */}
      <SupermarketPosView
        key={`${preset.segment}-${resetVersion}`}
        company={preset.company}
        user={preset.user}
        visibleMenu={[]}
        darkMode={darkMode}
        onToggleTheme={onToggleTheme}
        onNavigate={() => {}}
        demoConfig={{
          categories: preset.categories,
          products: preset.products,
          customers: preset.customers,
          openRegister: preset.openRegister,
          onExitDemo,
          onStartFreeTrial,
        }}
      />
      <CashOpenedCelebration
        key={celebrationKey}
        open={showOpenCelebration}
        operatorName={preset.openRegister.user_name}
        openingAmount={preset.openRegister.opening_amount}
        isDemo
        onDismiss={() => setShowOpenCelebration(false)}
      />
    </div>
  );
};
