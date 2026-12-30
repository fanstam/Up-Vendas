import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  FileBarChart2,
  Package,
  ShoppingCart,
  Sparkles,
  Wallet,
} from 'lucide-react';
import React from 'react';
import { formatBRL, formatDateTime } from '../../lib/api';
import { formatCompactLimit, getLimitStatus, UNLIMITED_PLAN_LIMIT } from '../../lib/planLimits';
import type { Company, PlanLimitResource, PlanUsageSummary } from '../../types/pos';
import { CompanyLogo } from '../CompanyLogo';
import { EmptyState } from './EmptyState';
import { OnboardingChecklistCard } from './OnboardingChecklistCard';
import type { CompanyDashboardData } from './OverviewView';

interface SupermarketOverviewViewProps {
  company: Company;
  data: CompanyDashboardData;
  onNavigate: (tab: string) => void;
  planUsage?: PlanUsageSummary | null;
  onOpenUpgrade?: (reason: PlanLimitResource, mode: 'near' | 'reached') => void;
}

function toLocalYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isSaleFromToday(iso: string): boolean {
  if (!iso) return false;
  const now = new Date();
  const todayUtc = now.toISOString().slice(0, 10);
  if (iso.slice(0, 10) === todayUtc) return true;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return false;
  return toLocalYmd(parsed) === toLocalYmd(now);
}

function formatSaleStatus(status: string): { label: string; cls: string } {
  const normalized = (status || '').toLowerCase();
  if (normalized === 'completed') {
    return { label: 'Concluída', cls: 'text-emerald-700 dark:text-emerald-400' };
  }
  if (normalized === 'cancelled' || normalized === 'canceled') {
    return { label: 'Cancelada', cls: 'text-red-700 dark:text-red-400' };
  }
  return { label: status || 'Registrada', cls: 'text-[#334155] dark:text-slate-400' };
}

