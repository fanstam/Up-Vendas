import {
  ArrowRight,
  CheckCircle2,
  Circle,
  Package,
  ShoppingCart,
  Store,
  Wallet,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Company } from '../../types/pos';

interface OnboardingChecklistCardProps {
  company: Company;
  productsCount: number;
  totalSalesCount: number;
  hasOpenRegister: boolean;
  onNavigate: (viewId: string) => void;
}

export function getOnboardingDismissKey(companyId: string): string {
  return `upvendas_onboarding_dismissed_${companyId}`;
}

export const OnboardingChecklistCard: React.FC<OnboardingChecklistCardProps> = ({
  company,
  productsCount,
  totalSalesCount,
  hasOpenRegister,
  onNavigate,
}) => {
  const storageKey = getOnboardingDismissKey(company.id);
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(storageKey) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(storageKey) === '1');
    } catch {
      setDismissed(false);
    }
  }, [storageKey]);

  const hasSalesAlready = totalSalesCount > 0;
  const shouldShow = !dismissed && (productsCount === 0 || !hasSalesAlready);

  if (!shouldShow) return null;

  const storeDataDone = Boolean(
    company.logo_url?.trim() &&
      company.phone?.trim() &&
      company.niche_settings?.pix_key?.trim()
  );
  const productsDone = productsCount > 0;
  const registerDone = hasOpenRegister || hasSalesAlready;
  const firstSaleDone = hasSalesAlready;

  const steps = [
    {
      id: 'store',
      title: 'Completar dados da loja',
      description: 'Adicione sua logo, telefone/WhatsApp e chave Pix.',
      done: storeDataDone,
      cta: 'Ir para Personalização',
      target: 'settings',
      icon: Store,
    },
    {
      id: 'product',
      title: 'Cadastrar o primeiro produto',
      description: 'Cadastre manualmente ou importe sua planilha CSV.',
      done: productsDone,
      cta: 'Ir para Produtos',
      target: 'products',
      icon: Package,
    },
    {
      id: 'register',
      title: 'Abrir o caixa',
      description: 'Informe o saldo inicial para iniciar o turno.',
      done: registerDone,
      cta: 'Abrir Caixa',
      target: 'cash_register',
      icon: Wallet,
    },
    {
      id: 'sale',
      title: 'Fazer a primeira venda',
      description: 'Registre uma venda no PDV e teste o comprovante.',
      done: firstSaleDone,
      cta: 'Abrir PDV',
      target: 'pos',
      icon: ShoppingCart,
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  const progressPercent = Math.round((completedCount / steps.length) * 100);

  function handleDismiss() {
    setDismissed(true);
    try {
      localStorage.setItem(storageKey, '1');
    } catch {
      // ignore storage quota errors
    }
  }

  return (
    <div className="bg-white dark:bg-slate-800/90 border border-blue-200 dark:border-blue-800/70 rounded-xl shadow-sm overflow-hidden">
      <div className="bg-gradient-to-r from-[#0B1F4D] to-[#2563EB] text-white px-5 py-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-display text-base sm:text-lg font-extrabold tracking-tight">
              Comece por aqui
            </h3>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white/15 border border-white/25 tabular-nums">
              {completedCount}/{steps.length} concluídos
            </span>
          </div>
          <p className="text-xs sm:text-sm text-blue-100 mt-0.5">
            Siga estes passos rápidos para deixar sua loja pronta para vender.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDismiss}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-blue-100 hover:text-white hover:bg-white/15 transition-colors cursor-pointer shrink-0"
        >
          Agora não
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Progress Bar */}
      <div className="px-5 pt-3.5 pb-1">
        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
          <span>Progresso inicial</span>
          <span className="tabular-nums text-emerald-700 dark:text-emerald-400 font-bold">
            {progressPercent}%
          </span>
        </div>
        <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      {/* Steps */}
      <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-3">
        {steps.map((step) => {
          const Icon = step.icon;
          return (
            <div
              key={step.id}
              className={`rounded-lg border p-3.5 flex items-start gap-3 transition-colors ${
                step.done
                  ? 'border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/60 dark:bg-emerald-950/20'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50'
              }`}
            >
              <div className="shrink-0 mt-0.5">
                {step.done ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Circle className="w-5 h-5 text-slate-400 dark:text-slate-500" />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <Icon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      step.done
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-[#2563EB] dark:text-blue-400'
                    }`}
                  />
                  <span
                    className={`text-sm font-bold leading-snug ${
                      step.done
                        ? 'text-emerald-800 dark:text-emerald-300 line-through decoration-emerald-500/60'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {step.title}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                  {step.description}
                </p>

                {!step.done && (
                  <button
                    type="button"
                    onClick={() => onNavigate(step.target)}
                    className="mt-2 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-[#2563EB] hover:bg-blue-700 text-white transition-colors cursor-pointer"
                  >
                    {step.cta}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
