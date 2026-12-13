import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Loader2,
  Package,
  ShoppingCart,
  Sparkles,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ApiError, apiFetch, formatBRL } from '../../lib/api';
import {
  formatCompactLimit,
  formatPlanProductsLimit,
  formatPlanSalesLimit,
  formatPlanUsersLimit,
  getLimitStatus,
} from '../../lib/planLimits';
import type {
  Company,
  Plan,
  PlanLimitResource,
  PlanUsageSummary,
  SubscriptionInvoice,
} from '../../types/pos';

export interface PlanUpgradeModalProps {
  open: boolean;
  reason: PlanLimitResource;
  mode: 'near' | 'reached';
  company: Company;
  usage: PlanUsageSummary | null;
  plans: Plan[];
  canManageSubscription: boolean;
  onClose: () => void;
  onGoToSubscription: () => void;
}

const RESOURCE_META: Record<
  PlanLimitResource,
  {
    label: string;
    nounPlural: string;
    icon: React.ReactNode;
    nearTitle: string;
    reachedTitle: string;
    nearDescription: (used: number, max: number, planName: string) => string;
    reachedDescription: (used: number, max: number, planName: string) => string;
  }
> = {
  users: {
    label: 'Usuários / Equipe',
    nounPlural: 'usuários',
    icon: <Users className="w-5 h-5" />,
    nearTitle: 'Sua equipe está quase no limite do plano',
    reachedTitle: 'Limite de usuários do plano atingido',
    nearDescription: (used, max, planName) =>
      `Você já utiliza ${used} de ${max} ${max === 1 ? 'usuário' : 'usuários'} disponíveis no plano ${planName}. Faça upgrade antes de precisar cadastrar novos operadores ou gerentes.`,
    reachedDescription: (used, max, planName) =>
      `Sua loja atingiu ${used} de ${max} ${max === 1 ? 'usuário' : 'usuários'} incluídos no plano ${planName}. Evolua seu plano para liberar mais logins simultâneos para sua equipe.`,
  },
  products: {
    label: 'Produtos e Serviços',
    nounPlural: 'itens no catálogo',
    icon: <Package className="w-5 h-5" />,
    nearTitle: 'Catálogo chegando ao limite do plano',
    reachedTitle: 'Limite de produtos/serviços atingido',
    nearDescription: (used, max, planName) =>
      `Você já cadastrou ${used.toLocaleString('pt-BR')} de ${max.toLocaleString('pt-BR')} produtos/serviços no plano ${planName}. Garanta mais espaço antes de travar novos cadastros.`,
    reachedDescription: (used, max, planName) =>
      `Seu catálogo atingiu o limite de ${max.toLocaleString('pt-BR')} produtos/serviços (${used.toLocaleString('pt-BR')} cadastrados) do plano ${planName}. Faça upgrade para continuar cadastrando sem interrupções.`,
  },
  monthly_sales: {
    label: 'Vendas Mensais',
    nounPlural: 'vendas neste mês',
    icon: <ShoppingCart className="w-5 h-5" />,
    nearTitle: 'Volume de vendas perto do limite mensal',
    reachedTitle: 'Limite mensal de vendas atingido',
    nearDescription: (used, max, planName) =>
      `Sua loja já registrou ${used.toLocaleString('pt-BR')} de ${max.toLocaleString('pt-BR')} vendas neste mês no plano ${planName}. Faça upgrade agora para não interromper o caixa.`,
    reachedDescription: (used, max, planName) =>
      `Parabéns pelo movimento! Sua loja atingiu ${used.toLocaleString('pt-BR')} de ${max.toLocaleString('pt-BR')} vendas/mês do plano ${planName}. Atualize seu plano para liberar vendas imediatas.`,
  },
};

