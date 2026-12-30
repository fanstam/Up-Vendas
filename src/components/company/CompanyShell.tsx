import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Boxes,
  CalendarClock,
  CheckCircle2,
  CloudUpload,
  CreditCard,
  Layers,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Moon,
  Package,
  RefreshCw,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Sun,
  Truck,
  UserCheck,
  Users,
  Wallet,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useOfflineSalesSync } from '../../hooks/useOfflineSalesSync';
import { ApiError, apiFetch, formatDate } from '../../lib/api';
import { getSubscriptionDaysRemaining } from '../../lib/planLimits';
import {
  type AuthSession,
  type CashRegister,
  type Company,
  type CompanyPlanOrder,
  type MpReturnContext,
  type Plan,
  type PlanLimitResource,
  type PlanUsageSummary,
  SEGMENT_LABELS,
} from '../../types/pos';
import { CompanyLogo } from '../CompanyLogo';
import { FullscreenButton } from '../FullscreenButton';
import { PWAInstallButton } from '../PWAInstallButton';
import { CashOpenedCelebration } from './CashOpenedCelebration';
import { CashRegisterView } from './CashRegisterView';
import { CompanyPlanPixModal, type CompanySubscriptionUpdatePayload } from './CompanyPlanPixModal';
import { CustomersSuppliersView } from './CustomersSuppliersView';
import { EmployeesView } from './EmployeesView';
import { InventoryView } from './InventoryView';
import { OpenCashRegisterModal } from './OpenCashRegisterModal';
import { OverviewView } from './OverviewView';
import { PlanUpgradeModal } from './PlanUpgradeModal';
import { ProductsView } from './ProductsView';
import { ReportsSalesView } from './ReportsSalesView';
import { SettingsView } from './SettingsView';
import { SubscriptionView } from './SubscriptionView';
import { SupermarketPosView } from './SupermarketPosView';

interface CompanyShellProps {
  session: AuthSession;
  darkMode: boolean;
  onToggleTheme: () => void;
  onLogout: () => void;
  onReturnToMaster?: () => void;
  onCompanyUpdated: (company: Company) => void;
  initialTab?: string;
  mpReturn?: MpReturnContext | null;
  onClearMpReturn?: () => void;
}

const TAB_ICONS: Record<string, React.ReactNode> = {
  dashboard: <LayoutDashboard className="w-4 h-4" />,
  pos: <ShoppingCart className="w-4 h-4" />,
  products: <Package className="w-4 h-4" />,
  inventory: <Boxes className="w-4 h-4" />,
  cash_register: <Wallet className="w-4 h-4" />,
  customers: <Users className="w-4 h-4" />,
  suppliers: <Truck className="w-4 h-4" />,
  reports: <BarChart3 className="w-4 h-4" />,
  employees: <UserCheck className="w-4 h-4" />,
  subscription: <CreditCard className="w-4 h-4" />,
  settings: <Settings className="w-4 h-4" />,
};

