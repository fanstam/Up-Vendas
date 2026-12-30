import { useEffect, useState } from 'react';
import { DemoPosScreen } from './components/DemoPosScreen';
import { LoginScreen } from './components/LoginScreen';
import { CompanyShell } from './components/company/CompanyShell';
import { MasterDashboard } from './components/master/MasterDashboard';
import { ResellerDashboard } from './components/reseller/ResellerDashboard';
import { apiFetch, setAuthToken } from './lib/api';
import type {
  AuthSession,
  Company,
  CompanyUser,
  MpReturnContext,
  PlatformTeamMember,
  PlatformTeamPermissions,
  Reseller,
} from './types/pos';

function sanitizeMpQueryParam(raw: string | null): string | undefined {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.toLowerCase() === 'null' || trimmed.toLowerCase() === 'undefined') {
    return undefined;
  }
  return trimmed;
}

function parseMpReturnFromUrl(): MpReturnContext | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const tab = sanitizeMpQueryParam(params.get('tab'));
  const rawReturn =
    sanitizeMpQueryParam(params.get('mp_return')) ||
    sanitizeMpQueryParam(params.get('collection_status')) ||
    sanitizeMpQueryParam(params.get('status')) ||
    '';
  const externalRef = sanitizeMpQueryParam(params.get('external_reference')) || '';
  const refParts = externalRef.split('|');
  const invoiceFromRef = refParts.length >= 3 ? sanitizeMpQueryParam(refParts[2]) : undefined;
  const invoiceId = sanitizeMpQueryParam(params.get('invoice_id')) || invoiceFromRef;
  const paymentId = sanitizeMpQueryParam(params.get('payment_id')) || sanitizeMpQueryParam(params.get('collection_id'));

  let statusHint: MpReturnContext['statusHint'];
  const normalized = rawReturn.toLowerCase();
  if (normalized === 'success' || normalized === 'approved') {
    statusHint = 'success';
  } else if (normalized === 'pending' || normalized === 'in_process') {
    statusHint = 'pending';
  } else if (normalized === 'failure' || normalized === 'rejected' || normalized === 'cancelled') {
    statusHint = 'failure';
  } else if (normalized === 'recurring') {
    statusHint = 'recurring';
  }

  if (tab === 'subscription' || statusHint || invoiceId || paymentId) {
    return {
      tab: tab || 'subscription',
      statusHint,
      invoiceId,
      paymentId,
    };
  }
  return null;
}

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      try {
        return window.localStorage.getItem('upvendas_theme') === 'dark';
      } catch {
        return false;
      }
    }
    return false;
  });

  const [session, setSession] = useState<AuthSession | null>(null);
  const [restoringSession, setRestoringSession] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('upvendas_has_session') === '1';
    } catch {
      return false;
    }
  });
  const [demoOpen, setDemoOpen] = useState<boolean>(false);
  const [mpReturn, setMpReturn] = useState<MpReturnContext | null>(() => parseMpReturnFromUrl());

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem('upvendas_theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage quota errors
    }
  }, [darkMode]);

  useEffect(() => {
    if (!mpReturn || typeof window === 'undefined' || !window.location.search) return;
    const params = new URLSearchParams(window.location.search);
    const mpQueryKeys = [
      'payment_id',
      'collection_id',
      'status',
      'collection_status',
      'payment_type',
      'merchant_order_id',
      'preference_id',
      'external_reference',
      'site_id',
      'processing_mode',
      'merchant_account_id',
      'mp_return',
      'invoice_id',
      'tab',
    ];
    let changed = false;
    for (const key of mpQueryKeys) {
      if (params.has(key)) {
        params.delete(key);
        changed = true;
      }
    }
    if (changed) {
      const remaining = params.toString();
      const nextUrl = `${window.location.pathname}${remaining ? `?${remaining}` : ''}${window.location.hash || ''}`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, [mpReturn]);

  useEffect(() => {
    let cancelled = false;
    apiFetch<
      | {
          mode: 'master';
          masterEmail: string;
          isRootMaster?: boolean;
          teamMember?: PlatformTeamMember | null;
          masterPermissions?: PlatformTeamPermissions;
        }
      | {
          mode: 'company';
          impersonating?: boolean;
          impersonatedBy?: string;
          impersonationReason?: string;
          user: CompanyUser;
          company: Company;
        }
      | { mode: 'reseller'; reseller: Reseller }
    >('/api/auth/me')
      .then((res) => {
        if (cancelled) return;
        if (res.mode === 'master') {
          setSession({
            mode: 'master',
            token: '',
            masterEmail: res.masterEmail,
            isRootMaster: res.isRootMaster,
            teamMember: res.teamMember ?? null,
            masterPermissions: res.masterPermissions,
          });
        } else if (res.mode === 'reseller') {
          setSession({
            mode: 'reseller',
            token: '',
            reseller: res.reseller,
          });
        } else {
          setSession({
            mode: 'company',
            token: '',
            impersonating: Boolean(res.impersonating),
            impersonatedBy: res.impersonatedBy,
            impersonationReason: res.impersonationReason,
            user: res.user,
            company: res.company,
          });
        }
        try {
          window.localStorage.setItem('upvendas_has_session', '1');
        } catch {
          // Ignore storage errors
        }
      })
      .catch(() => {
        if (cancelled) return;
        setAuthToken(null);
        try {
          window.localStorage.removeItem('upvendas_has_session');
        } catch {
          // Ignore storage errors
        }
      })
      .finally(() => {
        if (!cancelled) {
          setRestoringSession(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  function handleAuthenticated(nextSession: AuthSession) {
    if (!nextSession || !nextSession.token) return;
    if (nextSession.mode === 'company' && nextSession.company?.id && nextSession.user?.id && typeof window !== 'undefined') {
      try {
        window.sessionStorage.setItem(
          `upvendas_company_entry:${nextSession.company.id}:${nextSession.user.id}`,
          'welcome'
        );
      } catch {
        // Ignore storage errors
      }
    }
    try {
      window.localStorage.setItem('upvendas_has_session', '1');
    } catch {
      // Ignore storage errors
    }
    setAuthToken(nextSession.token);
    setDemoOpen(false);
    setSession(nextSession);
  }

  function handleLogout() {
    if (session?.mode === 'company' && session.company?.id && session.user?.id && typeof window !== 'undefined') {
      try {
        window.sessionStorage.removeItem(
          `upvendas_company_entry:${session.company.id}:${session.user.id}`
        );
      } catch {
        // Ignore storage errors
      }
    }
    try {
      window.localStorage.removeItem('upvendas_has_session');
    } catch {
      // Ignore storage errors
    }
    setAuthToken(null);
    setSession(null);
    void apiFetch('/api/auth/logout', { method: 'POST', tokenOverride: null }).catch(() => {
      // Ignore network errors when clearing session
    });
  }

  function handleImpersonate(payload: {
    token: string;
    user: CompanyUser;
    company: Company;
    impersonatedBy?: string;
    impersonationReason?: string;
  }) {
    if (!session || session.mode !== 'master') return;
    setAuthToken(payload.token);
    setSession({
      mode: 'company',
      token: payload.token,
      impersonating: true,
      impersonatedBy: payload.impersonatedBy || session.masterEmail,
      impersonationReason: payload.impersonationReason,
      masterTokenBackup: session.token,
      masterEmail: session.masterEmail,
      isRootMaster: session.isRootMaster,
      teamMember: session.teamMember,
      masterPermissions: session.masterPermissions,
      user: payload.user,
      company: payload.company,
    });
  }

  function handleReturnToMaster() {
    if (!session?.masterTokenBackup) {
      handleLogout();
      return;
    }
    const masterToken = session.masterTokenBackup;
    setAuthToken(masterToken);
    void apiFetch('/api/auth/refresh-cookie', {
      method: 'POST',
      tokenOverride: masterToken,
    }).catch(() => {
      // Non-fatal: in-memory token remains active
    });
    setSession({
      mode: 'master',
      token: masterToken,
      masterEmail: session.masterEmail,
      isRootMaster: session.isRootMaster,
      teamMember: session.teamMember,
      masterPermissions: session.masterPermissions,
    });
  }

  function handleCompanyUpdated(updatedCompany: Company) {
    setSession((prev) => (prev ? { ...prev, company: updatedCompany } : prev));
  }

  if (restoringSession) {
    return (
      <div
        role="status"
        aria-label="Restaurando sessão do UP Vendas"
        className="min-h-screen flex bg-[#F4F7FB] dark:bg-slate-950 animate-pulse"
      >
        <div className="hidden lg:flex w-64 shrink-0 flex-col gap-4 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center gap-2.5">
            <img
              src="/logo.jpg"
              alt="UP Vendas"
              className="w-9 h-9 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
            <div className="h-5 w-24 rounded bg-slate-200 dark:bg-slate-700" />
          </div>
          <div className="space-y-2.5 pt-4">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="h-9 rounded-lg bg-slate-200/75 dark:bg-slate-800" />
            ))}
          </div>
        </div>
        <div className="flex-1 flex flex-col min-w-0">
          <div className="h-16 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 lg:px-8 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <img
                src="/logo.jpg"
                alt="UP Vendas"
                className="lg:hidden w-8 h-8 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
              <div className="h-5 w-36 rounded bg-slate-200 dark:bg-slate-700" />
            </div>
            <div className="h-9 w-24 rounded-lg bg-slate-200 dark:bg-slate-700" />
          </div>
          <div className="p-4 lg:p-8 space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-28 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2.5"
                >
                  <div className="h-3.5 w-24 rounded bg-slate-200 dark:bg-slate-700" />
                  <div className="h-7 w-28 rounded bg-slate-300/80 dark:bg-slate-700" />
                </div>
              ))}
            </div>
            <div className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
          </div>
        </div>
      </div>
    );
  }

  if (!session && demoOpen) {
    return (
      <DemoPosScreen
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        onExitDemo={() => setDemoOpen(false)}
        onStartFreeTrial={() => {
          setDemoOpen(false);
          setTimeout(() => {
            document.getElementById('planos')?.scrollIntoView({ behavior: 'smooth' });
          }, 60);
        }}
      />
    );
  }

  if (!session) {
    return (
      <LoginScreen
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        onAuthenticated={handleAuthenticated}
        onOpenDemo={() => setDemoOpen(true)}
        mpReturn={mpReturn}
      />
    );
  }

  if (session.mode === 'master') {
    return (
      <MasterDashboard
        session={session}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        onLogout={handleLogout}
        onImpersonate={handleImpersonate}
      />
    );
  }

  if (session.mode === 'reseller') {
    return (
      <ResellerDashboard
        session={session}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <CompanyShell
      session={session}
      darkMode={darkMode}
      onToggleTheme={() => setDarkMode((d) => !d)}
      onLogout={handleLogout}
      onReturnToMaster={session.impersonating ? handleReturnToMaster : undefined}
      onCompanyUpdated={handleCompanyUpdated}
      initialTab={mpReturn?.tab === 'subscription' || mpReturn ? 'subscription' : undefined}
      mpReturn={mpReturn}
      onClearMpReturn={() => setMpReturn(null)}
    />
  );
}