export const PlanUpgradeModal: React.FC<PlanUpgradeModalProps> = ({
  open,
  reason,
  mode,
  company,
  usage,
  plans,
  canManageSubscription,
  onClose,
  onGoToSubscription,
}) => {
  const [loadingPlanId, setLoadingPlanId] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState('');

  const meta = RESOURCE_META[reason];
  const planName = usage?.plan_name || company.plan_name || 'Atual';

  const currentMetric = useMemo(() => {
    if (reason === 'users') {
      return getLimitStatus(usage?.users_used ?? 0, usage?.max_users ?? company.max_users);
    }
    if (reason === 'products') {
      return getLimitStatus(usage?.products_used ?? 0, usage?.max_products ?? company.max_products);
    }
    return getLimitStatus(usage?.monthly_sales_used ?? 0, usage?.max_monthly_sales ?? company.max_monthly_sales ?? 500);
  }, [reason, usage, company.max_users, company.max_products, company.max_monthly_sales]);

  const currentPlan = useMemo(
    () => plans.find((p) => p.id === company.plan_id) || null,
    [plans, company.plan_id]
  );

  const recommendedPlans = useMemo(() => {
    const sorted = [...plans].sort((a, b) => a.price_monthly - b.price_monthly);
    const higher = sorted.filter((p) => {
      if (p.id === company.plan_id) return false;
      if (!currentPlan) return true;
      if (reason === 'users') return p.max_users > (usage?.max_users ?? company.max_users);
      if (reason === 'products') return p.max_products > (usage?.max_products ?? company.max_products);
      return p.max_monthly_sales > (usage?.max_monthly_sales ?? currentPlan.max_monthly_sales);
    });
    if (higher.length > 0) return higher;
    return sorted.filter((p) => p.id !== company.plan_id);
  }, [plans, company.plan_id, company.max_users, company.max_products, currentPlan, reason, usage]);

  if (!open) return null;

  async function handleStartUpgrade(plan: Plan) {
    if (loadingPlanId) return;
    setCheckoutError('');
    setLoadingPlanId(plan.id);
    try {
      const res = await apiFetch<{
        checkoutUrl?: string | null;
        init_point?: string | null;
        invoice?: SubscriptionInvoice;
      }>('/api/mercadopago/create-checkout', {
        method: 'POST',
        body: JSON.stringify({
          companyId: company.id,
          planId: plan.id,
          billingType: 'checkout',
          operationType: 'upgrade',
        }),
      });

      const rawUrl = res.checkoutUrl || res.init_point || res.invoice?.checkout_url || '';
      let validUrl = '';
      try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          validUrl = parsed.toString();
        }
      } catch {
        validUrl = '';
      }
      if (!validUrl) {
        throw new Error('O Mercado Pago não retornou o link de checkout. Tente novamente.');
      }

      window.location.href = validUrl;
    } catch (err) {
      setLoadingPlanId(null);
      setCheckoutError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Não foi possível abrir o checkout de upgrade no Mercado Pago agora.'
      );
    }
  }

  const isReached = mode === 'reached' || currentMetric.isReached;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 no-print">
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-2xl space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-start gap-3.5">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                isReached
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
              }`}
            >
              {isReached ? <AlertTriangle className="w-5 h-5" /> : <TrendingUp className="w-5 h-5" />}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-bold border ${
                    isReached
                      ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800'
                      : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                  }`}
                >
                  {isReached ? 'Limite do Plano Atingido' : 'Sua loja está crescendo'}
                </span>
                <span className="text-xs font-bold text-[#334155] dark:text-slate-400">
                  Plano atual: <strong className="text-[#0F172A] dark:text-slate-100">{planName}</strong>
                </span>
              </div>
              <h2 className="font-display text-lg sm:text-xl font-extrabold text-[#0F172A] dark:text-slate-100 mt-1.5">
                {isReached ? meta.reachedTitle : meta.nearTitle}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-1.5 rounded-lg text-[#334155] hover:text-[#0F172A] dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Friendly explanation + progress meter */}
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950 space-y-3">
          <div className="flex items-start gap-2.5 text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-300 leading-relaxed">
            <span className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5">{meta.icon}</span>
            <p>
              {isReached
                ? meta.reachedDescription(currentMetric.used, currentMetric.max, planName)
                : meta.nearDescription(currentMetric.used, currentMetric.max, planName)}
            </p>
          </div>

          {!currentMetric.isUnlimited && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold tabular-nums">
                <span className="text-[#0F172A] dark:text-slate-200">{meta.label}</span>
                <span
                  className={
                    isReached
                      ? 'text-red-700 dark:text-red-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }
                >
                  {currentMetric.used.toLocaleString('pt-BR')} / {formatCompactLimit(currentMetric.max)} ({currentMetric.percent}%)
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  style={{ width: `${Math.max(4, currentMetric.percent)}%` }}
                  className={`h-full rounded-full transition-all ${
                    isReached ? 'bg-red-600' : 'bg-amber-500'
                  }`}
                />
              </div>
            </div>
          )}
        </div>

        {checkoutError && (
          <div className="p-3.5 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs sm:text-sm font-medium text-red-800 dark:text-red-300">
            {checkoutError}
          </div>
        )}

        {/* Upgrade Options */}
        {!canManageSubscription ? (
          <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-xs sm:text-sm font-medium text-amber-900 dark:text-amber-200">
            Seu usuário atual não possui permissão financeira para alterar a assinatura. Solicite ao{' '}
            <strong>proprietário ou gerente</strong> da loja para fazer o upgrade em{' '}
            <strong>Assinatura e Planos</strong>.
          </div>
        ) : recommendedPlans.length > 0 ? (
          <div className="space-y-3">
            <div className="text-xs sm:text-sm font-extrabold text-[#0F172A] dark:text-slate-100">
              Escolha um plano superior para liberar sua operação imediatamente:
            </div>
            <div className={`grid grid-cols-1 ${recommendedPlans.length > 1 ? 'sm:grid-cols-2' : ''} gap-4`}>
              {recommendedPlans.map((plan, idx) => {
                const isBestNext = idx === 0;
                const isBusy = loadingPlanId === plan.id;
                return (
                  <div
                    key={plan.id}
                    className={`p-5 rounded-xl border flex flex-col justify-between bg-white dark:bg-slate-900 shadow-xs ${
                      isBestNext
                        ? 'border-emerald-600 dark:border-emerald-500 ring-1 ring-emerald-600/20'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-display text-base sm:text-lg font-extrabold text-[#0F172A] dark:text-slate-100">
                          {plan.name}
                        </h3>
                        {isBestNext && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                            <Sparkles className="w-3 h-3" />
                            Recomendado
                          </span>
                        )}
                      </div>

                      <div className="mt-2 font-display text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {formatBRL(plan.price_monthly)}
                        <span className="text-xs font-semibold text-[#334155] dark:text-slate-400"> / 30 dias</span>
                      </div>

                      <ul className="mt-4 space-y-2 text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-300">
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span>{formatPlanUsersLimit(plan.max_users)}</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span>{formatPlanProductsLimit(plan.max_products)}</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span>{formatPlanSalesLimit(plan.max_monthly_sales)}</span>
                        </li>
                      </ul>
                    </div>

                    <button
                      type="button"
                      disabled={Boolean(loadingPlanId)}
                      onClick={() => void handleStartUpgrade(plan)}
                      className="mt-5 w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      {isBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CreditCard className="w-4 h-4" />
                      )}
                      <span>{isBusy ? 'Abrindo Mercado Pago...' : `Fazer Upgrade para ${plan.name}`}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
          {canManageSubscription ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onGoToSubscription();
              }}
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              <span>Ver detalhes completos em Assinatura e Planos</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <span />
          )}

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {isReached ? 'Entendi' : 'Continuar por enquanto'}
          </button>
        </div>
      </div>
    </div>
  );
};
