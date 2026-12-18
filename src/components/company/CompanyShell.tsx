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
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Moon,
  Package,
  RefreshCw,
  Settings,
  ShoppingCart,
  Sun,
  Truck,
  UserCheck,
  Users,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useOfflineSalesSync } from '../../hooks/useOfflineSalesSync';
import { ApiError, apiFetch, formatDate } from '../../lib/api';
import { getSubscriptionDaysRemaining } from '../../lib/planLimits';
import {
  type AuthSession,
  type CashRegister,
  type Company,
  type MpReturnContext,
  type Plan,
  type PlanLimitResource,
  type PlanUsageSummary,
  type SubscriptionInvoice,
  SEGMENT_LABELS,
} from '../../types/pos';
import { CompanyLogo } from '../CompanyLogo';
import { FullscreenButton } from '../FullscreenButton';
import { PWAInstallButton } from '../PWAInstallButton';
import { CashRegisterView } from './CashRegisterView';
import { CustomersSuppliersView } from './CustomersSuppliersView';
import { EmployeesView } from './EmployeesView';
import { InventoryView } from './InventoryView';
import { OpenCashRegisterModal } from './OpenCashRegisterModal';
import { OverviewView } from './OverviewView';
import { PlanUpgradeModal } from './PlanUpgradeModal';
import { PosView } from './PosView';
import { ProductsView } from './ProductsView';
import { ReportsSalesView } from './ReportsSalesView';
import { SettingsView } from './SettingsView';
import { SubscriptionView } from './SubscriptionView';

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
  const [autoOpenCashModal, setAutoOpenCashModal] = useState(false);
  const [cashRegisterVersion, setCashRegisterVersion] = useState(0);

  const [activeTab, setActiveTab] = useState<string>(initialTab || 'dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [planUsage, setPlanUsage] = useState<PlanUsageSummary | null>(null);
  const [availablePlans, setAvailablePlans] = useState<Plan[]>([]);
  const [renewingNow, setRenewingNow] = useState(false);
  const [renewalError, setRenewalError] = useState('');
  const [expiryBannerDismissed, setExpiryBannerDismissed] = useState(false);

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

  async function handleEnterWorkspace() {
    if (enteringWorkspace) return;
    setEnteringWorkspace(true);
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

    setWelcomeVisible(false);
    setEnteringWorkspace(false);
    if (shouldOpenModal) {
      setAutoOpenCashModal(true);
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
    try {
      const res = await apiFetch<{
        checkoutUrl?: string | null;
        init_point?: string | null;
        invoice?: SubscriptionInvoice;
      }>('/api/mercadopago/create-checkout', {
        method: 'POST',
        body: JSON.stringify({
          companyId: company.id,
          planId: targetPlanId,
          billingType: 'checkout',
          operationType: 'renewal',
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
        throw new Error('O Mercado Pago não retornou o link de pagamento. Tente novamente.');
      }

      window.location.href = validUrl;
    } catch (err) {
      setRenewingNow(false);
      setRenewalError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Não foi possível abrir o checkout de renovação no Mercado Pago agora.'
      );
    }
  }

  const effectiveTab = visibleMenu.some((m) => m.id === activeTab)
    ? activeTab
    : visibleMenu[0]?.id || 'dashboard';

  const currentTabLabel = visibleMenu.find((m) => m.id === effectiveTab)?.label || 'Visão Geral';

  if (welcomeVisible) {
    return (
      <div className="min-h-screen flex flex-col bg-[#F8FAFC] dark:bg-slate-950 text-[#0F172A] dark:text-slate-100">
        <header className="h-16 px-4 sm:px-8 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/logo.jpg"
              alt="Up Vendas"
              className="w-7 h-7 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
            <span className="font-display font-extrabold text-sm text-[#0F172A] dark:text-slate-100 truncate">
              Up Vendas
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{darkMode ? 'Claro' : 'Escuro'}</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sair</span>
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-sm text-center space-y-6">
            <div className="flex justify-center">
              <CompanyLogo
                logoUrl={company.logo_url}
                logoInitials={company.logo_initials}
                tradeName={company.trade_name}
                themeColor={company.theme_color}
                size="2xl"
                className="mx-auto"
              />
            </div>

            <div className="space-y-2">
              <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400">
                {SEGMENT_LABELS[company.segment]} · Olá, {user.name}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-slate-100 text-balance">
                {company.trade_name}
              </h1>
              <p className="text-sm text-[#334155] dark:text-slate-300">
                {canPromptOpenCashRegister
                  ? 'Pronto para iniciar o expediente. Ao entrar, verificaremos o status do seu caixa.'
                  : 'Tudo pronto. Clique abaixo para acessar o painel da empresa.'}
              </p>
            </div>

            <div className="space-y-3 pt-1">
              <button
                type="button"
                disabled={enteringWorkspace}
                onClick={() => void handleEnterWorkspace()}
                style={{ backgroundColor: company.theme_color }}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-white text-sm sm:text-base font-bold hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-70 shadow-xs"
              >
                {enteringWorkspace ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Entrando...</span>
                  </>
                ) : (
                  <>
                    <span>Entrar</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={enteringWorkspace}
                onClick={onLogout}
                className="text-xs font-semibold text-[#334155] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-slate-200 hover:underline cursor-pointer disabled:opacity-50"
              >
                Entrar com outra conta
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden print:h-auto print:overflow-visible flex flex-col bg-[#F8FAFC] dark:bg-slate-950 text-[#0F172A] dark:text-slate-100">
      {/* Master Support Impersonation Bar */}
      {session.impersonating && onReturnToMaster && (
        <div className="px-4 lg:px-6 py-2 bg-slate-900 text-white text-xs sm:text-sm font-medium flex items-center justify-between gap-4 no-print">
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
              <div className="font-display font-extrabold text-sm text-[#0F172A] dark:text-slate-100 truncate">
                {company.trade_name}
              </div>
              <div className="text-xs font-medium text-[#334155] dark:text-slate-400 truncate">
                {SEGMENT_LABELS[company.segment]}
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
              <div className="text-sm font-bold text-[#0F172A] dark:text-slate-100 truncate">{user.name}</div>
              <div className="text-xs font-mono font-medium text-[#334155] dark:text-slate-400 truncate">
                @{user.username}
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Encerrar Sessão</span>
            </button>
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center gap-2">
              <img
                src="/logo.jpg"
                alt="Up Vendas"
                className="w-6 h-6 rounded-md object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
              <span className="text-xs font-bold text-[#334155] dark:text-slate-400 truncate">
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
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center gap-2">
                  <img
                    src="/logo.jpg"
                    alt="Up Vendas"
                    className="w-6 h-6 rounded-md object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                  <span className="text-xs font-bold text-[#334155] dark:text-slate-400 truncate">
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
                className="lg:hidden p-2 rounded-lg border border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-200"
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
              <div className="text-sm sm:text-base font-semibold text-[#334155] dark:text-slate-400 truncate">
                {company.trade_name} <span aria-hidden="true">/</span>{' '}
                <span className="text-[#0F172A] dark:text-slate-100 font-extrabold">{currentTabLabel}</span>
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
                        ? 'Renove com antecedência pelo Checkout Mercado Pago (Pix, Cartão ou Boleto) sem perder nenhum dado.'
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
                      <span>{renewingNow ? 'Abrindo Mercado Pago...' : 'Renovar agora'}</span>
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
            {effectiveTab === 'pos' && (
              <PosView
                key={`${company.id}-${cashRegisterVersion}`}
                company={company}
                onNavigate={setActiveTab}
                planUsage={planUsage}
                onRefreshPlanUsage={refreshPlanUsage}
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
            {effectiveTab === 'inventory' && <InventoryView company={company} />}
            {effectiveTab === 'cash_register' && (
              <CashRegisterView
                key={`${company.id}-${cashRegisterVersion}`}
                company={company}
                currentUser={user}
              />
            )}
            {effectiveTab === 'customers' && <CustomersSuppliersView company={company} mode="customers" />}
            {effectiveTab === 'suppliers' && <CustomersSuppliersView company={company} mode="suppliers" />}
            {effectiveTab === 'reports' && <ReportsSalesView company={company} />}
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
        successActionLabel="Ir para o painel"
        subtitle="Nenhum caixa aberto no turno atual. Informe o valor inicial em dinheiro ou acesse o painel."
        onClose={() => setAutoOpenCashModal(false)}
        onOpened={() => {
          setCashRegisterVersion((v) => v + 1);
        }}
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
};
