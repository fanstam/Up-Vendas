export const UNLIMITED_PLAN_LIMIT = 999999;

export function isUnlimitedLimit(value: number | null | undefined): boolean {
  return Number(value || 0) >= UNLIMITED_PLAN_LIMIT;
}

export function formatPlanUsersLimit(value: number | null | undefined): string {
  const num = Number(value || 0);
  if (isUnlimitedLimit(num)) {
    return 'Usuários ilimitados';
  }
  if (num === 1) {
    return '1 usuário';
  }
  return `Até ${num.toLocaleString('pt-BR')} usuários`;
}

export function formatPlanProductsLimit(value: number | null | undefined): string {
  const num = Number(value || 0);
  if (isUnlimitedLimit(num)) {
    return 'Produtos/serviços ilimitados';
  }
  return `Até ${num.toLocaleString('pt-BR')} produtos/serviços`;
}

export function formatPlanSalesLimit(value: number | null | undefined): string {
  const num = Number(value || 0);
  if (isUnlimitedLimit(num)) {
    return 'Vendas mensais ilimitadas';
  }
  return `Até ${num.toLocaleString('pt-BR')} vendas/mês`;
}

export function formatCompactLimit(value: number | null | undefined): string {
  const num = Number(value || 0);
  if (isUnlimitedLimit(num)) {
    return 'Ilimitado';
  }
  return num.toLocaleString('pt-BR');
}

export interface LimitStatus {
  used: number;
  max: number;
  isUnlimited: boolean;
  ratio: number;
  percent: number;
  remaining: number;
  isNear: boolean;
  isReached: boolean;
}

export function getLimitStatus(usedRaw: number | null | undefined, maxRaw: number | null | undefined): LimitStatus {
  const used = Math.max(0, Number(usedRaw || 0));
  const max = Math.max(0, Number(maxRaw || 0));
  const isUnlimited = isUnlimitedLimit(max);

  if (isUnlimited || max <= 0) {
    return {
      used,
      max,
      isUnlimited: true,
      ratio: 0,
      percent: 0,
      remaining: Infinity,
      isNear: false,
      isReached: false,
    };
  }

  const ratio = used / max;
  const percent = Math.min(100, Math.round(ratio * 100));
  const remaining = Math.max(0, max - used);
  const isReached = used >= max;
  const isNear = !isReached && (ratio >= 0.8 || (max <= 5 && remaining <= 1));

  return {
    used,
    max,
    isUnlimited: false,
    ratio,
    percent,
    remaining,
    isNear,
    isReached,
  };
}

export function getSubscriptionDaysRemaining(expiresAt: string | null | undefined): number | null {
  if (!expiresAt) return null;
  const parsed = Date.parse(expiresAt);
  if (Number.isNaN(parsed)) return null;
  return Math.ceil((parsed - Date.now()) / 86400_000);
}