export const SupermarketOverviewView: React.FC<SupermarketOverviewViewProps> = ({
  company,
  data,
  onNavigate,
  planUsage,
  onOpenUpgrade,
}) => {
  const todayAvgTicket =
    data.kpis.todaySalesCount > 0 ? data.kpis.todayRevenue / data.kpis.todaySalesCount : 0;

  const todaySales = data.recentSales.filter((s) => isSaleFromToday(s.created_at));

  const usersLimit = getLimitStatus(
    planUsage?.users_used ?? 0,
    planUsage?.max_users ?? company.max_users
  );
  const productsLimit = getLimitStatus(
    Math.max(data.kpis.productsCount, planUsage?.products_used ?? 0),
    planUsage?.max_products ?? company.max_products
  );
  const salesLimit = getLimitStatus(
    planUsage?.monthly_sales_used ?? 0,
    planUsage?.max_monthly_sales ?? company.max_monthly_sales ?? UNLIMITED_PLAN_LIMIT
  );

  const quotaAlerts = [
    { key: 'users' as const, label: 'Usuários', status: usersLimit },
    { key: 'products' as const, label: 'Produtos e Serviços', status: productsLimit },
    { key: 'monthly_sales' as const, label: 'Vendas no Mês', status: salesLimit },
  ].filter((item) => !item.status.isUnlimited && (item.status.isReached || item.status.isNear));

  const anyQuotaReached = quotaAlerts.some((item) => item.status.isReached);
  const highestPriorityAlert = quotaAlerts.find((item) => item.status.isReached) || quotaAlerts[0] || null;

  const stockTargetTab = company.features.inventory ? 'inventory' : company.features.products ? 'products' : null;

  return (
    <div className="space-y-6">
      <OnboardingChecklistCard
        company={company}
        productsCount={data.kpis.productsCount}
        totalSalesCount={data.kpis.totalSalesCount}
        hasOpenRegister={Boolean(data.activeRegister)}
        onNavigate={onNavigate}
      />

      {/* Cabeçalho da Loja + Atalhos Rápidos */}
      <div className="p-5 sm:p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <CompanyLogo
              logoUrl={company.logo_url}
              logoInitials={company.logo_initials}
              tradeName={company.trade_name}
              themeColor={company.theme_color}
              size="lg"
            />
            <div className="min-w-0">
              <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#0F172A] dark:text-slate-100 truncate">
                {company.trade_name}
              </h1>
              <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400 mt-0.5">
                Resumo operacional de hoje · Supermercado / Mercadinho
              </p>
            </div>
          </div>

          {company.features.pos && (
            <button
              type="button"
              onClick={() => onNavigate('pos')}
              style={{ backgroundColor: company.theme_color }}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-white text-sm font-bold hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap shadow-xs shrink-0"
            >
              <ShoppingCart className="w-4 h-4" />
              <span>Abrir PDV</span>
            </button>
          )}
        </div>

        {/* Atalhos Rápidos */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:flex sm:flex-wrap gap-2.5">
          {company.features.products && (
            <button
              type="button"
              onClick={() => onNavigate('products')}
              className="inline-flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Package className="w-4 h-4 shrink-0" />
              <span>Produtos</span>
            </button>
          )}
          {company.features.inventory && (
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="inline-flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Boxes className="w-4 h-4 shrink-0" />
              <span>Estoque</span>
            </button>
          )}
          {company.features.cash_register && (
            <button
              type="button"
              onClick={() => onNavigate('cash_register')}
              className="inline-flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Wallet className="w-4 h-4 shrink-0" />
              <span>{data.activeRegister ? 'Gerenciar Caixa' : 'Abrir Caixa'}</span>
            </button>
          )}
          {company.features.reports && (
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="inline-flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileBarChart2 className="w-4 h-4 shrink-0" />
              <span>Vendas e Relatórios</span>
            </button>
          )}
        </div>
      </div>

      {/* Alerta de Limite do Plano (condicional) */}
      {highestPriorityAlert && (
        <div
          className={`p-5 rounded-xl border shadow-xs space-y-4 ${
            anyQuotaReached
              ? 'border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30'
              : 'border-amber-300 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle
                className={`w-5 h-5 shrink-0 mt-0.5 ${
                  anyQuotaReached ? 'text-red-700 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'
                }`}
              />
              <div>
                <h2 className="font-display text-sm sm:text-base font-extrabold text-[#0F172A] dark:text-slate-100">
                  Capacidade do Plano {planUsage?.plan_name || company.plan_name}
                </h2>
                <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-300 mt-0.5">
                  {anyQuotaReached
                    ? 'Um ou mais recursos da sua loja atingiram o teto do plano atual. Faça upgrade para continuar operando sem bloqueios.'
                    : 'Sua loja está se aproximando dos limites do plano atual.'}
                </p>
              </div>
            </div>
            {onOpenUpgrade && (
              <button
                type="button"
                onClick={() => onOpenUpgrade(highestPriorityAlert.key, anyQuotaReached ? 'reached' : 'near')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold whitespace-nowrap self-start sm:self-center cursor-pointer shadow-xs"
              >
                <Sparkles className="w-4 h-4" />
                <span>Fazer Upgrade do Plano</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {quotaAlerts.map((item) => (
              <div
                key={item.key}
                className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#0F172A] dark:text-slate-100">{item.label}</span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      item.status.isReached
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {item.status.used.toLocaleString('pt-BR')} / {formatCompactLimit(item.status.max)}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    style={{ width: `${Math.max(6, item.status.percent)}%` }}
                    className={`h-full rounded-full ${
                      item.status.isReached ? 'bg-red-600' : 'bg-amber-600'
                    }`}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4 Cards Principais de Resumo do Dia */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-xs">
          <div className="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300">
            Faturamento de Hoje
          </div>
          <div className="mt-2 font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
            {formatBRL(data.kpis.todayRevenue)}
          </div>
          <div className="mt-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
            Vendas concluídas no dia
          </div>
        </div>

        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-xs">
          <div className="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300">
            Quantidade de Vendas
          </div>
          <div className="mt-2 font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
            {data.kpis.todaySalesCount}
          </div>
          <div className="mt-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 tabular-nums">
            {data.kpis.todaySalesCount === 1 ? 'venda realizada hoje' : 'vendas realizadas hoje'}
          </div>
        </div>

        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-xs">
          <div className="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300">Ticket Médio</div>
          <div className="mt-2 font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
            {formatBRL(todayAvgTicket)}
          </div>
          <div className="mt-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 tabular-nums">
            {data.kpis.todaySalesCount > 0
              ? 'Média por venda hoje'
              : `Geral acumulado: ${formatBRL(data.kpis.avgTicket)}`}
          </div>
        </div>

        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-xs">
          <div className="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300">Status do Caixa</div>
          <div
            className={`mt-2 font-display text-2xl sm:text-3xl font-extrabold ${
              data.activeRegister
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {data.activeRegister ? 'Aberto' : 'Fechado'}
          </div>
          <div className="mt-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 truncate tabular-nums">
            {data.activeRegister
              ? `Saldo em dinheiro: ${formatBRL(data.activeRegister.expected_amount)} · ${data.activeRegister.user_name}`
              : 'Nenhum turno aberto no momento'}
          </div>
        </div>
      </div>

      {/* Duas Listas Objetivas Lado a Lado no Desktop */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Lista 1: Produtos com Estoque Baixo */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base sm:text-lg font-extrabold text-[#0F172A] dark:text-slate-100">
                Produtos com Estoque Baixo
              </h2>
              <p className="text-xs font-medium text-[#334155] dark:text-slate-400 tabular-nums mt-0.5">
                {data.kpis.lowStockCount} {data.kpis.lowStockCount === 1 ? 'item abaixo do mínimo' : 'itens abaixo do mínimo'}
              </p>
            </div>
            {stockTargetTab && (
              <button
                type="button"
                onClick={() => onNavigate(stockTargetTab)}
                className="text-xs sm:text-sm font-bold hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                style={{ color: company.theme_color }}
              >
                <span>Ver estoque</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {data.lowStockProducts.length === 0 ? (
            <EmptyState
              compact
              icon={Boxes}
              title="Estoque sob controle"
              description={
                data.kpis.productsCount === 0
                  ? 'Cadastre seus produtos com estoque mínimo para receber alertas de reposição.'
                  : 'Todos os produtos estão acima do estoque mínimo configurado.'
              }
              actionLabel={
                data.kpis.productsCount === 0 && company.features.products ? 'Cadastrar produtos' : undefined
              }
              onAction={
                data.kpis.productsCount === 0 && company.features.products
                  ? () => onNavigate('products')
                  : undefined
              }
              accentColor={company.theme_color}
            />
          ) : (
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {data.lowStockProducts.map((product) => {
                const isOut = product.stock_qty <= 0;
                return (
                  <li
                    key={product.id}
                    className="px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-[#F8FAFC] dark:hover:bg-slate-800/40"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[#0F172A] dark:text-slate-100 truncate">
                        {product.name}
                      </div>
                      <div className="mt-0.5 text-xs font-mono font-medium text-[#334155] dark:text-slate-400 tabular-nums">
                        Atual:{' '}
                        <span
                          className={`font-bold ${
                            isOut ? 'text-red-700 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {product.stock_qty} {product.unit}
                        </span>{' '}
                        · Mínimo: {product.min_stock} {product.unit}
                      </div>
                    </div>

                    {stockTargetTab && (
                      <button
                        type="button"
                        onClick={() => onNavigate(stockTargetTab)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Repor
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Lista 2: Últimas Vendas do Dia */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base sm:text-lg font-extrabold text-[#0F172A] dark:text-slate-100">
                Últimas Vendas do Dia
              </h2>
              <p className="text-xs font-medium text-[#334155] dark:text-slate-400 tabular-nums mt-0.5">
                {todaySales.length > 0
                  ? `${todaySales.length} registro(s) recentes de hoje`
                  : 'Movimentação registrada hoje'}
              </p>
            </div>
            {company.features.reports && (
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="text-xs sm:text-sm font-bold hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                style={{ color: company.theme_color }}
              >
                <span>Ver vendas</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {todaySales.length === 0 ? (
            <EmptyState
              compact
              icon={ShoppingCart}
              title="Nenhuma venda registrada hoje"
              description="Abra o caixa e finalize a primeira venda do dia para acompanhar o resumo aqui."
              actionLabel={company.features.pos ? 'Ir para o PDV' : undefined}
              onAction={company.features.pos ? () => onNavigate('pos') : undefined}
              accentColor={company.theme_color}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800/60 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    <th className="py-3 px-6">Pedido</th>
                    <th className="py-3 px-4">Horário</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-6 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-sm">
                  {todaySales.map((sale) => {
                    const statusMeta = formatSaleStatus(sale.status);
                    return (
                      <tr key={sale.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-6 font-mono text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                          #{sale.sale_number}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs font-medium text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                          {formatDateTime(sale.created_at)}
                        </td>
                        <td className={`py-3 px-4 text-xs font-bold whitespace-nowrap ${statusMeta.cls}`}>
                          {statusMeta.label}
                        </td>
                        <td className="py-3 px-6 text-right font-mono tabular-nums font-extrabold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {formatBRL(sale.total)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
