import {
  Activity,
  Ban,
  Building2,
  Check,
  CheckCircle2,
  CloudUpload,
  Copy,
  CreditCard,
  Edit3,
  Eye,
  KeyRound,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Moon,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Sun,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { useFirebase } from '../../contexts/FirebaseContext';
import { ApiError, apiFetch, formatBRL, formatDateTime, formatShortDate } from '../../lib/api';
import { CompanyLogo } from '../CompanyLogo';
import { CompanyLogoField } from '../CompanyLogoField';
import {
  UNLIMITED_PLAN_LIMIT,
  formatCompactLimit,
  formatPlanProductsLimit,
  formatPlanSalesLimit,
  formatPlanUsersLimit,
  isUnlimitedLimit,
} from '../../lib/planLimits';
import { syncMasterBillingToFirestore } from '../../services/firebase';
import { FirebaseGoogleAuthError, formatFirebaseAuthError } from '../../services/firebase/authService';
import {
  type AuditLog,
  type AuthSession,
  type BusinessSegment,
  type Company,
  type CompanyStatus,
  type CompanyUser,
  type FeatureFlags,
  type Plan,
  SEGMENT_LABELS,
  type SubscriptionInvoice,
  type SubscriptionStatus,
  type UserRole,
} from '../../types/pos';
import { FullscreenButton } from '../FullscreenButton';

interface MasterDashboardProps {
  session: AuthSession;
  darkMode: boolean;
  onToggleTheme: () => void;
  onLogout: () => void;
  onImpersonate: (payload: { token: string; user: CompanyUser; company: Company }) => void;
}

type MasterTab = 'overview' | 'companies' | 'users' | 'plans' | 'audit';

interface OverviewData {
  metrics: {
    totalCompanies: number;
    activeCompanies: number;
    suspendedCompanies: number;
    blockedCompanies: number;
    totalUsers: number;
    activeUsers: number;
    totalSales: number;
    totalGmv: number;
    mrr: number;
  };
  bySegment: Array<{ segment: BusinessSegment; label: string; companies_count: number; revenue: number }>;
  dailySales: Array<{ date: string; count: number; revenue: number }>;
  topCompanies: Array<{
    id: string;
    trade_name: string;
    segment: BusinessSegment;
    status: CompanyStatus;
    last_access_at: string | null;
    plan_name: string;
    sales_count: number;
    revenue: number;
  }>;
  recentLogs: AuditLog[];
}

interface CompanyDetailsData {
  company: Company;
  users: CompanyUser[];
  recentSales: Array<{
    id: string;
    sale_number: number;
    user_name: string;
    customer_name: string | null;
    total: number;
    payment_method: string;
    status: string;
    created_at: string;
  }>;
  cashRegisters: Array<{
    id: string;
    user_name: string;
    status: string;
    opening_amount: number;
    expected_amount: number;
    closing_amount: number | null;
    opened_at: string;
  }>;
}

const FEATURE_LABELS: Record<keyof FeatureFlags, string> = {
  pos: 'Frente de Caixa (PDV)',
  products: 'Catálogo de Produtos',
  services: 'Cadastro de Serviços',
  inventory: 'Controle de Estoque',
  customers: 'Clientes',
  suppliers: 'Fornecedores',
  employees: 'Gestão de Funcionários',
  cash_register: 'Caixa e Sangrias',
  reports: 'Relatórios e Gráficos',
  custom_branding: 'Personalização Visual',
};

const STATUS_META: Record<CompanyStatus, { label: string; cls: string }> = {
  active: { label: 'Ativa', cls: 'text-emerald-700 dark:text-emerald-400' },
  suspended: { label: 'Suspensa', cls: 'text-amber-700 dark:text-amber-400' },
  blocked: { label: 'Bloqueada', cls: 'text-red-700 dark:text-red-400' },
};

const SUBSCRIPTION_META: Record<SubscriptionStatus, { label: string; cls: string }> = {
  active: { label: 'Assinatura Ativa', cls: 'text-emerald-700 dark:text-emerald-400' },
  trial: { label: 'Em Teste', cls: 'text-sky-700 dark:text-sky-400' },
  pending: { label: 'Pgto. Pendente', cls: 'text-amber-700 dark:text-amber-400' },
  past_due: { label: 'Inadimplente', cls: 'text-red-700 dark:text-red-400' },
  cancelled: { label: 'Cancelada', cls: 'text-slate-500 dark:text-slate-400' },
};

interface MasterInvoiceRow extends SubscriptionInvoice {
  company_name: string;
}

type InvoiceStatusFilter = 'all' | 'approved' | 'pending' | 'rejected_cancelled';

const MASTER_INVOICE_STATUS_META: Record<SubscriptionInvoice['status'], { label: string; cls: string }> = {
  approved: {
    label: 'Pago',
    cls: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  },
  pending: {
    label: 'Pendente',
    cls: 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  },
  rejected: {
    label: 'Recusado',
    cls: 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800',
  },
  cancelled: {
    label: 'Cancelado',
    cls: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
  },
  refunded: {
    label: 'Reembolsado',
    cls: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
  },
};

const MASTER_BILLING_LABELS: Record<SubscriptionInvoice['billing_type'], string> = {
  pix: 'Pix Mensal',
  recurring: 'Assinatura Recorrente',
  checkout: 'Checkout MP',
};

export const MasterDashboard: React.FC<MasterDashboardProps> = ({
  session,
  darkMode,
  onToggleTheme,
  onLogout,
  onImpersonate,
}) => {
  const { firebaseUser, tenantSession, authError, clearAuthError, signInWithGoogle, signInWithGoogleRedirect } =
    useFirebase();
  const [activeTab, setActiveTab] = useState<MasterTab>(() => {
    try {
      const saved = sessionStorage.getItem('upvendas_master_redirect_tab');
      if (saved === 'plans') {
        sessionStorage.removeItem('upvendas_master_redirect_tab');
        return 'plans';
      }
    } catch {
      // Ignore storage access errors
    }
    return 'overview';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [syncingFirestore, setSyncingFirestore] = useState(false);
  const [syncNotice, setSyncNotice] = useState('');
  const [syncError, setSyncError] = useState('');
  const [canRetryRedirect, setCanRetryRedirect] = useState(false);
  const [pendingSyncInvoices, setPendingSyncInvoices] = useState<number>(0);

  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [users, setUsers] = useState<CompanyUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [masterInvoices, setMasterInvoices] = useState<MasterInvoiceRow[]>([]);

  const [searchCompany, setSearchCompany] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CompanyStatus>('all');
  const [userCompanyFilter, setUserCompanyFilter] = useState('all');
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState<InvoiceStatusFilter>('all');
  const [invoiceSearch, setInvoiceSearch] = useState('');

  // Modals & Drawers
  const [companyModalOpen, setCompanyModalOpen] = useState(false);
  const [editingCompany, setEditingCompany] = useState<Company | null>(null);
  const [detailsDrawer, setDetailsDrawer] = useState<CompanyDetailsData | null>(null);
  const [createdCredentials, setCreatedCredentials] = useState<{
    companyName: string;
    username: string;
    password: string;
  } | null>(null);
  const [copiedCred, setCopiedCred] = useState(false);

  const [userModalOpen, setUserModalOpen] = useState(false);
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<Plan | null>(null);

  // Company Form State
  const [cTradeName, setCTradeName] = useState('');
  const [cLegalName, setCLegalName] = useState('');
  const [cDocument, setCDocument] = useState('');
  const [cSegment, setCSegment] = useState<BusinessSegment>('supermercado');
  const [cEmail, setCEmail] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cAddress, setCAddress] = useState('');
  const [cPlanId, setCPlanId] = useState('plan_profissional');
  const [cMaxUsers, setCMaxUsers] = useState(3);
  const [cMaxProducts, setCMaxProducts] = useState(1000);
  const [cThemeColor, setCThemeColor] = useState('#0f766e');
  const [cLogoUrl, setCLogoUrl] = useState('');
  const [cOwnerName, setCOwnerName] = useState('');
  const [cUsername, setCUsername] = useState('');
  const [cPassword, setCPassword] = useState('');
  const [cFeatures, setCFeatures] = useState<FeatureFlags>({
    pos: true,
    products: true,
    services: true,
    inventory: true,
    customers: true,
    suppliers: true,
    employees: true,
    cash_register: true,
    reports: true,
    custom_branding: true,
  });
  const [saving, setSaving] = useState(false);

  // User Form State
  const [uCompanyId, setUCompanyId] = useState('');
  const [uName, setUName] = useState('');
  const [uUsername, setUUsername] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [uRole, setURole] = useState<UserRole>('manager');

  // Plan Form State
  const [pName, setPName] = useState('');
  const [pPrice, setPPrice] = useState(79.9);
  const [pMaxUsers, setPMaxUsers] = useState(3);
  const [pMaxProducts, setPMaxProducts] = useState(1000);
  const [pMaxSales, setPMaxSales] = useState(2500);
  const [pDesc, setPDesc] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [ov, comps, pls, usrs, logs, syncQueue, invoicesList] = await Promise.all([
        apiFetch<OverviewData>('/api/master/overview'),
        apiFetch<Company[]>('/api/master/companies'),
        apiFetch<Plan[]>('/api/master/plans'),
        apiFetch<CompanyUser[]>('/api/master/users'),
        apiFetch<AuditLog[]>('/api/master/audit-logs'),
        apiFetch<{ plans: Plan[]; companies: Company[]; invoices: SubscriptionInvoice[] }>(
          '/api/mercadopago/master/sync-queue'
        ).catch(() => null),
        apiFetch<MasterInvoiceRow[]>('/api/mercadopago/master/invoices').catch(() => []),
      ]);
      if (!Array.isArray(comps) || !Array.isArray(pls) || !Array.isArray(usrs) || !Array.isArray(logs)) {
        throw new Error('Resposta inesperada ao carregar dados da plataforma.');
      }
      if (ov && typeof ov === 'object' && ov.metrics) {
        setOverview({
          ...ov,
          bySegment: Array.isArray(ov.bySegment) ? ov.bySegment : [],
          dailySales: Array.isArray(ov.dailySales) ? ov.dailySales : [],
          topCompanies: Array.isArray(ov.topCompanies) ? ov.topCompanies : [],
          recentLogs: Array.isArray(ov.recentLogs) ? ov.recentLogs : [],
        });
      } else {
        setOverview(null);
      }
      setCompanies(comps);
      setPlans(pls);
      setUsers(usrs);
      setAuditLogs(logs);
      setPendingSyncInvoices(syncQueue?.invoices?.length || 0);
      setMasterInvoices(Array.isArray(invoicesList) ? invoicesList : []);
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : 'Erro ao carregar dados da plataforma.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const executeFirestoreSync = useCallback(async () => {
    const queue = await apiFetch<{ plans: Plan[]; companies: Company[]; invoices: SubscriptionInvoice[] }>(
      '/api/mercadopago/master/sync-queue'
    );
    const synced = await syncMasterBillingToFirestore(queue);
    await apiFetch('/api/mercadopago/master/mark-synced', {
      method: 'POST',
      body: JSON.stringify({
        companyIds: synced.syncedCompanies,
        invoiceIds: synced.syncedInvoices,
      }),
    });
    setSyncNotice(
      `Sincronizado no Firestore: ${synced.syncedPlans} plano(s), ${synced.syncedCompanies.length} empresa(s) e ${synced.syncedInvoices.length} fatura(s).`
    );
    await loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!authError) return;
    try {
      sessionStorage.removeItem('upvendas_master_pending_sync');
      sessionStorage.removeItem('upvendas_master_redirect_tab');
    } catch {
      // Ignore storage errors
    }
    setActiveTab('plans');
    setSyncError(authError);
    setError(authError);
    clearAuthError();
  }, [authError, clearAuthError]);

  useEffect(() => {
    if (!tenantSession?.isMaster) return;
    let hasPendingSync = false;
    try {
      hasPendingSync = sessionStorage.getItem('upvendas_master_pending_sync') === '1';
      if (hasPendingSync) {
        sessionStorage.removeItem('upvendas_master_pending_sync');
        sessionStorage.removeItem('upvendas_master_redirect_tab');
      }
    } catch {
      hasPendingSync = false;
    }
    if (!hasPendingSync) return;

    setActiveTab('plans');
    setSyncingFirestore(true);
    setSyncError('');
    setError('');
    void executeFirestoreSync()
      .catch((err) => {
        const msg = err instanceof ApiError || err instanceof Error ? err.message : 'Erro ao sincronizar com o Firestore.';
        setSyncError(msg);
        setError(msg);
      })
      .finally(() => {
        setSyncingFirestore(false);
      });
  }, [executeFirestoreSync, tenantSession?.isMaster]);

  async function handleConnectAndSyncFirestore() {
    setSyncingFirestore(true);
    setError('');
    setSyncError('');
    setSyncNotice('');
    setCanRetryRedirect(false);
    try {
      let currentTenant = tenantSession;
      if (!firebaseUser || !currentTenant) {
        try {
          sessionStorage.setItem('upvendas_master_redirect_tab', 'plans');
          sessionStorage.setItem('upvendas_master_pending_sync', '1');
        } catch {
          // Ignore storage errors
        }
        currentTenant = await signInWithGoogle();
        if (!currentTenant) {
          setSyncNotice('Redirecionando para o login seguro do Google na mesma janela...');
          return;
        }
        try {
          sessionStorage.removeItem('upvendas_master_pending_sync');
          sessionStorage.removeItem('upvendas_master_redirect_tab');
        } catch {
          // Ignore storage errors
        }
      }
      if (!currentTenant?.isMaster) {
        throw new Error('Sua conta Google autenticada não possui permissão Master em /admins/{uid}.');
      }

      await executeFirestoreSync();
    } catch (err) {
      try {
        sessionStorage.removeItem('upvendas_master_pending_sync');
        sessionStorage.removeItem('upvendas_master_redirect_tab');
      } catch {
        // Ignore storage errors
      }
      const msg =
        err instanceof FirebaseGoogleAuthError || err instanceof ApiError || err instanceof Error
          ? err.message
          : formatFirebaseAuthError(err);
      setSyncError(msg);
      setError(msg);
      if (err instanceof FirebaseGoogleAuthError && err.canRetryWithRedirect) {
        setCanRetryRedirect(true);
      }
    } finally {
      setSyncingFirestore(false);
    }
  }

  async function handleGoogleRedirectFallback() {
    setSyncingFirestore(true);
    setError('');
    setSyncError('');
    setSyncNotice('Redirecionando para o login seguro do Google...');
    setCanRetryRedirect(false);
    try {
      try {
        sessionStorage.setItem('upvendas_master_redirect_tab', 'plans');
        sessionStorage.setItem('upvendas_master_pending_sync', '1');
      } catch {
        // Ignore storage errors
      }
      await signInWithGoogleRedirect();
    } catch (err) {
      try {
        sessionStorage.removeItem('upvendas_master_pending_sync');
        sessionStorage.removeItem('upvendas_master_redirect_tab');
      } catch {
        // Ignore storage errors
      }
      const msg = err instanceof Error ? err.message : formatFirebaseAuthError(err);
      setSyncNotice('');
      setSyncError(msg);
      setError(msg);
      setSyncingFirestore(false);
    }
  }

  function openNewCompanyModal() {
    setEditingCompany(null);
    setCTradeName('');
    setCLegalName('');
    setCDocument('');
    setCSegment('supermercado');
    setCEmail('');
    setCPhone('');
    setCAddress('');
    const defaultPlan = safePlans.find((p) => p.slug === 'profissional') || safePlans[0];
    setCPlanId(defaultPlan?.id || 'plan_profissional');
    setCMaxUsers(defaultPlan?.max_users || 3);
    setCMaxProducts(defaultPlan?.max_products || 1000);
    setCThemeColor('#0f766e');
    setCLogoUrl('');
    setCOwnerName('');
    setCUsername('');
    setCPassword('');
    setCFeatures(
      defaultPlan?.default_features || {
        pos: true,
        products: true,
        services: true,
        inventory: true,
        customers: true,
        suppliers: true,
        employees: true,
        cash_register: true,
        reports: true,
        custom_branding: true,
      }
    );
    setCompanyModalOpen(true);
  }

  function openEditCompanyModal(comp: Company) {
    setEditingCompany(comp);
    setCTradeName(comp.trade_name);
    setCLegalName(comp.name);
    setCDocument(comp.document);
    setCSegment(comp.segment);
    setCEmail(comp.email);
    setCPhone(comp.phone);
    setCAddress(comp.address);
    setCPlanId(comp.plan_id);
    setCMaxUsers(comp.max_users);
    setCMaxProducts(comp.max_products);
    setCThemeColor(comp.theme_color);
    setCLogoUrl(comp.logo_url || '');
    setCFeatures({ ...comp.features });
    setCompanyModalOpen(true);
  }

  function handlePlanSelectionInCompanyForm(planId: string) {
    setCPlanId(planId);
    const found = safePlans.find((p) => p.id === planId);
    if (found) {
      setCMaxUsers(found.max_users);
      setCMaxProducts(found.max_products);
      setCFeatures({ ...found.default_features });
    }
  }

  async function handleSaveCompany(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (editingCompany) {
        await apiFetch(`/api/master/companies/${editingCompany.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            trade_name: cTradeName,
            name: cLegalName || cTradeName,
            document: cDocument,
            segment: cSegment,
            email: cEmail,
            phone: cPhone,
            address: cAddress,
            plan_id: cPlanId,
            max_users: Number(cMaxUsers),
            max_products: Number(cMaxProducts),
            theme_color: cThemeColor,
            logo_url: cLogoUrl.trim(),
            features: cFeatures,
          }),
        });
        setCompanyModalOpen(false);
      } else {
        const res = await apiFetch<{
          company: Company;
          credentials: { username: string; password: string; owner_name: string };
        }>('/api/master/companies', {
          method: 'POST',
          body: JSON.stringify({
            trade_name: cTradeName,
            name: cLegalName || cTradeName,
            document: cDocument,
            segment: cSegment,
            email: cEmail,
            phone: cPhone,
            address: cAddress,
            plan_id: cPlanId,
            max_users: Number(cMaxUsers),
            max_products: Number(cMaxProducts),
            theme_color: cThemeColor,
            logo_url: cLogoUrl.trim(),
            features: cFeatures,
            owner_name: cOwnerName || 'Administrador',
            username: cUsername || undefined,
            password: cPassword || undefined,
          }),
        });
        setCompanyModalOpen(false);
        setCreatedCredentials({
          companyName: res.company.trade_name,
          username: res.credentials.username,
          password: res.credentials.password,
        });
      }
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar empresa.');
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateCompanyStatus(comp: Company, status: CompanyStatus) {
    try {
      await apiFetch(`/api/master/companies/${comp.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao atualizar status.');
    }
  }

  async function handleDeleteCompany(comp: Company) {
    try {
      await apiFetch(`/api/master/companies/${comp.id}`, { method: 'DELETE' });
      if (detailsDrawer?.company.id === comp.id) {
        setDetailsDrawer(null);
      }
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao excluir empresa.');
    }
  }

  async function handleOpenDetails(comp: Company) {
    try {
      const data = await apiFetch<CompanyDetailsData>(`/api/master/companies/${comp.id}/details`);
      setDetailsDrawer(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao consultar detalhes.');
    }
  }

  async function handleImpersonateCompany(companyId: string) {
    try {
      const res = await apiFetch<{
        token: string;
        user: CompanyUser;
        company: Company;
      }>(`/api/master/companies/${companyId}/impersonate`, { method: 'POST' });
      if (!res?.token || !res.user || !res.company) {
        throw new Error('Resposta inválida ao acessar painel da empresa.');
      }
      onImpersonate(res);
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : 'Erro ao acessar painel da empresa.');
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await apiFetch<{ user: CompanyUser; generatedPassword: string }>('/api/master/users', {
        method: 'POST',
        body: JSON.stringify({
          company_id: uCompanyId,
          name: uName,
          username: uUsername,
          password: uPassword || undefined,
          role: uRole,
        }),
      });
      setUserModalOpen(false);
      setCreatedCredentials({
        companyName: safeCompanies.find((c) => c.id === uCompanyId)?.trade_name || 'Empresa',
        username: res.user.username,
        password: res.generatedPassword,
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao criar usuário.');
    } finally {
      setSaving(false);
    }
  }

  async function handleResetUserPassword(u: CompanyUser) {
    try {
      const res = await apiFetch<{ user: CompanyUser; generatedPassword?: string }>(`/api/master/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ resetPassword: true }),
      });
      if (res.generatedPassword) {
        setCreatedCredentials({
          companyName: u.company_name || 'Empresa',
          username: u.username,
          password: res.generatedPassword,
        });
      }
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao redefinir senha.');
    }
  }

  async function handleToggleUserActive(u: CompanyUser) {
    try {
      await apiFetch(`/api/master/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !u.active }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao alterar usuário.');
    }
  }

  function openPlanModal(plan?: Plan) {
    if (plan) {
      setEditingPlan(plan);
      setPName(plan.name);
      setPPrice(plan.price_monthly);
      setPMaxUsers(plan.max_users);
      setPMaxProducts(plan.max_products);
      setPMaxSales(plan.max_monthly_sales);
      setPDesc(plan.description);
    } else {
      setEditingPlan(null);
      setPName('');
      setPPrice(79.9);
      setPMaxUsers(3);
      setPMaxProducts(1000);
      setPMaxSales(2500);
      setPDesc('');
    }
    setPlanModalOpen(true);
  }

  async function handleSavePlan(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingPlan) {
        await apiFetch(`/api/master/plans/${editingPlan.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: pName,
            price_monthly: Number(pPrice),
            max_users: Number(pMaxUsers),
            max_products: Number(pMaxProducts),
            max_monthly_sales: Number(pMaxSales),
            description: pDesc,
          }),
        });
      } else {
        await apiFetch('/api/master/plans', {
          method: 'POST',
          body: JSON.stringify({
            name: pName,
            price_monthly: Number(pPrice),
            max_users: Number(pMaxUsers),
            max_products: Number(pMaxProducts),
            max_monthly_sales: Number(pMaxSales),
            description: pDesc,
          }),
        });
      }
      setPlanModalOpen(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar plano.');
    } finally {
      setSaving(false);
    }
  }

  const safeCompanies = Array.isArray(companies) ? companies : [];
  const safePlans = Array.isArray(plans) ? plans : [];
  const safeUsers = Array.isArray(users) ? users : [];
  const safeAuditLogs = Array.isArray(auditLogs) ? auditLogs : [];
  const safeMasterInvoices = Array.isArray(masterInvoices) ? masterInvoices : [];

  const invoiceCounts = {
    all: safeMasterInvoices.length,
    approved: safeMasterInvoices.filter((inv) => inv.status === 'approved').length,
    pending: safeMasterInvoices.filter((inv) => inv.status === 'pending').length,
    rejected_cancelled: safeMasterInvoices.filter(
      (inv) => inv.status === 'rejected' || inv.status === 'cancelled' || inv.status === 'refunded'
    ).length,
  };

  const filteredInvoices = safeMasterInvoices.filter((inv) => {
    const matchesStatus =
      invoiceStatusFilter === 'all'
        ? true
        : invoiceStatusFilter === 'approved'
          ? inv.status === 'approved'
          : invoiceStatusFilter === 'pending'
            ? inv.status === 'pending'
            : inv.status === 'rejected' || inv.status === 'cancelled' || inv.status === 'refunded';
    const q = invoiceSearch.trim().toLowerCase();
    const matchesSearch =
      !q ||
      (inv.company_name || '').toLowerCase().includes(q) ||
      (inv.plan_name || '').toLowerCase().includes(q) ||
      (inv.id || '').toLowerCase().includes(q) ||
      (inv.mp_payment_id || '').toLowerCase().includes(q);
    return matchesStatus && matchesSearch;
  });

  const filteredCompanies = safeCompanies.filter((c) => {
    const matchesStatus = statusFilter === 'all' || c.status === statusFilter;
    const q = searchCompany.trim().toLowerCase();
    const matchesSearch =
      !q ||
      (c.trade_name || '').toLowerCase().includes(q) ||
      (c.name || '').toLowerCase().includes(q) ||
      (c.document || '').toLowerCase().includes(q) ||
      (SEGMENT_LABELS[c.segment] || '').toLowerCase().includes(q);
    return matchesStatus && matchesSearch;
  });

  const filteredUsers = safeUsers.filter((u) => userCompanyFilter === 'all' || u.company_id === userCompanyFilter);

  const navItems: Array<{ id: MasterTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Visão Geral', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'companies', label: 'Empresas', icon: <Building2 className="w-4 h-4" /> },
    { id: 'users', label: 'Usuários e Acessos', icon: <Users className="w-4 h-4" /> },
    { id: 'plans', label: 'Planos e Limites', icon: <CreditCard className="w-4 h-4" /> },
    { id: 'audit', label: 'Atividade e Logs', icon: <Activity className="w-4 h-4" /> },
  ];

  const dailySales = Array.isArray(overview?.dailySales) ? overview.dailySales : [];
  const bySegment = Array.isArray(overview?.bySegment) ? overview.bySegment : [];
  const topCompanies = Array.isArray(overview?.topCompanies) ? overview.topCompanies : [];
  const maxDailyRevenue = Math.max(1, ...(dailySales.length > 0 ? dailySales.map((d) => d.revenue) : [1]));

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex bg-[#F8FAFC] dark:bg-slate-950 text-[#0F172A] dark:text-slate-100">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-slate-200 dark:border-slate-800">
          <img
            src="/logo.jpg"
            alt="Up Vendas"
            className="w-9 h-9 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shadow-xs shrink-0"
          />
          <div className="min-w-0">
            <div className="font-display font-extrabold text-sm text-[#0F172A] dark:text-slate-100 truncate">
              Up Vendas
            </div>
            <div className="text-xs font-medium text-[#334155] dark:text-slate-400 truncate">Administração SaaS</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0F172A] dark:bg-emerald-700 text-white'
                    : 'text-[#334155] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-[#0F172A]'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="text-xs font-medium text-[#334155] dark:text-slate-400 truncate">
            {session.masterEmail || 'Proprietário da Plataforma'}
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sair do Painel</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-64 bg-white dark:bg-slate-900 h-full flex flex-col border-r border-slate-200 dark:border-slate-800 z-10">
            <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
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
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-[#334155] dark:text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-semibold ${
                    activeTab === item.id
                      ? 'bg-[#0F172A] dark:bg-emerald-700 text-white'
                      : 'text-[#334155] dark:text-slate-300'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </nav>
            <div className="p-4 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={onLogout}
                className="w-full flex items-center justify-center gap-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-slate-200"
              >
                <LogOut className="w-4 h-4" />
                <span>Sair</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <header className="h-16 px-4 lg:px-8 flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-200"
              aria-label="Abrir menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <img
              src="/logo.jpg"
              alt="Up Vendas"
              className="lg:hidden w-7 h-7 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
            <div className="text-sm font-semibold text-[#334155] dark:text-slate-400 truncate">
              Painel Master <span aria-hidden="true">/</span>{' '}
              <span className="text-[#0F172A] dark:text-slate-100 font-bold">
                {navItems.find((n) => n.id === activeTab)?.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={loadAll}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Atualizar</span>
            </button>
            <FullscreenButton />
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{darkMode ? 'Claro' : 'Escuro'}</span>
            </button>
            <button
              type="button"
              onClick={openNewCompanyModal}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Nova Empresa</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-8 space-y-6 overflow-y-auto">
          {error && (
            <div className="p-4 rounded-lg border border-red-300 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-sm font-medium text-red-800 dark:text-red-300 flex items-center justify-between gap-4">
              <span>{error}</span>
              <button type="button" onClick={() => setError('')} className="text-xs font-bold underline">
                Fechar
              </button>
            </div>
          )}

          {/* OVERVIEW TAB */}
          {activeTab === 'overview' && overview && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
                  <div className="text-xs font-bold text-[#334155] dark:text-slate-400">Empresas Cadastradas</div>
                  <div className="mt-2 font-display text-2xl font-extrabold text-[#0F172A] dark:text-slate-100 tabular-nums">
                    {overview.metrics.totalCompanies}
                  </div>
                  <div className="mt-2 text-xs font-medium text-[#334155] dark:text-slate-400 tabular-nums">
                    {overview.metrics.activeCompanies} ativas · {overview.metrics.suspendedCompanies} suspensas ·{' '}
                    {overview.metrics.blockedCompanies} bloqueadas
                  </div>
                </div>

                <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
                  <div className="text-xs font-bold text-[#334155] dark:text-slate-400">Receita Recorrente (MRR)</div>
                  <div className="mt-2 font-display text-2xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatBRL(overview.metrics.mrr)}
                  </div>
                  <div className="mt-2 text-xs font-medium text-[#334155] dark:text-slate-400">
                    Base mensal das assinaturas ativas
                  </div>
                </div>

                <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
                  <div className="text-xs font-bold text-[#334155] dark:text-slate-400">
                    Volume Transacionado (GMV)
                  </div>
                  <div className="mt-2 font-display text-2xl font-extrabold text-[#0F172A] dark:text-slate-100 tabular-nums">
                    {formatBRL(overview.metrics.totalGmv)}
                  </div>
                  <div className="mt-2 text-xs font-medium text-[#334155] dark:text-slate-400 tabular-nums">
                    {overview.metrics.totalSales} vendas concluídas na plataforma
                  </div>
                </div>

                <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
                  <div className="text-xs font-bold text-[#334155] dark:text-slate-400">Usuários na Plataforma</div>
                  <div className="mt-2 font-display text-2xl font-extrabold text-[#0F172A] dark:text-slate-100 tabular-nums">
                    {overview.metrics.totalUsers}
                  </div>
                  <div className="mt-2 text-xs font-medium text-[#334155] dark:text-slate-400 tabular-nums">
                    {overview.metrics.activeUsers} operadores e gestores ativos
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Daily GMV Chart */}
                <div className="lg:col-span-7 p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
                  <div className="flex items-center justify-between mb-6">
                    <div>
                      <h2 className="font-display text-base font-extrabold text-[#0F172A] dark:text-slate-100">
                        Movimentação Diária (Últimos Dias)
                      </h2>
                      <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400">
                        Soma das vendas concluídas em todas as empresas
                      </p>
                    </div>
                  </div>
                  {dailySales.length === 0 ? (
                    <div className="h-48 flex items-center justify-center text-xs font-medium text-[#334155] dark:text-slate-400">
                      Nenhuma venda registrada ainda.
                    </div>
                  ) : (
                    <div className="h-52 flex items-end gap-2 pt-4">
                      {dailySales.map((d) => {
                        const pct = Math.max(8, Math.round((d.revenue / maxDailyRevenue) * 100));
                        return (
                          <div key={d.date} className="flex-1 flex flex-col items-center gap-2 min-w-0 group">
                            <div className="text-xs font-mono font-semibold tabular-nums text-[#334155] dark:text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity truncate">
                              {formatBRL(d.revenue)}
                            </div>
                            <div className="w-full flex items-end justify-center h-36">
                              <div
                                style={{ height: `${pct}%` }}
                                className="w-full max-w-[32px] rounded-t-md bg-emerald-600 dark:bg-emerald-500 transition-all"
                                title={`${formatShortDate(d.date)}: ${formatBRL(d.revenue)} (${d.count} vendas)`}
                              />
                            </div>
                            <div className="text-xs font-mono font-medium text-[#334155] dark:text-slate-400">
                              {formatShortDate(d.date)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Segment Breakdown */}
                <div className="lg:col-span-5 p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
                  <h2 className="font-display text-base font-extrabold text-[#0F172A] dark:text-slate-100 mb-1">
                    Desempenho por Segmento
                  </h2>
                  <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400 mb-5">
                    Distribuição de empresas e faturamento por nicho
                  </p>
                  <div className="space-y-4">
                    {bySegment.map((seg) => {
                      const pct =
                        overview.metrics.totalGmv > 0
                          ? Math.round((seg.revenue / overview.metrics.totalGmv) * 100)
                          : 0;
                      return (
                        <div key={seg.segment} className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs sm:text-sm">
                            <span className="font-bold text-[#0F172A] dark:text-slate-200">
                              {seg.label} ({seg.companies_count})
                            </span>
                            <span className="font-mono font-semibold tabular-nums text-[#334155] dark:text-slate-300">
                              {formatBRL(seg.revenue)}
                            </span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              style={{ width: `${Math.max(4, pct)}%` }}
                              className="h-full bg-emerald-600 dark:bg-emerald-500 rounded-full"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Top Companies Table */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <h2 className="font-display text-base font-extrabold text-[#0F172A] dark:text-slate-100">
                    Ranking de Empresas e Último Acesso
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('companies')}
                    className="text-xs sm:text-sm font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    Ver todas as empresas
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 text-xs font-bold uppercase tracking-wider text-[#334155] dark:text-slate-300">
                        <th className="py-3 px-6">Empresa</th>
                        <th className="py-3 px-4">Segmento</th>
                        <th className="py-3 px-4">Plano</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Último Acesso</th>
                        <th className="py-3 px-4 text-right">Vendas</th>
                        <th className="py-3 px-6 text-right">Faturamento</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                      {topCompanies.map((c) => (
                        <tr key={c.id} className="hover:bg-[#F8FAFC] dark:hover:bg-slate-800/40">
                          <td className="py-3 px-6 font-bold text-[#0F172A] dark:text-slate-100">{c.trade_name}</td>
                          <td className="py-3 px-4 text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400">
                            {SEGMENT_LABELS[c.segment] || c.segment}
                          </td>
                          <td className="py-3 px-4 text-xs sm:text-sm font-medium text-[#0F172A] dark:text-slate-200">
                            {c.plan_name}
                          </td>
                          <td className={`py-3 px-4 text-xs font-bold ${STATUS_META[c.status].cls}`}>
                            {STATUS_META[c.status].label}
                          </td>
                          <td className="py-3 px-4 text-xs font-mono font-medium text-[#334155] dark:text-slate-400">
                            {formatDateTime(c.last_access_at)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold text-[#0F172A] dark:text-slate-200 tabular-nums">
                            {c.sales_count}
                          </td>
                          <td className="py-3 px-6 text-right font-mono tabular-nums font-bold text-[#0F172A] dark:text-slate-100">
                            {formatBRL(c.revenue)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* COMPANIES TAB */}
          {activeTab === 'companies' && (
            <div className="space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-[#334155] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchCompany}
                    onChange={(e) => setSearchCompany(e.target.value)}
                    placeholder="Buscar por empresa, CNPJ/CPF ou segmento..."
                    className="w-full pl-9 pr-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 placeholder:text-slate-500 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div className="flex items-center gap-1 p-1 bg-slate-200/80 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 self-start">
                  {(['all', 'active', 'suspended', 'blocked'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                        statusFilter === st
                          ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-100 shadow-xs'
                          : 'text-[#334155] dark:text-slate-400 hover:text-[#0F172A]'
                      }`}
                    >
                      {st === 'all' ? 'Todas' : STATUS_META[st].label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 text-xs font-bold uppercase tracking-wider text-[#334155] dark:text-slate-300">
                        <th className="py-3 px-5">Empresa</th>
                        <th className="py-3 px-4">Segmento / Plano</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Último Acesso</th>
                        <th className="py-3 px-4 text-right">Faturamento</th>
                        <th className="py-3 px-5 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                      {filteredCompanies.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-sm font-medium text-[#334155] dark:text-slate-400">
                            Nenhuma empresa encontrada com os filtros atuais.
                          </td>
                        </tr>
                      ) : (
                        filteredCompanies.map((comp) => (
                          <tr key={comp.id} className="hover:bg-[#F8FAFC] dark:hover:bg-slate-800/40">
                            <td className="py-3.5 px-5">
                              <div className="flex items-center gap-3">
                                <CompanyLogo
                                  logoUrl={comp.logo_url}
                                  logoInitials={comp.logo_initials}
                                  tradeName={comp.trade_name}
                                  themeColor={comp.theme_color}
                                  size="md"
                                />
                                <div className="min-w-0">
                                  <div className="font-bold text-[#0F172A] dark:text-slate-100 truncate">
                                    {comp.trade_name}
                                  </div>
                                  <div className="text-xs font-medium text-[#334155] dark:text-slate-400 truncate">
                                    {comp.document || comp.email || comp.name}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200">
                                {SEGMENT_LABELS[comp.segment] || comp.segment}
                              </div>
                              <div className="text-xs font-medium text-[#334155] dark:text-slate-400 tabular-nums">
                                {comp.plan_name} · {comp.users_count}/{formatCompactLimit(comp.max_users)} usuários ·{' '}
                                {comp.products_count} itens
                              </div>
                            </td>
                            <td className="py-3.5 px-4">
                              <div className={`text-xs font-bold ${STATUS_META[comp.status].cls}`}>
                                {STATUS_META[comp.status].label}
                              </div>
                              <div
                                className={`text-xs font-semibold mt-0.5 ${
                                  SUBSCRIPTION_META[comp.subscription_status || 'active'].cls
                                }`}
                              >
                                {SUBSCRIPTION_META[comp.subscription_status || 'active'].label}
                                {comp.subscription_expires_at ? ` · até ${formatShortDate(comp.subscription_expires_at)}` : ''}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-xs font-mono font-medium text-[#334155] dark:text-slate-400">
                              {formatDateTime(comp.last_access_at)}
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <div className="font-mono tabular-nums font-bold text-[#0F172A] dark:text-slate-100">
                                {formatBRL(comp.total_revenue)}
                              </div>
                              <div className="text-xs font-medium text-[#334155] dark:text-slate-400 tabular-nums">
                                {comp.sales_count} vendas
                              </div>
                            </td>
                            <td className="py-3.5 px-5">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleImpersonateCompany(comp.id)}
                                  title="Acessar painel desta empresa"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
                                >
                                  <LogIn className="w-3.5 h-3.5" />
                                  <span>Acessar</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenDetails(comp)}
                                  title="Ver vendas, caixa e usuários"
                                  className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditCompanyModal(comp)}
                                  title="Editar empresa, recursos e limites"
                                  className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                {comp.status === 'active' ? (
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateCompanyStatus(comp, 'suspended')}
                                    title="Suspender empresa"
                                    className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30 cursor-pointer"
                                  >
                                    <PauseCircle className="w-3.5 h-3.5" />
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateCompanyStatus(comp, 'active')}
                                    title="Ativar empresa"
                                    className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer"
                                  >
                                    <PlayCircle className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {comp.status !== 'blocked' && (
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateCompanyStatus(comp, 'blocked')}
                                    title="Bloquear empresa"
                                    className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                                  >
                                    <Ban className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleDeleteCompany(comp)}
                                  title="Excluir empresa"
                                  className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* USERS TAB */}
          {activeTab === 'users' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <select
                    value={userCompanyFilter}
                    onChange={(e) => setUserCompanyFilter(e.target.value)}
                    className="px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  >
                    <option value="all">Todas as empresas ({safeUsers.length})</option>
                    {safeCompanies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.trade_name}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setUCompanyId(safeCompanies[0]?.id || '');
                    setUName('');
                    setUUsername('');
                    setUPassword('');
                    setURole('manager');
                    setUserModalOpen(true);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white text-xs sm:text-sm font-bold cursor-pointer self-start"
                >
                  <Plus className="w-4 h-4" />
                  <span>Novo Usuário</span>
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 text-xs font-bold uppercase tracking-wider text-[#334155] dark:text-slate-300">
                        <th className="py-3 px-5">Nome / Login</th>
                        <th className="py-3 px-4">Empresa</th>
                        <th className="py-3 px-4">Perfil</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Último Login</th>
                        <th className="py-3 px-5 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                      {filteredUsers.map((u) => (
                        <tr key={u.id} className="hover:bg-[#F8FAFC] dark:hover:bg-slate-800/40">
                          <td className="py-3 px-5">
                            <div className="font-bold text-[#0F172A] dark:text-slate-100">{u.name}</div>
                            <div className="text-xs font-mono font-medium text-[#334155] dark:text-slate-400">
                              @{u.username}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-200">
                            {u.company_name}
                          </td>
                          <td className="py-3 px-4 text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-300 capitalize">
                            {u.role}
                          </td>
                          <td className="py-3 px-4 text-xs sm:text-sm font-bold">
                            <span className={u.active ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}>
                              {u.active ? 'Ativo' : 'Inativo'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-xs font-mono font-medium text-[#334155] dark:text-slate-400">
                            {formatDateTime(u.last_login_at)}
                          </td>
                          <td className="py-3 px-5 text-right space-x-2">
                            <button
                              type="button"
                              onClick={() => handleResetUserPassword(u)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              <span>Gerar Nova Senha</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleUserActive(u)}
                              className="px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              {u.active ? 'Desativar' : 'Ativar'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* PLANS TAB */}
          {activeTab === 'plans' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-slate-100">
                    Planos, Limites e Assinaturas
                  </h2>
                  <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400">
                    Defina limites de usuários, produtos, vendas mensais e preço para cobranças no Mercado Pago.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openPlanModal()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white text-xs sm:text-sm font-bold cursor-pointer self-start"
                >
                  <Plus className="w-4 h-4" />
                  <span>Novo Plano</span>
                </button>
              </div>

              {/* Firestore Billing Sync Panel */}
              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xs">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-sm font-extrabold text-[#0F172A] dark:text-slate-100">
                      Sincronização de Assinaturas e Faturas no Firestore
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded text-xs font-bold ${
                        tenantSession?.isMaster
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {tenantSession?.isMaster ? 'Google Master Conectado' : 'Autenticação Google Master Necessária'}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400">
                    Publica planos (<span className="font-mono">/planos</span>), vencimento e status de assinatura das{' '}
                    {safeCompanies.length} empresa(s) e {pendingSyncInvoices} fatura(s) pendente(s) no Firestore com
                    regras protegidas.
                  </p>
                  {syncNotice && (
                    <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400 pt-1">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{syncNotice}</span>
                    </div>
                  )}
                  {syncError && (
                    <div className="text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-lg px-3 py-2 mt-1.5">
                      {syncError}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0 self-start lg:self-auto">
                  {canRetryRedirect && !tenantSession?.isMaster && (
                    <button
                      type="button"
                      disabled={syncingFirestore}
                      onClick={() => void handleGoogleRedirectFallback()}
                      className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <LogIn className="w-4 h-4" />
                      <span>Tentar sem Popup</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={syncingFirestore}
                    onClick={() => void handleConnectAndSyncFirestore()}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <CloudUpload className="w-4 h-4" />
                    <span>
                      {syncingFirestore
                        ? 'Sincronizando...'
                        : tenantSession?.isMaster
                          ? 'Sincronizar no Firestore'
                          : 'Conectar Google e Sincronizar'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {safePlans.map((plan) => (
                  <div
                    key={plan.id}
                    className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col justify-between shadow-xs"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-slate-100">
                          {plan.name}
                        </h3>
                        <span className="text-xs font-semibold text-[#334155] dark:text-slate-400 tabular-nums">
                          {plan.company_count || 0} empresas
                        </span>
                      </div>
                      <div className="mt-3 font-display text-2xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatBRL(plan.price_monthly)}
                        <span className="text-xs font-semibold text-[#334155] dark:text-slate-400"> / 30 dias</span>
                      </div>
                      <p className="mt-2 text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400 leading-relaxed">
                        {plan.description}
                      </p>

                      <dl className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs sm:text-sm">
                        <div className="flex justify-between gap-2">
                          <dt className="font-medium text-[#334155] dark:text-slate-400">Limite de usuários</dt>
                          <dd className="font-bold text-[#0F172A] dark:text-slate-100 text-right">
                            {formatPlanUsersLimit(plan.max_users)}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="font-medium text-[#334155] dark:text-slate-400">Limite de produtos/serviços</dt>
                          <dd className="font-bold text-[#0F172A] dark:text-slate-100 text-right">
                            {formatPlanProductsLimit(plan.max_products)}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="font-medium text-[#334155] dark:text-slate-400">Vendas mensais</dt>
                          <dd className="font-bold text-[#0F172A] dark:text-slate-100 text-right">
                            {formatPlanSalesLimit(plan.max_monthly_sales)}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    <button
                      type="button"
                      onClick={() => openPlanModal(plan)}
                      className="mt-6 w-full py-2 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      Editar Limites e Preço
                    </button>
                  </div>
                ))}
              </div>

              {/* Subscription Invoices History */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div>
                    <h3 className="font-display text-base font-extrabold text-[#0F172A] dark:text-slate-100">
                      Histórico de Faturas e Cobranças Mercado Pago
                    </h3>
                    <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400">
                      Acompanhe pagamentos aprovados, pendentes e cancelados/recusados por empresa e vigência.
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[#334155] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={invoiceSearch}
                        onChange={(e) => setInvoiceSearch(e.target.value)}
                        placeholder="Filtrar empresa, fatura ou MP..."
                        className="pl-8 pr-3 py-1.5 text-xs font-medium text-[#0F172A] dark:text-slate-100 placeholder:text-slate-500 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/80 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 self-start">
                      {(
                        [
                          { id: 'all', label: `Todas (${invoiceCounts.all})` },
                          { id: 'approved', label: `Pagas (${invoiceCounts.approved})` },
                          { id: 'pending', label: `Pendentes (${invoiceCounts.pending})` },
                          { id: 'rejected_cancelled', label: `Recusadas / Canceladas (${invoiceCounts.rejected_cancelled})` },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setInvoiceStatusFilter(tab.id)}
                          className={`px-2.5 py-1.5 rounded-md text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                            invoiceStatusFilter === tab.id
                              ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-100 shadow-xs'
                              : 'text-[#334155] dark:text-slate-400 hover:text-[#0F172A]'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 text-xs font-bold uppercase tracking-wider text-[#334155] dark:text-slate-300">
                        <th className="py-3 px-5">Criação / Pgto.</th>
                        <th className="py-3 px-4">Empresa / Fatura</th>
                        <th className="py-3 px-4">Plano / Método</th>
                        <th className="py-3 px-4">Vigência</th>
                        <th className="py-3 px-4 text-right">Valor</th>
                        <th className="py-3 px-5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs sm:text-sm">
                      {filteredInvoices.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-sm font-medium text-[#334155] dark:text-slate-400">
                            Nenhuma fatura encontrada para o filtro selecionado.
                          </td>
                        </tr>
                      ) : (
                        filteredInvoices.map((inv) => {
                          const meta = MASTER_INVOICE_STATUS_META[inv.status] || MASTER_INVOICE_STATUS_META.pending;
                          return (
                            <tr key={inv.id} className="hover:bg-[#F8FAFC] dark:hover:bg-slate-800/40">
                              <td className="py-3 px-5 font-mono text-xs font-medium text-[#334155] dark:text-slate-400 whitespace-nowrap">
                                <div>{formatDateTime(inv.created_at)}</div>
                                {inv.status === 'approved' && inv.updated_at && inv.updated_at !== inv.created_at && (
                                  <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                                    Pago: {formatDateTime(inv.updated_at)}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-4">
                                <div className="font-bold text-[#0F172A] dark:text-slate-100">{inv.company_name}</div>
                                <div className="font-mono text-xs font-medium text-[#334155] dark:text-slate-400">
                                  {inv.id}
                                  {inv.mp_payment_id ? ` · MP #${inv.mp_payment_id}` : ''}
                                </div>
                              </td>
                              <td className="py-3 px-4">
                                <div className="font-bold text-[#0F172A] dark:text-slate-200">{inv.plan_name}</div>
                                <div className="text-xs font-medium text-[#334155] dark:text-slate-400">
                                  {MASTER_BILLING_LABELS[inv.billing_type] || inv.billing_type}
                                </div>
                              </td>
                              <td className="py-3 px-4 font-mono text-xs font-medium text-[#334155] dark:text-slate-400 whitespace-nowrap">
                                {inv.period_start && inv.period_end
                                  ? `${formatShortDate(inv.period_start)} → ${formatShortDate(inv.period_end)}`
                                  : '—'}
                              </td>
                              <td className="py-3 px-4 text-right font-mono font-bold text-[#0F172A] dark:text-slate-100 tabular-nums whitespace-nowrap">
                                {formatBRL(inv.amount)}
                              </td>
                              <td className="py-3 px-5 whitespace-nowrap">
                                <span className={`inline-flex px-2.5 py-0.5 rounded border text-xs font-bold ${meta.cls}`}>
                                  {meta.label}
                                </span>
                                <div className="text-[11px] font-medium text-[#334155] dark:text-slate-400 mt-0.5">
                                  {inv.firestore_synced ? 'Firestore OK' : 'Aguard. sync'}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* AUDIT TAB */}
          {activeTab === 'audit' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                <h2 className="font-display text-base font-extrabold text-[#0F172A] dark:text-slate-100">
                  Histórico de Atividade da Plataforma
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 text-xs font-bold uppercase tracking-wider text-[#334155] dark:text-slate-300">
                      <th className="py-3 px-5">Data / Hora</th>
                      <th className="py-3 px-4">Empresa</th>
                      <th className="py-3 px-4">Responsável</th>
                      <th className="py-3 px-4">Ação</th>
                      <th className="py-3 px-5">Detalhes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs sm:text-sm">
                    {safeAuditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-[#F8FAFC] dark:hover:bg-slate-800/40">
                        <td className="py-3 px-5 font-mono text-xs font-medium text-[#334155] dark:text-slate-400 whitespace-nowrap">
                          {formatDateTime(log.created_at)}
                        </td>
                        <td className="py-3 px-4 font-bold text-[#0F172A] dark:text-slate-100">
                          {log.company_name || 'Plataforma Master'}
                        </td>
                        <td className="py-3 px-4 font-medium text-[#0F172A] dark:text-slate-200">
                          {log.actor_name} <span className="text-[#334155] dark:text-slate-400">· {log.actor_role}</span>
                        </td>
                        <td className="py-3 px-4 font-bold text-[#0F172A] dark:text-slate-100">{log.action}</td>
                        <td className="py-3 px-5 font-medium text-[#334155] dark:text-slate-300">{log.details}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Create / Edit Company Modal */}
      {companyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-slate-100">
                {editingCompany ? `Editar ${editingCompany.trade_name}` : 'Cadastrar Nova Empresa'}
              </h3>
              <button type="button" onClick={() => setCompanyModalOpen(false)} className="p-1.5 text-[#334155] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-slate-100 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCompany} className="mt-5 space-y-5">
              <CompanyLogoField
                logoUrl={cLogoUrl}
                logoInitials={
                  editingCompany?.logo_initials ||
                  cTradeName
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((w) => w[0]?.toUpperCase() || '')
                    .join('') ||
                  'PD'
                }
                tradeName={cTradeName || 'Nova Empresa'}
                themeColor={cThemeColor}
                onChange={setCLogoUrl}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Nome Fantasia *</label>
                  <input
                    required
                    value={cTradeName}
                    onChange={(e) => setCTradeName(e.target.value)}
                    placeholder="Ex: Casa de Carnes Prime"
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Razão Social</label>
                  <input
                    value={cLegalName}
                    onChange={(e) => setCLegalName(e.target.value)}
                    placeholder="Opcional"
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">CNPJ / CPF</label>
                  <input
                    value={cDocument}
                    onChange={(e) => setCDocument(e.target.value)}
                    placeholder="00.000.000/0001-00"
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Segmento / Nicho *</label>
                  <select
                    value={cSegment}
                    onChange={(e) => setCSegment(e.target.value as BusinessSegment)}
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  >
                    {Object.entries(SEGMENT_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">E-mail</label>
                  <input
                    type="email"
                    value={cEmail}
                    onChange={(e) => setCEmail(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Telefone / WhatsApp</label>
                  <input
                    value={cPhone}
                    onChange={(e) => setCPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Plano de Assinatura</label>
                  <select
                    value={cPlanId}
                    onChange={(e) => handlePlanSelectionInCompanyForm(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  >
                    {safePlans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({formatBRL(p.price_monthly)} / 30 dias)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-[#0F172A] dark:text-slate-200">Limite Usuários</label>
                    <label className="inline-flex items-center gap-1 text-xs font-semibold text-[#334155] dark:text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isUnlimitedLimit(cMaxUsers)}
                        onChange={(e) => setCMaxUsers(e.target.checked ? UNLIMITED_PLAN_LIMIT : 3)}
                        className="accent-emerald-600"
                      />
                      <span>Ilimitado</span>
                    </label>
                  </div>
                  <input
                    type="number"
                    min={1}
                    disabled={isUnlimitedLimit(cMaxUsers)}
                    value={cMaxUsers}
                    onChange={(e) => setCMaxUsers(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-[#0F172A] dark:text-slate-200">Limite Produtos</label>
                    <label className="inline-flex items-center gap-1 text-xs font-semibold text-[#334155] dark:text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isUnlimitedLimit(cMaxProducts)}
                        onChange={(e) => setCMaxProducts(e.target.checked ? UNLIMITED_PLAN_LIMIT : 1000)}
                        className="accent-emerald-600"
                      />
                      <span>Ilimitado</span>
                    </label>
                  </div>
                  <input
                    type="number"
                    min={10}
                    disabled={isUnlimitedLimit(cMaxProducts)}
                    value={cMaxProducts}
                    onChange={(e) => setCMaxProducts(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              {!editingCompany && (
                <div className="p-4 rounded-lg bg-[#F8FAFC] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#0F172A] dark:text-slate-100">
                    <Shield className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    <span>Credenciais Iniciais de Acesso do Cliente</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Nome do Responsável</label>
                      <input
                        value={cOwnerName}
                        onChange={(e) => setCOwnerName(e.target.value)}
                        placeholder="Administrador"
                        className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Usuário (auto se vazio)</label>
                      <input
                        value={cUsername}
                        onChange={(e) => setCUsername(e.target.value)}
                        placeholder="empresa.admin"
                        className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Senha (auto se vazia)</label>
                      <input
                        value={cPassword}
                        onChange={(e) => setCPassword(e.target.value)}
                        placeholder="Gerada automaticamente"
                        className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div>
                <div className="text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-2">Módulos Habilitados para esta Empresa</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {(Object.keys(FEATURE_LABELS) as Array<keyof FeatureFlags>).map((key) => (
                    <label
                      key={key}
                      className="flex items-center gap-2 text-xs font-semibold text-[#0F172A] dark:text-slate-200 p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={cFeatures[key]}
                        onChange={(e) => setCFeatures({ ...cFeatures, [key]: e.target.checked })}
                        className="accent-emerald-600"
                      />
                      <span>{FEATURE_LABELS[key]}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setCompanyModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold cursor-pointer"
                >
                  {saving ? 'Salvando...' : editingCompany ? 'Salvar Alterações' : 'Criar Empresa e Gerar Acesso'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Generated Credentials Modal */}
      {createdCredentials && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-slate-100">Credenciais Geradas</h3>
              <button type="button" onClick={() => setCreatedCredentials(null)} className="p-1 text-[#334155] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-slate-100 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400">
              Entregue estes dados de acesso para <strong className="text-[#0F172A] dark:text-slate-100">{createdCredentials.companyName}</strong>. A senha é exibida
              apenas neste momento por segurança.
            </p>
            <div className="p-4 rounded-lg bg-[#F8FAFC] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 font-mono text-sm text-[#0F172A] dark:text-slate-100">
              <div>
                <span className="text-xs font-semibold text-[#334155] dark:text-slate-400 block">Usuário:</span>
                <strong>{createdCredentials.username}</strong>
              </div>
              <div>
                <span className="text-xs font-semibold text-[#334155] dark:text-slate-400 block">Senha:</span>
                <strong>{createdCredentials.password}</strong>
              </div>
            </div>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(
                    `Empresa: ${createdCredentials.companyName}\nUsuário: ${createdCredentials.username}\nSenha: ${createdCredentials.password}`
                  );
                  setCopiedCred(true);
                  setTimeout(() => setCopiedCred(false), 2000);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold cursor-pointer"
              >
                {copiedCred ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copiedCred ? 'Copiado' : 'Copiar Credenciais'}</span>
              </button>
              <button
                type="button"
                onClick={() => setCreatedCredentials(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Company Details Drawer */}
      {detailsDrawer && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50">
          <div className="w-full max-w-xl bg-white dark:bg-slate-900 h-full overflow-y-auto border-l border-slate-200 dark:border-slate-800 p-6 space-y-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-3 min-w-0">
                <CompanyLogo
                  logoUrl={detailsDrawer.company.logo_url}
                  logoInitials={detailsDrawer.company.logo_initials}
                  tradeName={detailsDrawer.company.trade_name}
                  themeColor={detailsDrawer.company.theme_color}
                  size="lg"
                />
                <div className="min-w-0">
                  <h3 className="font-display text-xl font-extrabold text-[#0F172A] dark:text-slate-100 truncate">
                    {detailsDrawer.company.trade_name}
                  </h3>
                  <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400">
                    {SEGMENT_LABELS[detailsDrawer.company.segment]} · Plano {detailsDrawer.company.plan_name} ·{' '}
                    {SUBSCRIPTION_META[detailsDrawer.company.subscription_status || 'active'].label}
                    {detailsDrawer.company.subscription_expires_at
                      ? ` (até ${formatShortDate(detailsDrawer.company.subscription_expires_at)})`
                      : ''}
                  </p>
                </div>
              </div>
              <button type="button" onClick={() => setDetailsDrawer(null)} className="p-1.5 text-[#334155] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-slate-100 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60">
                <div className="text-xs font-semibold text-[#334155] dark:text-slate-400">Faturamento</div>
                <div className="mt-1 font-mono font-extrabold text-[#0F172A] dark:text-slate-100 tabular-nums">
                  {formatBRL(detailsDrawer.company.total_revenue)}
                </div>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60">
                <div className="text-xs font-semibold text-[#334155] dark:text-slate-400">Vendas</div>
                <div className="mt-1 font-mono font-extrabold text-[#0F172A] dark:text-slate-100 tabular-nums">{detailsDrawer.company.sales_count}</div>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60">
                <div className="text-xs font-semibold text-[#334155] dark:text-slate-400">Usuários</div>
                <div className="mt-1 font-mono font-extrabold text-[#0F172A] dark:text-slate-100 tabular-nums">{detailsDrawer.users.length}</div>
              </div>
            </div>

            <div>
              <h4 className="font-display text-sm font-extrabold text-[#0F172A] dark:text-slate-100 mb-2">Usuários da Empresa</h4>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                {detailsDrawer.users.map((u) => (
                  <div key={u.id} className="p-3 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-bold text-[#0F172A] dark:text-slate-100">{u.name}</div>
                      <div className="font-mono font-medium text-[#334155] dark:text-slate-400">@{u.username} · {u.role}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleResetUserPassword(u)}
                      className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Resetar Senha
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="font-display text-sm font-extrabold text-[#0F172A] dark:text-slate-100 mb-2">Últimas Vendas</h4>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                {detailsDrawer.recentSales.length === 0 ? (
                  <div className="p-4 text-xs font-medium text-[#334155] dark:text-slate-400">Nenhuma venda registrada.</div>
                ) : (
                  detailsDrawer.recentSales.map((s) => (
                    <div key={s.id} className="p-3 flex items-center justify-between text-xs">
                      <div>
                        <div className="font-bold text-[#0F172A] dark:text-slate-100">
                          Venda #{s.sale_number} · {s.payment_method}
                        </div>
                        <div className="font-medium text-[#334155] dark:text-slate-400">
                          {s.user_name} · {formatDateTime(s.created_at)}
                        </div>
                      </div>
                      <div className="font-mono font-bold text-[#0F172A] dark:text-slate-100 tabular-nums">{formatBRL(s.total)}</div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={() => handleImpersonateCompany(detailsDrawer.company.id)}
                className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold cursor-pointer"
              >
                Acessar Painel Completo da Empresa
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New User Modal */}
      {userModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-slate-100">Criar Usuário em Empresa</h3>
              <button type="button" onClick={() => setUserModalOpen(false)} className="p-1 text-[#334155] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-slate-100 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateUser} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Empresa *</label>
                <select
                  required
                  value={uCompanyId}
                  onChange={(e) => setUCompanyId(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  {safeCompanies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.trade_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Nome Completo *</label>
                <input
                  required
                  value={uName}
                  onChange={(e) => setUName(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Usuário de Login *</label>
                <input
                  required
                  value={uUsername}
                  onChange={(e) => setUUsername(e.target.value)}
                  placeholder="ex: joao.caixa"
                  className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Perfil</label>
                <select
                  value={uRole}
                  onChange={(e) => setURole(e.target.value as UserRole)}
                  className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  <option value="owner">Proprietário / Admin</option>
                  <option value="manager">Gerente</option>
                  <option value="cashier">Operador de Caixa</option>
                  <option value="stockist">Estoquista</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Senha (opcional — gera automática)</label>
                <input
                  value={uPassword}
                  onChange={(e) => setUPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setUserModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold cursor-pointer"
                >
                  Criar Usuário
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Plan Modal */}
      {planModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-slate-100">{editingPlan ? 'Editar Plano' : 'Novo Plano'}</h3>
              <button type="button" onClick={() => setPlanModalOpen(false)} className="p-1 text-[#334155] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-slate-100 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSavePlan} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Nome do Plano *</label>
                <input
                  required
                  value={pName}
                  onChange={(e) => setPName(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Valor / 30 dias (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={pPrice}
                    onChange={(e) => setPPrice(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-[#0F172A] dark:text-slate-200">Máx. Usuários</label>
                    <label className="inline-flex items-center gap-1 text-xs font-semibold text-[#334155] dark:text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isUnlimitedLimit(pMaxUsers)}
                        onChange={(e) => setPMaxUsers(e.target.checked ? UNLIMITED_PLAN_LIMIT : 3)}
                        className="accent-emerald-600"
                      />
                      <span>Ilimitado</span>
                    </label>
                  </div>
                  <input
                    type="number"
                    min={1}
                    disabled={isUnlimitedLimit(pMaxUsers)}
                    value={pMaxUsers}
                    onChange={(e) => setPMaxUsers(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-[#0F172A] dark:text-slate-200">Máx. Produtos/Serv.</label>
                    <label className="inline-flex items-center gap-1 text-xs font-semibold text-[#334155] dark:text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isUnlimitedLimit(pMaxProducts)}
                        onChange={(e) => setPMaxProducts(e.target.checked ? UNLIMITED_PLAN_LIMIT : 1000)}
                        className="accent-emerald-600"
                      />
                      <span>Ilimitado</span>
                    </label>
                  </div>
                  <input
                    type="number"
                    min={10}
                    disabled={isUnlimitedLimit(pMaxProducts)}
                    value={pMaxProducts}
                    onChange={(e) => setPMaxProducts(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-[#0F172A] dark:text-slate-200">Vendas / Mês</label>
                    <label className="inline-flex items-center gap-1 text-xs font-semibold text-[#334155] dark:text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isUnlimitedLimit(pMaxSales)}
                        onChange={(e) => setPMaxSales(e.target.checked ? UNLIMITED_PLAN_LIMIT : 2500)}
                        className="accent-emerald-600"
                      />
                      <span>Ilimitado</span>
                    </label>
                  </div>
                  <input
                    type="number"
                    min={50}
                    disabled={isUnlimitedLimit(pMaxSales)}
                    value={pMaxSales}
                    onChange={(e) => setPMaxSales(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Descrição</label>
                <textarea
                  rows={2}
                  value={pDesc}
                  onChange={(e) => setPDesc(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPlanModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold cursor-pointer"
                >
                  Salvar Plano
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