export const CompanyShell: React.FC<CompanyShellProps> = ({
  session,
  darkMode,
  onToggleTheme,
  onLogout,
  onReturnToMaster,
  onCompanyUpdated,
  initialTab,
  mpReturn,
  onClearMpReturn,
}) => {
  const company = session.company!;
  const user = session.user!;

  const {
    isOnline,
    pendingCount,
    syncing,
    syncMessage,
    syncError,
    dismissMessage,
    runSync,
  } = useOfflineSalesSync(company.id);

  const canManageSubscription = useMemo(() => {
    return (
      Boolean(session.impersonating) ||
      user.role === 'owner' ||
      user.role === 'manager' ||
      Boolean(user.permissions.settings)
    );
  }, [session.impersonating, user.role, user.permissions.settings]);

  const visibleMenu = useMemo(() => {
    const features = company.features;
    const perms = user.permissions;
    const isAdminOrImpersonating = Boolean(session.impersonating) || user.role === 'owner';
    const baseSidebar = [...company.sidebar_order];
    if (!baseSidebar.some((item) => item.id === 'subscription')) {
      const settingsIdx = baseSidebar.findIndex((item) => item.id === 'settings');
      const subItem = { id: 'subscription', label: 'Assinatura e Planos', visible: true };
      if (settingsIdx >= 0) {
        baseSidebar.splice(settingsIdx, 0, subItem);
      } else {
        baseSidebar.push(subItem);
      }
    }

    return baseSidebar.filter((item) => {
      if (!item.visible) return false;
      if (item.id === 'dashboard') return true;
      if (item.id === 'pos') return features.pos && (isAdminOrImpersonating || perms.pos);
      if (item.id === 'products') return features.products && (isAdminOrImpersonating || perms.products);
      if (item.id === 'inventory') return features.inventory && (isAdminOrImpersonating || perms.inventory);
      if (item.id === 'cash_register') return features.cash_register && (isAdminOrImpersonating || perms.cash_register);
      if (item.id === 'customers') return features.customers && (isAdminOrImpersonating || perms.customers);
      if (item.id === 'suppliers') return features.suppliers && (isAdminOrImpersonating || perms.suppliers);
      if (item.id === 'reports') return features.reports && (isAdminOrImpersonating || perms.reports);
      if (item.id === 'employees') return features.employees && (isAdminOrImpersonating || perms.employees);
      if (item.id === 'subscription') {
        return canManageSubscription;
      }
      if (item.id === 'settings') return features.custom_branding && (isAdminOrImpersonating || perms.settings);
      return true;
    });
  }, [company, user, session.impersonating, canManageSubscription]);

  const entryStorageKey = `upvendas_company_entry:${company.id}:${user.id}`;
  const [welcomeVisible, setWelcomeVisible] = useState<boolean>(() => {
    if (session.impersonating || mpReturn || typeof window === 'undefined') return false;
    try {
      return window.sessionStorage.getItem(entryStorageKey) === 'welcome';
    } catch {
      return false;
    }
  });
  const [enteringWorkspace, setEnteringWorkspace] = useState(false);
  const [enteringTarget, setEnteringTarget] = useState<string | null>(null);
  const [pendingEntryTab, setPendingEntryTab] = useState<string | null>(null);
  const [autoOpenCashModal, setAutoOpenCashModal] = useState(false);
  const [cashRegisterVersion, setCashRegisterVersion] = useState(0);
  const [cashOpenCelebration, setCashOpenCelebration] = useState<{
    operatorName: string;
    openingAmount: number;
  } | null>(null);

  const [activeTab, setActiveTab] = useState<string>(initialTab || 'dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [planUsage, setPlanUsage] = useState<PlanUsageSummary | null>(null);
  const [availablePlans, setAvailablePlans] = useState<Plan[]>([]);
  const [renewingNow, setRenewingNow] = useState(false);
  const [renewalError, setRenewalError] = useState('');
  const [expiryBannerDismissed, setExpiryBannerDismissed] = useState(false);
  const [renewPixModalOpen, setRenewPixModalOpen] = useState(false);
  const [renewPixOrder, setRenewPixOrder] = useState<CompanyPlanOrder | null>(null);
  const [renewPixError, setRenewPixError] = useState('');

  const [upgradeModal, setUpgradeModal] = useState<{
    open: boolean;
    reason: PlanLimitResource;
    mode: 'near' | 'reached';
  }>({
    open: false,
    reason: 'products',
    mode: 'reached',
  });

  const canPromptOpenCashRegister = useMemo(() => {
    if (session.impersonating || mpReturn) return false;
    if (company.status !== 'active') return false;
    if (company.subscription_status === 'past_due' || company.subscription_status === 'cancelled') return false;
    return Boolean(company.features.cash_register && (user.role === 'owner' || user.permissions.cash_register));
  }, [session.impersonating, mpReturn, company, user]);

  useEffect(() => {
    if (session.impersonating || mpReturn) {
      setWelcomeVisible(false);
      return;
    }
    try {
      setWelcomeVisible(window.sessionStorage.getItem(entryStorageKey) === 'welcome');
    } catch {
      setWelcomeVisible(false);
    }
  }, [entryStorageKey, session.impersonating, mpReturn]);

  const welcomeModuleCards = useMemo(() => {
    const cards: Array<{
      id: 'pos' | 'reports' | 'inventory' | 'customers';
      label: string;
      description: string;
      icon: React.ReactNode;
      iconBoxCls: string;
    }> = [
      {
        id: 'pos',
        label: 'PDV',
        description: 'Vendas rápidas e intuitivas',
        icon: <ShoppingCart className="w-5 h-5" />,
        iconBoxCls: 'bg-emerald-50 text-emerald-700',
      },
      {
        id: 'reports',
        label: 'Relatórios',
        description: 'Métricas em tempo real',
        icon: <BarChart3 className="w-5 h-5" />,
        iconBoxCls: 'bg-cyan-50 text-cyan-700',
      },
      {
        id: 'inventory',
        label: 'Estoque',
        description: 'Controle total e preciso',
        icon: <Boxes className="w-5 h-5" />,
        iconBoxCls: 'bg-amber-50 text-amber-700',
      },
      {
        id: 'customers',
        label: 'Clientes',
        description: 'Gestão completa e cadastro',
        icon: <Users className="w-5 h-5" />,
        iconBoxCls: 'bg-teal-50 text-teal-700',
      },
    ];

    return cards.map((card) => ({
      ...card,
      enabled: visibleMenu.some((item) => item.id === card.id),
    }));
  }, [visibleMenu]);

  async function handleEnterWorkspace(targetTab?: string) {
    if (enteringWorkspace) return;
    const requestedTab =
      targetTab && visibleMenu.some((item) => item.id === targetTab) ? targetTab : null;
    if (targetTab && !requestedTab) return;

    setEnteringWorkspace(true);
    setEnteringTarget(requestedTab || 'default');
    let shouldOpenModal = false;

    if (canPromptOpenCashRegister) {
      try {
        const res = await apiFetch<{ register: CashRegister | null }>('/api/company/cash-register/current');
        if (!res.register) {
          shouldOpenModal = true;
        }
      } catch {
        // Fail open: enter dashboard if register check cannot be completed
      }
    }

    try {
      window.sessionStorage.setItem(entryStorageKey, 'entered');
    } catch {
      // Ignore storage errors
    }

    const destinationTab = requestedTab || visibleMenu[0]?.id || 'dashboard';
    setActiveTab(destinationTab);
    setWelcomeVisible(false);
    setEnteringWorkspace(false);
    setEnteringTarget(null);

    if (shouldOpenModal) {
      setPendingEntryTab(requestedTab);
      setAutoOpenCashModal(true);
    } else {
      setPendingEntryTab(null);
    }
  }

  const refreshPlanUsage = useCallback(async () => {
    try {
      const res = await apiFetch<{ usage: PlanUsageSummary; plans: Plan[] }>('/api/company/plan-usage');
      setPlanUsage(res.usage);
      setAvailablePlans(Array.isArray(res.plans) ? res.plans : []);
    } catch {
      // Non-fatal: views handle optional usage summary gracefully
    }
  }, []);

  useEffect(() => {
    void refreshPlanUsage();
  }, [company.id, company.plan_id, company.max_users, company.max_products, company.max_monthly_sales, refreshPlanUsage]);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  const openUpgradeModal = useCallback((reason: PlanLimitResource, mode: 'near' | 'reached') => {
    setUpgradeModal({ open: true, reason, mode });
    void refreshPlanUsage();
  }, [refreshPlanUsage]);

  const daysRemaining = useMemo(
    () => getSubscriptionDaysRemaining(company.subscription_expires_at),
    [company.subscription_expires_at]
  );

  const showExpiryBanner = useMemo(() => {
    if (company.subscription_status === 'cancelled') return false;
    if (company.subscription_status === 'past_due') return true;
    if (daysRemaining === null) return false;
    if (daysRemaining <= 0) return true;
    return daysRemaining <= 7 && !expiryBannerDismissed;
  }, [company.subscription_status, daysRemaining, expiryBannerDismissed]);

  async function handleRenewNow() {
    if (!canManageSubscription || renewingNow) return;
    const targetPlanId = (company.plan_id || availablePlans[0]?.id || '').trim();
    if (!targetPlanId) {
      setRenewalError('Plano atual não identificado. Acesse Assinatura e Planos para selecionar um plano.');
      return;
    }

    setRenewingNow(true);
    setRenewalError('');
    setRenewPixOrder(null);
    setRenewPixError('');
    setRenewPixModalOpen(true);
    try {
      const res = await apiFetch<{
        order: CompanyPlanOrder;
      }>('/api/company/plan/checkout', {
        method: 'POST',
        body: JSON.stringify({
          plan_id: targetPlanId,
          action: 'renew',
        }),
      });
      setRenewPixOrder(res.order);
    } catch (err) {
      setRenewPixError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Não foi possível gerar o QR Code PIX de renovação agora.'
      );
    } finally {
      setRenewingNow(false);
    }
  }

  function handleBannerPixApproved(payload: {
    order: CompanyPlanOrder;
    company?: CompanySubscriptionUpdatePayload;
  }) {
    if (payload.company) {
      onCompanyUpdated({
        ...company,
        plan_id: payload.company.plan_id,
        plan_name: payload.company.plan_name,
        subscription_status: payload.company.subscription_status,
        subscription_expires_at: payload.company.subscription_expires_at,
        max_users: payload.company.max_users,
        max_products: payload.company.max_products,
        max_monthly_sales: payload.company.max_monthly_sales ?? company.max_monthly_sales,
        features: payload.company.features ?? company.features,
        subscription_synced_at: payload.company.subscription_synced_at,
      });
    }
  }

  const effectiveTab = visibleMenu.some((m) => m.id === activeTab)
    ? activeTab
    : visibleMenu[0]?.id || 'dashboard';

  const currentTabLabel = visibleMenu.find((m) => m.id === effectiveTab)?.label || 'Visão Geral';

  if (welcomeVisible) {
    return (
      <div className="relative min-h-screen flex flex-col overflow-hidden bg-gradient-to-br from-[#071525] via-[#0B2233] to-[#063B32] text-white">
        {/* Brilho ambiente sutil alinhado à paleta do logo */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-28 -left-24 w-96 h-96 rounded-full bg-cyan-500/10 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-32 -right-24 w-[28rem] h-[28rem] rounded-full bg-emerald-500/12 blur-3xl"
        />

        {/* Topo discreto com controles de tema e saída */}
        <header className="relative z-10 px-4 sm:px-8 pt-4 pb-2 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/logo.jpg"
              alt="Up Vendas"
              className="w-7 h-7 rounded-lg object-cover border border-cyan-300/30 shadow-xs shrink-0"
            />
            <span className="font-display font-bold text-sm text-white whitespace-nowrap truncate">
              Up Vendas
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={darkMode ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-200/15 bg-slate-900/45 hover:bg-slate-800/70 text-xs font-semibold text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5 text-cyan-300" /> : <Moon className="w-3.5 h-3.5 text-cyan-300" />}
              <span className="hidden sm:inline">{darkMode ? 'Claro' : 'Escuro'}</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-200/15 bg-slate-900/45 hover:bg-slate-800/70 text-xs font-semibold text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5 text-emerald-300" />
              <span>Sair</span>
            </button>
          </div>
        </header>

        {/* Conteúdo central */}
        <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-8 sm:px-8 sm:py-12">
          <div className="w-full max-w-4xl flex flex-col items-center text-center gap-8">
            {/* Identidade centralizada */}
            <div className="flex flex-col items-center gap-4">
              <div className="rounded-3xl p-1.5 bg-slate-900/75 border border-cyan-400/25 ring-1 ring-white/5 shadow-[0_0_40px_-8px_rgba(16,185,129,0.32),0_20px_40px_-15px_rgba(0,0,0,0.6)] inline-flex items-center justify-center">
                <CompanyLogo
                  logoUrl={company.logo_url}
                  logoInitials={company.logo_initials}
                  tradeName={company.trade_name}
                  themeColor={company.theme_color}
                  size="2xl"
                  className="shadow-none border-0 ring-1 ring-white/10"
                />
              </div>

              <div className="space-y-2 max-w-2xl">
                <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-extrabold text-white tracking-tight text-balance">
                  {company.trade_name}
                </h1>
                <p className="text-sm sm:text-base font-medium text-cyan-100/80">
                  Sistema de Gestão Completa
                </p>
              </div>

              {/* Selos rápidos limpos e sem caixas */}
              <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-xs sm:text-sm font-semibold text-slate-200">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <ShieldCheck className="w-4 h-4 text-cyan-300" />
                  <span>Seguro</span>
                </span>
                <span aria-hidden="true" className="text-cyan-300/45">
                  ·
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Zap className="w-4 h-4 text-emerald-300" />
                  <span>Rápido</span>
                </span>
                <span aria-hidden="true" className="text-cyan-300/45">
                  ·
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Layers className="w-4 h-4 text-teal-300" />
                  <span>Completo</span>
                </span>
              </div>
            </div>

            {/* 4 Cards brancos de módulos (4 em linha no desktop, 2x2 no mobile) */}
            <div className="w-full grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              {welcomeModuleCards.map((card) => {
                const isLoadingThisCard = enteringWorkspace && enteringTarget === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    disabled={!card.enabled || enteringWorkspace}
                    onClick={() => void handleEnterWorkspace(card.id)}
                    aria-label={card.enabled ? `Acessar ${card.label}` : `${card.label} indisponível para o seu perfil`}
                    className={`group text-left rounded-2xl bg-white p-4 sm:p-5 border transition-all duration-150 flex flex-col gap-3 min-w-0 ${
                      card.enabled
                        ? 'border-slate-100 shadow-lg shadow-slate-950/35 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-cyan-950/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 cursor-pointer disabled:opacity-75 disabled:hover:translate-y-0'
                        : 'border-white/15 bg-white/75 opacity-60 cursor-not-allowed shadow-none'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`w-10 h-10 rounded-xl inline-flex items-center justify-center shrink-0 ${
                          card.enabled ? card.iconBoxCls : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {isLoadingThisCard ? <Loader2 className="w-5 h-5 animate-spin" /> : card.icon}
                      </span>
                      {!card.enabled && (
                        <span className="text-[11px] font-semibold text-slate-700 whitespace-nowrap">
                          Sem acesso
                        </span>
                      )}
                    </div>

                    <div className="min-w-0 space-y-0.5">
                      <div className="font-display text-sm sm:text-base font-extrabold text-[#0F172A] truncate">
                        {card.label}
                      </div>
                      <p className="text-xs font-medium text-[#334155] leading-snug">
                        {card.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Botão principal */}
            <div className="flex flex-col items-center gap-3 w-full sm:w-auto">
              <button
                type="button"
                disabled={enteringWorkspace}
                onClick={() => void handleEnterWorkspace()}
                className="w-full sm:w-auto min-w-[260px] inline-flex items-center justify-center gap-2.5 px-8 py-3.5 rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 hover:from-emerald-300 hover:to-cyan-300 text-[#062028] text-sm sm:text-base font-extrabold shadow-[0_10px_30px_-8px_rgba(34,211,238,0.4)] transition-all duration-150 cursor-pointer disabled:opacity-75 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#071525]"
              >
                {enteringWorkspace && enteringTarget === 'default' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[#062028]" />
                    <span>Entrando...</span>
                  </>
                ) : (
                  <>
                    <span>Entrar no Sistema</span>
                    <ArrowRight className="w-4 h-4 text-[#062028]" />
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={enteringWorkspace}
                onClick={onLogout}
                className="text-xs font-medium text-slate-300/85 hover:text-cyan-200 hover:underline cursor-pointer disabled:opacity-50"
              >
                Olá, {user.name} · Entrar com outra conta
              </button>
            </div>
          </div>
        </main>

        {/* Rodapé discreto */}
        <footer className="relative z-10 px-4 py-4 text-center text-xs font-medium text-slate-300/65">
          © 2026 Up Vendas — Todos os direitos reservados
        </footer>
      </div>
    );
  }

  const isClassicPos = effectiveTab === 'pos';

  const handleExitPos = () => {
    if (visibleMenu.some((item) => item.id === 'dashboard')) {
      setActiveTab('dashboard');
      return;
    }
    const fallbackTab = visibleMenu.find((item) => item.id !== 'pos');
    if (fallbackTab) {
      setActiveTab(fallbackTab.id);
      return;
    }
    if (session.impersonating && onReturnToMaster) {
      onReturnToMaster();
      return;
    }
    setActiveTab('dashboard');
  };

  if (isClassicPos) {
    return (
      <div className="min-h-screen lg:h-screen lg:overflow-hidden print:h-auto print:overflow-visible flex flex-col bg-[#E6ECF2] dark:bg-slate-950 text-[#0F172A] dark:text-slate-100">
        {session.impersonating && onReturnToMaster && (
          <div className="px-4 lg:px-6 py-2 bg-slate-900 text-white text-xs sm:text-sm font-medium flex items-center justify-between gap-4 no-print shrink-0">
            <span className="truncate">
              Modo Suporte Master · Visualizando <strong>{company.trade_name}</strong>
            </span>
            <button
              type="button"
              onClick={onReturnToMaster}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-white text-[#0F172A] font-bold hover:bg-slate-100 transition-colors whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Voltar ao Painel Master</span>
            </button>
          </div>
        )}

        <SupermarketPosView
          key={`${company.id}-${cashRegisterVersion}`}
          company={company}
          user={user}
          visibleMenu={visibleMenu}
          darkMode={darkMode}
          onToggleTheme={onToggleTheme}
          onNavigate={setActiveTab}
          onExitPos={handleExitPos}
          isMasterSupport={Boolean(session.impersonating)}
          planUsage={planUsage}
          onRefreshPlanUsage={refreshPlanUsage}
          onOpenUpgrade={openUpgradeModal}
        />

        <OpenCashRegisterModal
          open={autoOpenCashModal}
          company={company}
          dismissLabel="Agora não / Ir para o painel"
          successActionLabel={pendingEntryTab ? 'Continuar' : 'Ir para o painel'}
          subtitle="Nenhum caixa aberto no turno atual. Informe o valor inicial em dinheiro ou acesse o painel."
          onClose={() => {
            setAutoOpenCashModal(false);
            if (pendingEntryTab) {
              setActiveTab(pendingEntryTab);
              setPendingEntryTab(null);
            }
          }}
          onOpened={(reg, normalizedAmount) => {
            setCashOpenCelebration({ operatorName: reg.user_name, openingAmount: normalizedAmount });
            setCashRegisterVersion((v) => v + 1);
            if (pendingEntryTab) {
              setActiveTab(pendingEntryTab);
            }
          }}
        />

        <CashOpenedCelebration
          open={Boolean(cashOpenCelebration)}
          operatorName={cashOpenCelebration?.operatorName || ''}
          openingAmount={cashOpenCelebration?.openingAmount || 0}
          onDismiss={() => setCashOpenCelebration(null)}
        />

        <PlanUpgradeModal
          open={upgradeModal.open}
          reason={upgradeModal.reason}
          mode={upgradeModal.mode}
          company={company}
          usage={planUsage}
          plans={availablePlans}
          canManageSubscription={canManageSubscription}
          onClose={() => setUpgradeModal((prev) => ({ ...prev, open: false }))}
          onGoToSubscription={() => setActiveTab('subscription')}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden print:h-auto print:overflow-visible flex flex-col bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Master Support Impersonation Bar */}
      {session.impersonating && onReturnToMaster && (
        <div className="px-4 lg:px-6 py-2.5 bg-[#0B1F4D] border-b-2 border-amber-400 text-white text-xs sm:text-sm font-medium flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-400 text-[#0B1F4D] text-[11px] font-extrabold uppercase tracking-wide shrink-0">
              Suporte
            </span>
            <span>
              <strong>Você está acessando como suporte UP Vendas</strong> · Loja:{' '}
              <strong>{company.trade_name}</strong>
              {session.impersonatedBy ? ` · Operador: ${session.impersonatedBy}` : ''}
              {session.impersonationReason ? ` · Motivo: ${session.impersonationReason}` : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={onReturnToMaster}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-white text-[#0B1F4D] font-bold hover:bg-slate-100 transition-colors whitespace-nowrap cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Voltar ao Painel Master</span>
          </button>
        </div>
      )}

      <div className="flex-1 flex min-w-0 min-h-0">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:w-64 lg:flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0 no-print">
          <div className="h-16 px-5 flex items-center gap-3 border-b border-slate-200 dark:border-slate-800">
            <CompanyLogo
              logoUrl={company.logo_url}
              logoInitials={company.logo_initials}
              tradeName={company.trade_name}
              themeColor={company.theme_color}
              size="md"
            />
            <div className="min-w-0">
              <div className="font-display font-extrabold text-sm text-slate-900 dark:text-slate-100 truncate">
                {company.trade_name}
              </div>
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate">
                {SEGMENT_LABELS[company.segment] || company.segment}
              </div>
            </div>
          </div>

          <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
            {visibleMenu.map((item) => {
              const isActive = effectiveTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  style={isActive ? { backgroundColor: company.theme_color } : undefined}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm transition-colors cursor-pointer ${
                    isActive
                      ? 'text-white font-bold shadow-xs'
                      : 'text-[#334155] dark:text-slate-300 font-semibold hover:bg-slate-100 hover:text-[#0F172A] dark:hover:bg-slate-800'
                  }`}
                >
                  {TAB_ICONS[item.id] || <LayoutDashboard className="w-4 h-4" />}
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{user.name}</div>
              <div className="text-xs font-mono font-medium text-slate-700 dark:text-slate-300 truncate">
                @{user.username}
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Encerrar Sessão</span>
            </button>
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800/80 flex items-center gap-2">
              <img
                src="/logo.jpg"
                alt="Up Vendas"
                className="w-6 h-6 rounded-md object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
              <span className="text-xs font-bold text-slate-700 dark:text-slate-300 truncate">
                Up Vendas · Sistema PDV
              </span>
            </div>
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div className="fixed inset-0 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
            <div className="relative w-68 bg-white dark:bg-slate-900 h-full flex flex-col border-r border-slate-200 dark:border-slate-800 z-10">
              <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2.5 min-w-0">
                  <CompanyLogo
                    logoUrl={company.logo_url}
                    logoInitials={company.logo_initials}
                    tradeName={company.trade_name}
                    themeColor={company.theme_color}
                    size="sm"
                  />
                  <span className="font-display font-extrabold text-sm text-[#0F172A] dark:text-slate-100 truncate">
                    {company.trade_name}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 text-[#0F172A] dark:text-slate-200"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
                {visibleMenu.map((item) => {
                  const isActive = effectiveTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      style={isActive ? { backgroundColor: company.theme_color } : undefined}
                      className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm ${
                        isActive
                          ? 'text-white font-bold'
                          : 'text-[#334155] dark:text-slate-300 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {TAB_ICONS[item.id]}
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
              <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <button
                  type="button"
                  onClick={onLogout}
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold text-[#0F172A] dark:text-slate-200"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sair</span>
                </button>
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800/80 flex items-center gap-2">
                  <img
                    src="/logo.jpg"
                    alt="Up Vendas"
                    className="w-6 h-6 rounded-md object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300 truncate">
                    Up Vendas · Sistema PDV
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Main Viewport */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          <header className="h-16 px-4 lg:px-8 flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0 no-print">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-200"
                aria-label="Abrir menu"
              >
                <Menu className="w-4 h-4" />
              </button>
              <CompanyLogo
                logoUrl={company.logo_url}
                logoInitials={company.logo_initials}
                tradeName={company.trade_name}
                themeColor={company.theme_color}
                size="sm"
              />
              <div className="text-sm sm:text-base font-semibold text-slate-700 dark:text-slate-300 truncate">
                {company.trade_name} <span aria-hidden="true">/</span>{' '}
                <span className="text-slate-900 dark:text-slate-100 font-extrabold">{currentTabLabel}</span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {!isOnline && (
                <span
                  title="Sem internet — vendas estão sendo salvas localmente"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-300 text-xs font-bold whitespace-nowrap"
                >
                  <WifiOff className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Offline</span>
                </span>
              )}

              {pendingCount > 0 && (
                <button
                  type="button"
                  disabled={!isOnline || syncing}
                  onClick={() => void runSync()}
                  title={isOnline ? 'Clique para sincronizar vendas pendentes' : 'Aguardando retorno da internet'}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-300 text-xs font-bold whitespace-nowrap cursor-pointer disabled:cursor-default"
                >
                  {syncing ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CloudUpload className="w-3.5 h-3.5" />
                  )}
                  <span>{pendingCount} pendente(s)</span>
                </button>
              )}

              <PWAInstallButton />
              <FullscreenButton />
              <button
                type="button"
                onClick={onToggleTheme}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
              >
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                <span className="hidden sm:inline">{darkMode ? 'Claro' : 'Escuro'}</span>
              </button>
              {company.features.pos && effectiveTab !== 'pos' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('pos')}
                  style={{ backgroundColor: company.theme_color }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-xs sm:text-sm font-bold hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap shadow-xs"
                >
                  <ShoppingCart className="w-4 h-4" />
                  <span>PDV</span>
                </button>
              )}
            </div>
          </header>

          <main className="flex-1 p-4 lg:p-8 overflow-y-auto print:p-0 print:overflow-visible">
            {showExpiryBanner && effectiveTab !== 'subscription' && (
              <div
                className={`mb-4 px-4 py-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs sm:text-sm no-print shadow-xs ${
                  company.subscription_status === 'past_due' || (daysRemaining !== null && daysRemaining <= 0)
                    ? 'border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-900 dark:text-red-200'
                    : 'border-amber-300 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-950 dark:text-amber-200'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {company.subscription_status === 'past_due' || (daysRemaining !== null && daysRemaining <= 0) ? (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-700 dark:text-red-300" />
                  ) : (
                    <CalendarClock className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-300" />
                  )}
                  <div className="space-y-0.5">
                    <div className="font-bold">
                      {company.subscription_status === 'past_due' || (daysRemaining !== null && daysRemaining < 0)
                        ? `Seu ciclo de 30 dias do plano ${company.plan_name || 'atual'} venceu${
                            company.subscription_expires_at ? ` em ${formatDate(company.subscription_expires_at)}` : ''
                          }.`
                        : daysRemaining === 0
                          ? `Sua assinatura do plano ${company.plan_name || 'atual'} vence hoje (${formatDate(company.subscription_expires_at)}).`
                          : daysRemaining === 1
                            ? `Sua assinatura do plano ${company.plan_name || 'atual'} vence amanhã (${formatDate(company.subscription_expires_at)}).`
                            : `Seu ciclo de 30 dias do plano ${company.plan_name || 'atual'} vence em ${daysRemaining} dias (${formatDate(company.subscription_expires_at)}).`}
                    </div>
                    <div className="text-xs font-medium opacity-90">
                      {canManageSubscription
                        ? 'Renove na hora via PIX (QR Code Mercado Pago) sem perder nenhum dado.'
                        : 'Avise o proprietário ou gerente da loja para renovar a assinatura em Assinatura e Planos.'}
                    </div>
                    {renewalError && (
                      <div className="text-xs font-bold text-red-700 dark:text-red-300 pt-1">{renewalError}</div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  {canManageSubscription && (
                    <button
                      type="button"
                      disabled={renewingNow}
                      onClick={() => void handleRenewNow()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold whitespace-nowrap cursor-pointer shadow-xs"
                    >
                      {renewingNow ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CreditCard className="w-3.5 h-3.5" />
                      )}
                      <span>{renewingNow ? 'Gerando PIX...' : 'Renovar com PIX'}</span>
                    </button>
                  )}
                  {daysRemaining !== null && daysRemaining > 0 && company.subscription_status !== 'past_due' && (
                    <button
                      type="button"
                      onClick={() => setExpiryBannerDismissed(true)}
                      aria-label="Dispensar aviso temporariamente"
                      className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            )}

            {effectiveTab !== 'pos' && syncMessage && (
              <div className="mb-4 p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-3 no-print">
                <span className="inline-flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{syncMessage}</span>
                </span>
                <button type="button" onClick={dismissMessage} className="underline cursor-pointer">
                  Fechar
                </button>
              </div>
            )}
            {effectiveTab !== 'pos' && syncError && (
              <div className="mb-4 p-3.5 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 no-print">
                {syncError}
              </div>
            )}

            {effectiveTab === 'dashboard' && (
              <OverviewView
                key={`${company.id}-${cashRegisterVersion}`}
                company={company}
                onNavigate={setActiveTab}
                planUsage={planUsage}
                onOpenUpgrade={openUpgradeModal}
              />
            )}
            {effectiveTab === 'products' && (
              <ProductsView
                company={company}
                planUsage={planUsage}
                onRefreshPlanUsage={refreshPlanUsage}
                onOpenUpgrade={openUpgradeModal}
              />
            )}
            {effectiveTab === 'inventory' && <InventoryView company={company} onNavigate={setActiveTab} />}
            {effectiveTab === 'cash_register' && (
              <CashRegisterView
                key={`${company.id}-${cashRegisterVersion}`}
                company={company}
                currentUser={user}
              />
            )}
            {effectiveTab === 'customers' && <CustomersSuppliersView company={company} mode="customers" />}
            {effectiveTab === 'suppliers' && <CustomersSuppliersView company={company} mode="suppliers" />}
            {effectiveTab === 'reports' && <ReportsSalesView company={company} onNavigate={setActiveTab} />}
            {effectiveTab === 'employees' && (
              <EmployeesView
                company={company}
                currentUser={user}
                planUsage={planUsage}
                onRefreshPlanUsage={refreshPlanUsage}
                onOpenUpgrade={openUpgradeModal}
              />
            )}
            {effectiveTab === 'subscription' && canManageSubscription && (
              <SubscriptionView
                company={company}
                onCompanyUpdated={(updated) => {
                  onCompanyUpdated(updated);
                  void refreshPlanUsage();
                }}
                mpReturn={mpReturn}
                onClearMpReturn={onClearMpReturn}
              />
            )}
            {effectiveTab === 'settings' && (
              <SettingsView
                company={company}
                currentUser={user}
                isImpersonating={Boolean(session.impersonating)}
                onCompanyUpdated={onCompanyUpdated}
                onAccountDeleted={onLogout}
              />
            )}
          </main>
        </div>
      </div>

      <OpenCashRegisterModal
        open={autoOpenCashModal}
        company={company}
        dismissLabel="Agora não / Ir para o painel"
        successActionLabel={pendingEntryTab ? 'Continuar' : 'Ir para o painel'}
        subtitle="Nenhum caixa aberto no turno atual. Informe o valor inicial em dinheiro ou acesse o painel."
        onClose={() => {
          setAutoOpenCashModal(false);
          if (pendingEntryTab) {
            setActiveTab(pendingEntryTab);
            setPendingEntryTab(null);
          }
        }}
        onOpened={(reg, normalizedAmount) => {
          setCashOpenCelebration({ operatorName: reg.user_name, openingAmount: normalizedAmount });
          setCashRegisterVersion((v) => v + 1);
          if (pendingEntryTab) {
            setActiveTab(pendingEntryTab);
          }
        }}
      />

      <CashOpenedCelebration
        open={Boolean(cashOpenCelebration)}
        operatorName={cashOpenCelebration?.operatorName || ''}
        openingAmount={cashOpenCelebration?.openingAmount || 0}
        onDismiss={() => setCashOpenCelebration(null)}
      />

      <PlanUpgradeModal
        open={upgradeModal.open}
        reason={upgradeModal.reason}
        mode={upgradeModal.mode}
        company={company}
        usage={planUsage}
        plans={availablePlans}
        canManageSubscription={canManageSubscription}
        onClose={() => setUpgradeModal((prev) => ({ ...prev, open: false }))}
        onGoToSubscription={() => setActiveTab('subscription')}
      />

      <CompanyPlanPixModal
        open={renewPixModalOpen}
        loading={renewingNow}
        error={renewPixError}
        order={renewPixOrder}
        onClose={() => {
          setRenewPixModalOpen(false);
          setRenewPixError('');
        }}
        onOrderUpdated={setRenewPixOrder}
        onApproved={handleBannerPixApproved}
      />
    </div>
  );
};
