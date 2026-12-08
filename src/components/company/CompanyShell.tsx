import {
  ArrowLeft,
  BarChart3,
  Boxes,
  CheckCircle2,
  CloudUpload,
  CreditCard,
  LayoutDashboard,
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
import React, { useEffect, useMemo, useState } from 'react';
import { useOfflineSalesSync } from '../../hooks/useOfflineSalesSync';
import { type AuthSession, type Company, type MpReturnContext, SEGMENT_LABELS } from '../../types/pos';
import { FullscreenButton } from '../FullscreenButton';
import { PWAInstallButton } from '../PWAInstallButton';
import { CashRegisterView } from './CashRegisterView';
import { CustomersSuppliersView } from './CustomersSuppliersView';
import { EmployeesView } from './EmployeesView';
import { InventoryView } from './InventoryView';
import { OverviewView } from './OverviewView';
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
        return isAdminOrImpersonating || user.role === 'manager' || perms.settings;
      }
      if (item.id === 'settings') return features.custom_branding && (isAdminOrImpersonating || perms.settings);
      return true;
    });
  }, [company, user, session.impersonating]);

  const [activeTab, setActiveTab] = useState<string>(initialTab || 'dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  const effectiveTab = visibleMenu.some((m) => m.id === activeTab)
    ? activeTab
    : visibleMenu[0]?.id || 'dashboard';

  const currentTabLabel = visibleMenu.find((m) => m.id === effectiveTab)?.label || 'Visão Geral';

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden print:h-auto print:overflow-visible flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Master Support Impersonation Bar */}
      {session.impersonating && onReturnToMaster && (
        <div className="px-4 lg:px-6 py-2 bg-slate-900 text-white text-xs flex items-center justify-between gap-4 no-print">
          <span className="truncate">
            Modo Suporte Master · Visualizando <strong>{company.trade_name}</strong>
          </span>
          <button
            type="button"
            onClick={onReturnToMaster}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-white text-slate-900 font-semibold hover:bg-slate-100 transition-colors whitespace-nowrap cursor-pointer"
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
            <div
              style={{ backgroundColor: company.theme_color }}
              className="w-9 h-9 rounded-lg text-white flex items-center justify-center font-display font-bold text-sm shrink-0"
            >
              {company.logo_initials}
            </div>
            <div className="min-w-0">
              <div className="font-display font-bold text-sm truncate">{company.trade_name}</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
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
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                    isActive
                      ? 'text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {TAB_ICONS[item.id] || <LayoutDashboard className="w-4 h-4" />}
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">{user.name}</div>
              <div className="text-[11px] font-mono text-slate-500 truncate">@{user.username}</div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Encerrar Sessão</span>
            </button>
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div className="fixed inset-0 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
            <div className="relative w-64 bg-white dark:bg-slate-900 h-full flex flex-col border-r border-slate-200 dark:border-slate-800 z-10">
              <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
                <span className="font-display font-bold text-sm truncate">{company.trade_name}</span>
                <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-1.5">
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
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                        isActive ? 'text-white' : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {TAB_ICONS[item.id]}
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
              <div className="p-4 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={onLogout}
                  className="w-full flex items-center justify-center gap-2 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sair</span>
                </button>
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
                className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700"
                aria-label="Abrir menu"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="text-sm font-medium text-slate-500 dark:text-slate-400 truncate">
                {company.trade_name} <span aria-hidden="true">/</span>{' '}
                <span className="text-slate-900 dark:text-slate-100 font-semibold">{currentTabLabel}</span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {!isOnline && (
                <span
                  title="Sem internet — vendas estão sendo salvas localmente"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 text-xs font-medium whitespace-nowrap"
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
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 text-xs font-semibold whitespace-nowrap cursor-pointer disabled:cursor-default"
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
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
              >
                {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{darkMode ? 'Claro' : 'Escuro'}</span>
              </button>
              {company.features.pos && effectiveTab !== 'pos' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('pos')}
                  style={{ backgroundColor: company.theme_color }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-white text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
                >
                  <ShoppingCart className="w-3.5 h-3.5" />
                  <span>PDV</span>
                </button>
              )}
            </div>
          </header>

          <main className="flex-1 p-4 lg:p-8 overflow-y-auto print:p-0 print:overflow-visible">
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

            {effectiveTab === 'dashboard' && <OverviewView company={company} onNavigate={setActiveTab} />}
            {effectiveTab === 'pos' && <PosView company={company} onNavigate={setActiveTab} />}
            {effectiveTab === 'products' && <ProductsView company={company} />}
            {effectiveTab === 'inventory' && <InventoryView company={company} />}
            {effectiveTab === 'cash_register' && <CashRegisterView company={company} />}
            {effectiveTab === 'customers' && <CustomersSuppliersView company={company} mode="customers" />}
            {effectiveTab === 'suppliers' && <CustomersSuppliersView company={company} mode="suppliers" />}
            {effectiveTab === 'reports' && <ReportsSalesView company={company} />}
            {effectiveTab === 'employees' && <EmployeesView company={company} currentUser={user} />}
            {effectiveTab === 'subscription' && (
              <SubscriptionView
                company={company}
                onCompanyUpdated={onCompanyUpdated}
                mpReturn={mpReturn}
                onClearMpReturn={onClearMpReturn}
              />
            )}
            {effectiveTab === 'settings' && (
              <SettingsView company={company} onCompanyUpdated={onCompanyUpdated} />
            )}
          </main>
        </div>
      </div>
    </div>
  );
};
