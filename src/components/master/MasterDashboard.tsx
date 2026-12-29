import {
  Activity,
  AlertTriangle,
  Ban,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  CloudUpload,
  Copy,
  CreditCard,
  Download,
  Edit3,
  Eye,
  Handshake,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogIn,
  LogOut,
  Menu,
  Moon,
  PackagePlus,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useFirebase } from '../../contexts/FirebaseContext';
import { ApiError, apiFetch, formatBRL, formatDateTime, formatShortDate, getAuthToken } from '../../lib/api';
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
  FULL_PLATFORM_TEAM_PERMISSIONS,
  type FeatureFlags,
  PLATFORM_TEAM_ROLE_LABELS,
  type Plan,
  type PlatformTeamMember,
  type PlatformTeamPermissions,
  type PlatformTeamRole,
  RESELLER_CREDIT_PLANS,
  type Reseller,
  type ResellerCreditPlanSlug,
  SEGMENT_GROUPS,
  SEGMENT_LABELS,
  type SubscriptionInvoice,
  type SubscriptionStatus,
  type UserRole,
  defaultPermissionsForTeamRole,
} from '../../types/pos';
import { FullscreenButton } from '../FullscreenButton';
import { MasterResellersTab } from './MasterResellersTab';

interface MasterDashboardProps {
  session: AuthSession;
  darkMode: boolean;
  onToggleTheme: () => void;
  onLogout: () => void;
  onImpersonate: (payload: {
    token: string;
    user: CompanyUser;
    company: Company;
    impersonatedBy?: string;
    impersonationReason?: string;
  }) => void;
}

type MasterTab = 'overview' | 'companies' | 'users' | 'plans' | 'resellers' | 'team' | 'audit';
type CompanyQueueFilter = 'all' | 'trial' | 'expiring_7d' | 'expired' | 'cancelled' | 'inactive_14d' | 'sample';

interface SyncSummary {
  total: number;
  approved: number;
  pending: number;
  rejected: number;
  cancelled: number;
  refunded: number;
  rejected_cancelled: number;
  unsynced: number;
  last_sync_at: string | null;
  last_sync_error: string;
}

interface BillingSettingsState {
  billing_grace_days: number;
  last_sync_at: string | null;
  last_sync_error: string;
}

interface BillingSweepResult {
  dry_run: boolean;
  executed_at: string;
  grace_days: number;
  checked_companies: number;
  marked_past_due: number;
  suspended_after_grace: number;
  notices_registered: number;
  external_messaging_configured: boolean;
  actions: Array<{
    company_id: string;
    trade_name: string;
    action: string;
    days_diff: number;
    subscription_status: string;
    subscription_expires_at: string | null;
    message: string;
    delivery_channel: string;
  }>;
}

interface TwoFaStatusState {
  enabled: boolean;
  recovery_codes_remaining: number;
  account_label: string;
}

interface OverviewData {
  metrics: {
    totalCompanies: number;
    activeCompanies: number;
    trialCompanies: number;
    expiredCompanies: number;
    cancelledCompanies: number;
    suspendedCompanies: number;
    blockedCompanies: number;
    sampleCompanies: number;
    expiringIn7Days: number;
    inactive14Days: number;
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
  cancelled: { label: 'Cancelada', cls: 'text-slate-700 dark:text-slate-400' },
};

const INITIAL_SUB_STATUS_OPTIONS: Array<{ value: 'active' | 'trial' | 'pending'; label: string }> = [
  { value: 'active', label: 'Ativa' },
  { value: 'trial', label: 'Em teste / Cortesia' },
  { value: 'pending', label: 'Pendente' },
];

function defaultExpiryDateInput(daysAhead = 30): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isSampleCompany(c: Company): boolean {
  return Boolean(c.is_sample) || c.id.startsWith('comp_sample_');
}

function getExpiryDaysDiff(expiresAt: string | null | undefined): number | null {
  if (!expiresAt) return null;
  const ms = Date.parse(expiresAt);
  if (!Number.isFinite(ms)) return null;
  const nowStart = new Date();
  nowStart.setHours(0, 0, 0, 0);
  const target = new Date(ms);
  target.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - nowStart.getTime()) / (24 * 60 * 60 * 1000));
}

function isCompanyInactive14d(c: Company): boolean {
  if (c.status !== 'active' || c.subscription_status === 'cancelled') return false;
  const fourteenDaysAgoMs = Date.now() - 14 * 24 * 60 * 60 * 1000;
  const lastAccessMs = c.last_access_at ? Date.parse(c.last_access_at) : NaN;
  const lastSaleMs = c.last_sale_at ? Date.parse(c.last_sale_at) : NaN;
  const createdMs = c.created_at ? Date.parse(c.created_at) : NaN;
  const lastActivityMs = Math.max(
    Number.isFinite(lastAccessMs) ? lastAccessMs : 0,
    Number.isFinite(lastSaleMs) ? lastSaleMs : 0
  );
  const effectiveRefMs = lastActivityMs > 0 ? lastActivityMs : Number.isFinite(createdMs) ? createdMs : Date.now();
  return effectiveRefMs < fourteenDaysAgoMs;
}

function generateClientPassword(length = 12): string {
  const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789@#';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += charset[bytes[i] % charset.length];
  }
  return out;
}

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

const TEAM_ROLE_META: Record<
  PlatformTeamRole,
  { label: string; badgeCls: string; summary: string }
> = {
  suporte: {
    label: 'Suporte',
    badgeCls:
      'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800',
    summary: 'Consulta empresas, assinaturas, usuários e logs; acesso suporte ao painel do cliente.',
  },
  operacao: {
    label: 'Operação',
    badgeCls:
      'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
    summary: 'Cria e edita empresas, altera status, gerencia planos e sincroniza faturas.',
  },
  admin_equipe: {
    label: 'Admin da Equipe',
    badgeCls:
      'bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800',
    summary: 'Gestão ampla da plataforma e da equipe interna, sem alterar credenciais do Master raiz.',
  },
};

const TEAM_PERMISSION_ITEMS: Array<{
  key: keyof PlatformTeamPermissions;
  label: string;
  hint: string;
}> = [
  { key: 'overview', label: 'Visão Geral', hint: 'Métricas SaaS, MRR e ranking' },
  { key: 'companies_read', label: 'Consultar Empresas', hint: 'Listar lojas e ver detalhes' },
  { key: 'companies_write', label: 'Criar / Editar Empresas', hint: 'Cadastrar, editar e suspender/ativar' },
  { key: 'companies_impersonate', label: 'Acesso Suporte (PDV)', hint: 'Entrar no painel da empresa cliente' },
  { key: 'companies_delete', label: 'Excluir Empresas', hint: 'Remoção definitiva de loja' },
  { key: 'users_read', label: 'Consultar Usuários Clientes', hint: 'Listar contas das lojas' },
  { key: 'users_write', label: 'Gerenciar Usuários Clientes', hint: 'Criar e ativar/desativar contas' },
  { key: 'users_reset_password', label: 'Redefinir Senhas', hint: 'Gerar nova senha para clientes e revendedores' },
  { key: 'plans_read', label: 'Consultar Planos', hint: 'Visualizar planos e limites' },
  { key: 'plans_write', label: 'Editar Planos e Limites', hint: 'Criar e alterar preços/limites' },
  { key: 'billing_read', label: 'Consultar Faturas MP', hint: 'Histórico de cobranças Mercado Pago' },
  { key: 'billing_sync', label: 'Sincronizar Firestore', hint: 'Publicar fila de assinaturas e rodar vencimento' },
  { key: 'audit_read', label: 'Auditoria e Logs', hint: 'Histórico de ações e exportação CSV' },
  { key: 'team_manage', label: 'Gerenciar Equipe Interna', hint: 'Cadastrar e editar equipe Up Vendas' },
];

export const MasterDashboard: React.FC<MasterDashboardProps> = ({
  session,
  darkMode,
  onToggleTheme,
  onLogout,
  onImpersonate,
}) => {
  const { firebaseUser, tenantSession, authError, clearAuthError, signInWithGoogle, signInWithGoogleRedirect } =
    useFirebase();
  const isRootMaster = session.isRootMaster !== false && !session.teamMember;
  const activeTeamMember = session.teamMember || null;
  const masterPermissions = useMemo<PlatformTeamPermissions>(() => {
    if (isRootMaster) {
      return { ...FULL_PLATFORM_TEAM_PERMISSIONS };
    }
    return activeTeamMember?.permissions || session.masterPermissions || defaultPermissionsForTeamRole('suporte');
  }, [isRootMaster, activeTeamMember, session.masterPermissions]);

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
  const [syncSummary, setSyncSummary] = useState<SyncSummary | null>(null);
  const [billingSettings, setBillingSettings] = useState<BillingSettingsState | null>(null);
  const [billingGraceInput, setBillingGraceInput] = useState<string>('5');
  const [savingBillingSettings, setSavingBillingSettings] = useState(false);
  const [runningSweep, setRunningSweep] = useState(false);
  const [sweepResult, setSweepResult] = useState<BillingSweepResult | null>(null);
  const [sweepConfirmOpen, setSweepConfirmOpen] = useState(false);
  const [standardizingPlanId, setStandardizingPlanId] = useState<string | null>(null);
  const [planNotice, setPlanNotice] = useState('');

  // 2FA (TOTP) state
  const [twoFaStatus, setTwoFaStatus] = useState<TwoFaStatusState | null>(null);
  const [twoFaModalOpen, setTwoFaModalOpen] = useState(false);
  const [twoFaSetupData, setTwoFaSetupData] = useState<{ secret: string; otpauth_uri: string; account_label: string } | null>(null);
  const [twoFaVerifyCode, setTwoFaVerifyCode] = useState('');
  const [twoFaRecoveryCodes, setTwoFaRecoveryCodes] = useState<string[]>([]);
  const [twoFaDisableCode, setTwoFaDisableCode] = useState('');
  const [twoFaBusy, setTwoFaBusy] = useState(false);
  const [twoFaError, setTwoFaError] = useState('');
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Impersonation reason modal
  const [impersonateTarget, setImpersonateTarget] = useState<Company | null>(null);
  const [impersonateReason, setImpersonateReason] = useState('');
  const [impersonateError, setImpersonateError] = useState('');
  const [impersonatingNow, setImpersonatingNow] = useState(false);

  // Audit filters
  const [auditFilters, setAuditFilters] = useState({
    q: '',
    actor: '',
    companyId: 'all',
    action: '',
    from: '',
    to: '',
  });
  const [auditLoading, setAuditLoading] = useState(false);
  const [exportingAudit, setExportingAudit] = useState(false);

  const [seedModalOpen, setSeedModalOpen] = useState(false);
  const [seedingSamples, setSeedingSamples] = useState(false);
  const [seedResult, setSeedResult] = useState<{
    total_segments: number;
    created_companies: number;
    existing_companies: number;
    created_categories: number;
    created_products: number;
  } | null>(null);
  const [catalogSeedTarget, setCatalogSeedTarget] = useState<Company | null>(null);
  const [seedingCatalog, setSeedingCatalog] = useState(false);
  const [catalogSeedResult, setCatalogSeedResult] = useState<{
    company_id: string;
    trade_name: string;
    segment: BusinessSegment;
    was_empty: boolean;
    created_categories: number;
    created_products: number;
    skipped_products: number;
    total_catalog_items: number;
  } | null>(null);

  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [users, setUsers] = useState<CompanyUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [masterInvoices, setMasterInvoices] = useState<MasterInvoiceRow[]>([]);
  const [teamMembers, setTeamMembers] = useState<PlatformTeamMember[]>([]);
  const [resellers, setResellers] = useState<Reseller[]>([]);

  const [searchCompany, setSearchCompany] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CompanyStatus>('all');
  const [companyQueueFilter, setCompanyQueueFilter] = useState<CompanyQueueFilter>('all');
  const [userCompanyFilter, setUserCompanyFilter] = useState('all');
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState<InvoiceStatusFilter>('all');
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [teamSearch, setTeamSearch] = useState('');
  const [teamRoleFilter, setTeamRoleFilter] = useState<'all' | PlatformTeamRole>('all');
  const [teamStatusFilter, setTeamStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  // Modals & Drawers
  const [companyModalOpen, setCompanyModalOpen] = useState(false);
  const [editingCompany, setEditingCompany] = useState<Company | null>(null);
  const [detailsDrawer, setDetailsDrawer] = useState<CompanyDetailsData | null>(null);
  const [createdCredentials, setCreatedCredentials] = useState<{
    companyName: string;
    username: string;
    password: string;
    title?: string;
    accountLabel?: string;
    planName?: string;
    subscriptionStatus?: SubscriptionStatus;
    expiresAt?: string | null;
    hasInternalNotes?: boolean;
  } | null>(null);
  const [copiedCred, setCopiedCred] = useState(false);

  const [userModalOpen, setUserModalOpen] = useState(false);
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<Plan | null>(null);
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [editingTeamMember, setEditingTeamMember] = useState<PlatformTeamMember | null>(null);
  const [deleteTeamTarget, setDeleteTeamTarget] = useState<PlatformTeamMember | null>(null);

  // Company Form State
  const [cTradeName, setCTradeName] = useState('');
  const [cLegalName, setCLegalName] = useState('');
  const [cDocument, setCDocument] = useState('');
  const [cSegment, setCSegment] = useState<BusinessSegment>('supermercado');
  const [cEmail, setCEmail] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cAddress, setCAddress] = useState('');
  const [cPlanId, setCPlanId] = useState('plan_profissional');
  const [cSubStatus, setCSubStatus] = useState<'active' | 'trial' | 'pending'>('active');
  const [cExpiresAt, setCExpiresAt] = useState<string>(() => defaultExpiryDateInput(30));
  const [cInternalNotes, setCInternalNotes] = useState('');
  const [cResellerId, setCResellerId] = useState('');
  const [cCreditPlan, setCCreditPlan] = useState<'' | ResellerCreditPlanSlug>('');
  const [cMaxUsers, setCMaxUsers] = useState(3);
  const [cMaxProducts, setCMaxProducts] = useState(1000);
  const [cIsSample, setCIsSample] = useState(false);
  const [cLimitOverrideReason, setCLimitOverrideReason] = useState('');
  const [cThemeColor, setCThemeColor] = useState('#0f766e');
  const [cLogoUrl, setCLogoUrl] = useState('');
  const [cOwnerName, setCOwnerName] = useState('');
  const [cUsername, setCUsername] = useState('');
  const [cPassword, setCPassword] = useState('');
  const [copiedFormPwd, setCopiedFormPwd] = useState(false);
  const [companyFormError, setCompanyFormError] = useState('');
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

  // Team Form State
  const [tName, setTName] = useState('');
  const [tEmail, setTEmail] = useState('');
  const [tRole, setTRole] = useState<PlatformTeamRole>('suporte');
  const [tPassword, setTPassword] = useState('');
  const [tActive, setTActive] = useState(true);
  const [tPermissions, setTPermissions] = useState<PlatformTeamPermissions>(() =>
    defaultPermissionsForTeamRole('suporte')
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const canOverview = isRootMaster || masterPermissions.overview;
      const canCompanies = isRootMaster || masterPermissions.companies_read;
      const canPlans = isRootMaster || masterPermissions.plans_read || masterPermissions.companies_write;
      const canUsers = isRootMaster || masterPermissions.users_read;
      const canAudit = isRootMaster || masterPermissions.audit_read;
      const canTeam = isRootMaster || masterPermissions.team_manage;
      const canSync = isRootMaster || masterPermissions.billing_sync;
      const canBilling = isRootMaster || masterPermissions.billing_read;

      const [ov, comps, pls, usrs, logs, syncQueue, invoicesList, teamList, resellersList, billingCfg, tfaState] =
        await Promise.all([
          canOverview ? apiFetch<OverviewData>('/api/master/overview') : Promise.resolve(null),
          canCompanies ? apiFetch<Company[]>('/api/master/companies') : Promise.resolve([]),
          canPlans ? apiFetch<Plan[]>('/api/master/plans') : Promise.resolve([]),
          canUsers ? apiFetch<CompanyUser[]>('/api/master/users') : Promise.resolve([]),
          canAudit ? apiFetch<AuditLog[]>('/api/master/audit-logs') : Promise.resolve([]),
          canSync
            ? apiFetch<{ plans: Plan[]; companies: Company[]; invoices: SubscriptionInvoice[]; summary?: SyncSummary }>(
                '/api/mercadopago/master/sync-queue'
              ).catch(() => null)
            : Promise.resolve(null),
          canBilling ? apiFetch<MasterInvoiceRow[]>('/api/mercadopago/master/invoices').catch(() => []) : Promise.resolve([]),
          canTeam ? apiFetch<PlatformTeamMember[]>('/api/master/team').catch(() => []) : Promise.resolve([]),
          canCompanies ? apiFetch<Reseller[]>('/api/master/resellers').catch(() => []) : Promise.resolve([]),
          canBilling ? apiFetch<BillingSettingsState>('/api/master/billing/settings').catch(() => null) : Promise.resolve(null),
          apiFetch<TwoFaStatusState>('/api/master/security/2fa/status').catch(() => null),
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
      const nextSummary = syncQueue?.summary || null;
      setSyncSummary(nextSummary);
      setPendingSyncInvoices(nextSummary ? nextSummary.unsynced : syncQueue?.invoices?.length || 0);
      setMasterInvoices(Array.isArray(invoicesList) ? invoicesList : []);
      setTeamMembers(Array.isArray(teamList) ? teamList : []);
      setResellers(Array.isArray(resellersList) ? resellersList : []);
      if (billingCfg) {
        setBillingSettings(billingCfg);
        setBillingGraceInput(String(billingCfg.billing_grace_days));
      }
      if (tfaState) {
        setTwoFaStatus(tfaState);
      }
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : 'Erro ao carregar dados da plataforma.');
    } finally {
      setLoading(false);
    }
  }, [isRootMaster, masterPermissions]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleConfirmSeedSamples = useCallback(async () => {
    if (seedingSamples) return;
    setSeedingSamples(true);
    setError('');
    setSeedResult(null);
    try {
      const summary = await apiFetch<{
        total_segments: number;
        created_companies: number;
        existing_companies: number;
        created_categories: number;
        created_products: number;
      }>('/api/master/companies/seed-samples', { method: 'POST' });
      setSeedResult(summary);
      setSeedModalOpen(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao criar empresas de exemplo por segmento.');
      setSeedModalOpen(false);
    } finally {
      setSeedingSamples(false);
    }
  }, [seedingSamples, loadAll]);

  const handleConfirmSeedCompanyCatalog = useCallback(async () => {
    if (!catalogSeedTarget || seedingCatalog) return;
    setSeedingCatalog(true);
    setError('');
    setCatalogSeedResult(null);
    try {
      const summary = await apiFetch<{
        company_id: string;
        trade_name: string;
        segment: BusinessSegment;
        was_empty: boolean;
        created_categories: number;
        created_products: number;
        skipped_products: number;
        total_catalog_items: number;
      }>(`/api/master/companies/${catalogSeedTarget.id}/seed-catalog`, { method: 'POST' });
      setCatalogSeedResult(summary);
      setCatalogSeedTarget(null);
      setDetailsDrawer((prev) =>
        prev && prev.company.id === summary.company_id
          ? {
              ...prev,
              company: {
                ...prev.company,
                products_count: summary.total_catalog_items,
              },
            }
          : prev
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao popular produtos de exemplo da empresa.');
      setCatalogSeedTarget(null);
    } finally {
      setSeedingCatalog(false);
    }
  }, [catalogSeedTarget, seedingCatalog, loadAll]);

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
      void apiFetch('/api/mercadopago/master/sync-error', {
        method: 'POST',
        body: JSON.stringify({ message: msg }),
      }).catch(() => {});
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
    setCSubStatus('active');
    setCExpiresAt(defaultExpiryDateInput(30));
    setCInternalNotes('');
    setCResellerId('');
    setCCreditPlan('');
    setCMaxUsers(defaultPlan?.max_users || 3);
    setCMaxProducts(defaultPlan?.max_products || 1000);
    setCIsSample(false);
    setCLimitOverrideReason('');
    setCThemeColor('#0f766e');
    setCLogoUrl('');
    setCOwnerName('');
    setCUsername('');
    setCPassword('');
    setCopiedFormPwd(false);
    setCompanyFormError('');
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
    const currentSub = comp.subscription_status;
    setCSubStatus(currentSub === 'trial' || currentSub === 'pending' ? currentSub : 'active');
    setCExpiresAt(comp.subscription_expires_at ? comp.subscription_expires_at.slice(0, 10) : defaultExpiryDateInput(30));
    setCInternalNotes(comp.internal_notes || '');
    setCResellerId(comp.reseller_id || '');
    setCCreditPlan(comp.credit_plan || '');
    setCMaxUsers(comp.max_users);
    setCMaxProducts(comp.max_products);
    setCIsSample(isSampleCompany(comp));
    setCLimitOverrideReason(comp.limit_override_reason || '');
    setCThemeColor(comp.theme_color);
    setCLogoUrl(comp.logo_url || '');
    setCompanyFormError('');
    setCopiedFormPwd(false);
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
    setCompanyFormError('');
    setError('');
    if (!editingCompany && cPassword.trim() && cPassword.trim().length < 6) {
      setCompanyFormError('A senha inicial deve possuir ao menos 6 caracteres.');
      return;
    }
    setSaving(true);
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
            subscription_status: cSubStatus,
            subscription_expires_at: cExpiresAt || undefined,
            internal_notes: cInternalNotes,
            reseller_id: cResellerId || null,
            credit_plan: cCreditPlan || null,
            max_users: Number(cMaxUsers),
            max_products: Number(cMaxProducts),
            is_sample: cIsSample,
            limit_override_reason: cLimitOverrideReason.trim(),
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
            subscription_status: cSubStatus,
            subscription_expires_at: cExpiresAt || undefined,
            internal_notes: cInternalNotes,
            reseller_id: cResellerId || null,
            credit_plan: cCreditPlan || null,
            max_users: Number(cMaxUsers),
            max_products: Number(cMaxProducts),
            is_sample: cIsSample,
            limit_override_reason: cLimitOverrideReason.trim(),
            theme_color: cThemeColor,
            logo_url: cLogoUrl.trim(),
            features: cFeatures,
            owner_name: cOwnerName || 'Administrador',
            username: cUsername || undefined,
            password: cPassword.trim() || undefined,
          }),
        });
        setCompanyModalOpen(false);
        setCreatedCredentials({
          title: 'Empresa Cadastrada com Sucesso',
          companyName: res.company.trade_name,
          username: res.credentials.username,
          password: res.credentials.password,
          planName: res.company.plan_name || safePlans.find((p) => p.id === res.company.plan_id)?.name,
          subscriptionStatus: res.company.subscription_status || cSubStatus,
          expiresAt: res.company.subscription_expires_at || null,
          hasInternalNotes: Boolean(res.company.internal_notes?.trim()),
        });
      }
      await loadAll();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Erro ao salvar empresa.';
      setCompanyFormError(msg);
      setError(msg);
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

  function requestImpersonateCompany(comp: Company) {
    setImpersonateTarget(comp);
    setImpersonateReason('');
    setImpersonateError('');
  }

  async function confirmImpersonateCompany(e: React.FormEvent) {
    e.preventDefault();
    if (!impersonateTarget) return;
    const reason = impersonateReason.trim();
    if (reason.length < 5) {
      setImpersonateError('Informe um motivo curto (mínimo 5 caracteres) para registrar na auditoria.');
      return;
    }
    setImpersonatingNow(true);
    setImpersonateError('');
    try {
      const res = await apiFetch<{
        token: string;
        user: CompanyUser;
        company: Company;
        impersonatedBy?: string;
        impersonationReason?: string;
      }>(`/api/master/companies/${impersonateTarget.id}/impersonate`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      if (!res?.token || !res.user || !res.company) {
        throw new Error('Resposta inválida ao acessar painel da empresa.');
      }
      setImpersonateTarget(null);
      setImpersonateReason('');
      onImpersonate(res);
    } catch (err) {
      setImpersonateError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Erro ao acessar painel da empresa.'
      );
    } finally {
      setImpersonatingNow(false);
    }
  }

  async function handleSaveBillingGraceDays(e: React.FormEvent) {
    e.preventDefault();
    const num = Number(billingGraceInput);
    if (!Number.isFinite(num) || num < 0 || num > 60) {
      setError('Informe um prazo de carência entre 0 e 60 dias.');
      return;
    }
    setSavingBillingSettings(true);
    setError('');
    setPlanNotice('');
    try {
      const res = await apiFetch<{ billing_grace_days: number }>('/api/master/billing/settings', {
        method: 'PATCH',
        body: JSON.stringify({ billing_grace_days: num }),
      });
      setBillingSettings((prev) =>
        prev
          ? { ...prev, billing_grace_days: res.billing_grace_days }
          : { billing_grace_days: res.billing_grace_days, last_sync_at: null, last_sync_error: '' }
      );
      setPlanNotice(`Prazo de carência atualizado para ${res.billing_grace_days} dia(s).`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar prazo de carência.');
    } finally {
      setSavingBillingSettings(false);
    }
  }

  async function handleRunBillingSweep(dryRun: boolean) {
    setRunningSweep(true);
    setError('');
    setPlanNotice('');
    try {
      const res = await apiFetch<BillingSweepResult>('/api/master/billing/run-sweep', {
        method: 'POST',
        body: JSON.stringify({ dryRun }),
      });
      setSweepResult(res);
      setSweepConfirmOpen(false);
      if (!dryRun) {
        setPlanNotice(
          `Rotina executada: ${res.marked_past_due} vencida(s), ${res.suspended_after_grace} suspensa(s), ${res.notices_registered} aviso(s) registrado(s) em auditoria.`
        );
        await loadAll();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao executar rotina de vencimento.');
      setSweepConfirmOpen(false);
    } finally {
      setRunningSweep(false);
    }
  }

  async function handleStandardizePlanLimits(plan: Plan) {
    setStandardizingPlanId(plan.id);
    setError('');
    setPlanNotice('');
    try {
      const res = await apiFetch<{ updated_companies: number; plan_name: string }>(
        `/api/master/plans/${plan.id}/standardize-limits`,
        { method: 'POST' }
      );
      setPlanNotice(
        `Limites do plano "${res.plan_name}" aplicados em ${res.updated_companies} empresa(s) sem exceção manual registrada.`
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao padronizar limites do plano.');
    } finally {
      setStandardizingPlanId(null);
    }
  }

  function buildAuditQueryString(overrides?: Partial<typeof auditFilters>): string {
    const f = { ...auditFilters, ...(overrides || {}) };
    const params = new URLSearchParams();
    if (f.q.trim()) params.set('q', f.q.trim());
    if (f.actor.trim()) params.set('actor', f.actor.trim());
    if (f.companyId && f.companyId !== 'all') params.set('companyId', f.companyId);
    if (f.action.trim()) params.set('action', f.action.trim());
    if (f.from) params.set('from', f.from);
    if (f.to) params.set('to', f.to);
    return params.toString();
  }

  async function handleFilterAuditLogs(overrides?: Partial<typeof auditFilters>) {
    setAuditLoading(true);
    setError('');
    try {
      const qs = buildAuditQueryString(overrides);
      const list = await apiFetch<AuditLog[]>(`/api/master/audit-logs${qs ? `?${qs}` : ''}`);
      setAuditLogs(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao filtrar logs de auditoria.');
    } finally {
      setAuditLoading(false);
    }
  }

  async function handleExportAuditCsv() {
    setExportingAudit(true);
    setError('');
    try {
      const qs = buildAuditQueryString();
      const token = getAuthToken();
      const res = await fetch(`/api/master/audit-logs/export${qs ? `?${qs}` : ''}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        credentials: 'include',
      });
      if (!res.ok) {
        throw new Error('Não foi possível exportar o CSV de auditoria.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `auditoria-upvendas-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao exportar CSV.');
    } finally {
      setExportingAudit(false);
    }
  }

  async function handleOpenTwoFaModal() {
    setTwoFaError('');
    setTwoFaSetupData(null);
    setTwoFaVerifyCode('');
    setTwoFaDisableCode('');
    setTwoFaRecoveryCodes([]);
    setTwoFaModalOpen(true);
    try {
      const status = await apiFetch<TwoFaStatusState>('/api/master/security/2fa/status');
      setTwoFaStatus(status);
    } catch {
      // Keep cached status
    }
  }

  async function handleStartTwoFaSetup() {
    setTwoFaBusy(true);
    setTwoFaError('');
    try {
      const res = await apiFetch<{ secret: string; otpauth_uri: string; account_label: string }>(
        '/api/master/security/2fa/setup',
        { method: 'POST' }
      );
      setTwoFaSetupData(res);
      setTwoFaVerifyCode('');
    } catch (err) {
      setTwoFaError(err instanceof ApiError ? err.message : 'Erro ao iniciar configuração 2FA.');
    } finally {
      setTwoFaBusy(false);
    }
  }

  async function handleEnableTwoFa(e: React.FormEvent) {
    e.preventDefault();
    setTwoFaBusy(true);
    setTwoFaError('');
    try {
      const res = await apiFetch<{ enabled: boolean; recovery_codes: string[] }>(
        '/api/master/security/2fa/enable',
        { method: 'POST', body: JSON.stringify({ code: twoFaVerifyCode.trim() }) }
      );
      setTwoFaRecoveryCodes(Array.isArray(res.recovery_codes) ? res.recovery_codes : []);
      setTwoFaSetupData(null);
      setTwoFaVerifyCode('');
      setTwoFaStatus((prev) => ({
        enabled: true,
        recovery_codes_remaining: res.recovery_codes?.length || 0,
        account_label: prev?.account_label || session.masterEmail || 'Conta',
      }));
    } catch (err) {
      setTwoFaError(err instanceof ApiError ? err.message : 'Código 2FA inválido.');
    } finally {
      setTwoFaBusy(false);
    }
  }

  async function handleDisableTwoFa(e: React.FormEvent) {
    e.preventDefault();
    setTwoFaBusy(true);
    setTwoFaError('');
    try {
      await apiFetch('/api/master/security/2fa/disable', {
        method: 'POST',
        body: JSON.stringify({ code: twoFaDisableCode.trim() }),
      });
      setTwoFaDisableCode('');
      setTwoFaRecoveryCodes([]);
      setTwoFaStatus((prev) => ({
        enabled: false,
        recovery_codes_remaining: 0,
        account_label: prev?.account_label || session.masterEmail || 'Conta',
      }));
    } catch (err) {
      setTwoFaError(err instanceof ApiError ? err.message : 'Código inválido para desativar 2FA.');
    } finally {
      setTwoFaBusy(false);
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

  function openNewTeamModal() {
    setEditingTeamMember(null);
    setTName('');
    setTEmail('');
    setTRole('suporte');
    setTPassword('');
    setTActive(true);
    setTPermissions(defaultPermissionsForTeamRole('suporte'));
    setTeamModalOpen(true);
  }

  function openEditTeamModal(member: PlatformTeamMember) {
    setEditingTeamMember(member);
    setTName(member.name);
    setTEmail(member.email);
    setTRole(member.role);
    setTPassword('');
    setTActive(member.active);
    setTPermissions({ ...member.permissions });
    setTeamModalOpen(true);
  }

  function handleSelectTeamRole(nextRole: PlatformTeamRole) {
    setTRole(nextRole);
    setTPermissions(defaultPermissionsForTeamRole(nextRole));
  }

  async function handleSaveTeamMember(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (editingTeamMember) {
        const res = await apiFetch<{ member: PlatformTeamMember; generatedPassword?: string }>(
          `/api/master/team/${editingTeamMember.id}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              name: tName,
              email: tEmail,
              role: tRole,
              active: tActive,
              permissions: tPermissions,
              ...(tPassword.trim() ? { password: tPassword.trim() } : {}),
            }),
          }
        );
        setTeamModalOpen(false);
        if (res.generatedPassword) {
          setCreatedCredentials({
            title: 'Senha da Equipe Atualizada',
            accountLabel: 'E-mail de acesso:',
            companyName: `${res.member.name} (Equipe Up Vendas)`,
            username: res.member.email,
            password: res.generatedPassword,
          });
        }
      } else {
        const res = await apiFetch<{ member: PlatformTeamMember; generatedPassword: string }>('/api/master/team', {
          method: 'POST',
          body: JSON.stringify({
            name: tName,
            email: tEmail,
            role: tRole,
            active: tActive,
            permissions: tPermissions,
            ...(tPassword.trim() ? { password: tPassword.trim() } : {}),
          }),
        });
        setTeamModalOpen(false);
        setCreatedCredentials({
          title: 'Acesso da Equipe Criado',
          accountLabel: 'E-mail de acesso:',
          companyName: `${res.member.name} (${PLATFORM_TEAM_ROLE_LABELS[res.member.role]})`,
          username: res.member.email,
          password: res.generatedPassword,
        });
      }
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar membro da equipe.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleTeamMemberActive(member: PlatformTeamMember) {
    setError('');
    try {
      await apiFetch(`/api/master/team/${member.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !member.active }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao alterar status do membro.');
    }
  }

  async function handleResetTeamMemberPassword(member: PlatformTeamMember) {
    setError('');
    try {
      const res = await apiFetch<{ member: PlatformTeamMember; generatedPassword?: string }>(
        `/api/master/team/${member.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ resetPassword: true }),
        }
      );
      if (res.generatedPassword) {
        setCreatedCredentials({
          title: 'Nova Senha Gerada',
          accountLabel: 'E-mail de acesso:',
          companyName: `${member.name} (Equipe Up Vendas)`,
          username: member.email,
          password: res.generatedPassword,
        });
      }
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao redefinir senha do membro.');
    }
  }

  async function handleConfirmDeleteTeamMember() {
    if (!deleteTeamTarget) return;
    setSaving(true);
    setError('');
    try {
      await apiFetch(`/api/master/team/${deleteTeamTarget.id}`, { method: 'DELETE' });
      setDeleteTeamTarget(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao remover membro da equipe.');
    } finally {
      setSaving(false);
    }
  }

  const safeCompanies = Array.isArray(companies) ? companies : [];
  const safePlans = Array.isArray(plans) ? plans : [];
  const safeUsers = Array.isArray(users) ? users : [];
  const safeAuditLogs = Array.isArray(auditLogs) ? auditLogs : [];
  const safeMasterInvoices = Array.isArray(masterInvoices) ? masterInvoices : [];
  const safeTeamMembers = Array.isArray(teamMembers) ? teamMembers : [];

  const filteredTeamMembers = safeTeamMembers.filter((m) => {
    const matchesRole = teamRoleFilter === 'all' || m.role === teamRoleFilter;
    const matchesStatus =
      teamStatusFilter === 'all' ||
      (teamStatusFilter === 'active' ? m.active : !m.active);
    const q = teamSearch.trim().toLowerCase();
    const matchesSearch =
      !q ||
      m.name.toLowerCase().includes(q) ||
      m.email.toLowerCase().includes(q) ||
      PLATFORM_TEAM_ROLE_LABELS[m.role].toLowerCase().includes(q);
    return matchesRole && matchesStatus && matchesSearch;
  });

  const invoiceCounts = syncSummary
    ? {
        all: syncSummary.total,
        approved: syncSummary.approved,
        pending: syncSummary.pending,
        rejected_cancelled: syncSummary.rejected_cancelled,
      }
    : {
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

  const companyQueueCounts = useMemo(() => {
    let trial = 0;
    let expiring7d = 0;
    let expired = 0;
    let cancelled = 0;
    let inactive14d = 0;
    let sample = 0;
    for (const c of safeCompanies) {
      if (isSampleCompany(c)) {
        sample += 1;
        continue;
      }
      const daysDiff = getExpiryDaysDiff(c.subscription_expires_at);
      if (c.subscription_status === 'trial') trial += 1;
      if (c.subscription_status === 'cancelled') cancelled += 1;
      if (c.status === 'active' && c.subscription_status !== 'cancelled' && daysDiff !== null && daysDiff >= 0 && daysDiff <= 7) {
        expiring7d += 1;
      }
      if (c.subscription_status === 'past_due' || (daysDiff !== null && daysDiff < 0 && c.subscription_status !== 'cancelled')) {
        expired += 1;
      }
      if (isCompanyInactive14d(c)) inactive14d += 1;
    }
    return { all: safeCompanies.length, trial, expiring7d, expired, cancelled, inactive14d, sample };
  }, [safeCompanies]);

  const filteredCompanies = useMemo(() => {
    const q = searchCompany.trim().toLowerCase();
    const list = safeCompanies.filter((c) => {
      const sample = isSampleCompany(c);
      const daysDiff = getExpiryDaysDiff(c.subscription_expires_at);
      if (companyQueueFilter === 'sample') {
        if (!sample) return false;
      } else if (companyQueueFilter !== 'all') {
        if (sample) return false;
        if (companyQueueFilter === 'trial' && c.subscription_status !== 'trial') return false;
        if (companyQueueFilter === 'cancelled' && c.subscription_status !== 'cancelled') return false;
        if (
          companyQueueFilter === 'expiring_7d' &&
          !(c.status === 'active' && c.subscription_status !== 'cancelled' && daysDiff !== null && daysDiff >= 0 && daysDiff <= 7)
        ) {
          return false;
        }
        if (
          companyQueueFilter === 'expired' &&
          !(c.subscription_status === 'past_due' || (daysDiff !== null && daysDiff < 0 && c.subscription_status !== 'cancelled'))
        ) {
          return false;
        }
        if (companyQueueFilter === 'inactive_14d' && !isCompanyInactive14d(c)) return false;
      }
      const matchesStatus = statusFilter === 'all' || c.status === statusFilter;
      const matchesSearch =
        !q ||
        (c.trade_name || '').toLowerCase().includes(q) ||
        (c.name || '').toLowerCase().includes(q) ||
        (c.document || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (SEGMENT_LABELS[c.segment] || '').toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });

    if (
      companyQueueFilter === 'trial' ||
      companyQueueFilter === 'expiring_7d' ||
      companyQueueFilter === 'expired'
    ) {
      return [...list].sort((a, b) => {
        const aMs = a.subscription_expires_at ? Date.parse(a.subscription_expires_at) : Number.MAX_SAFE_INTEGER;
        const bMs = b.subscription_expires_at ? Date.parse(b.subscription_expires_at) : Number.MAX_SAFE_INTEGER;
        return aMs - bMs;
      });
    }
    return list;
  }, [safeCompanies, companyQueueFilter, statusFilter, searchCompany]);

  const filteredUsers = safeUsers.filter((u) => userCompanyFilter === 'all' || u.company_id === userCompanyFilter);

  const navItems = useMemo(() => {
    const allItems: Array<{ id: MasterTab; label: string; icon: React.ReactNode; visible: boolean }> = [
      {
        id: 'overview',
        label: 'Visão Geral',
        icon: <LayoutDashboard className="w-4 h-4" />,
        visible: isRootMaster || masterPermissions.overview,
      },
      {
        id: 'companies',
        label: 'Empresas',
        icon: <Building2 className="w-4 h-4" />,
        visible: isRootMaster || masterPermissions.companies_read,
      },
      {
        id: 'users',
        label: 'Usuários e Acessos',
        icon: <Users className="w-4 h-4" />,
        visible: isRootMaster || masterPermissions.users_read,
      },
      {
        id: 'plans',
        label: 'Planos e Limites',
        icon: <CreditCard className="w-4 h-4" />,
        visible: isRootMaster || masterPermissions.plans_read || masterPermissions.billing_read,
      },
      {
        id: 'resellers',
        label: 'Revendedores',
        icon: <Handshake className="w-4 h-4" />,
        visible: isRootMaster || masterPermissions.companies_read,
      },
      {
        id: 'team',
        label: 'Equipe',
        icon: <ShieldCheck className="w-4 h-4" />,
        visible: isRootMaster || masterPermissions.team_manage,
      },
      {
        id: 'audit',
        label: 'Atividade e Logs',
        icon: <Activity className="w-4 h-4" />,
        visible: isRootMaster || masterPermissions.audit_read,
      },
    ];
    return allItems
      .filter((item) => item.visible)
      .map(({ id, label, icon }) => ({ id, label, icon }));
  }, [isRootMaster, masterPermissions]);

  useEffect(() => {
    if (navItems.length > 0 && !navItems.some((item) => item.id === activeTab)) {
      setActiveTab(navItems[0].id);
    }
  }, [activeTab, navItems]);

  const topCompanies = Array.isArray(overview?.topCompanies) ? overview.topCompanies : [];
  const recentLogs = Array.isArray(overview?.recentLogs) ? overview.recentLogs : [];

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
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
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A] dark:text-slate-100 truncate">
              <span className="truncate">
                {activeTeamMember ? activeTeamMember.name : 'Master Principal'}
              </span>
              {activeTeamMember && (
                <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold shrink-0 ${TEAM_ROLE_META[activeTeamMember.role].badgeCls}`}>
                  {TEAM_ROLE_META[activeTeamMember.role].label}
                </span>
              )}
            </div>
            <div className="text-xs font-medium text-[#334155] dark:text-slate-400 truncate">
              {activeTeamMember?.email || session.masterEmail || 'Proprietário da Plataforma'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleOpenTwoFaModal()}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              <span>Segurança 2FA</span>
            </span>
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                twoFaStatus?.enabled
                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                  : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
              }`}
            >
              {twoFaStatus?.enabled ? 'Ativo' : 'Off'}
            </span>
          </button>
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
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <div className="text-xs font-semibold text-[#0F172A] dark:text-slate-100 truncate">
                {activeTeamMember
                  ? `${activeTeamMember.name} · ${TEAM_ROLE_META[activeTeamMember.role].label}`
                  : session.masterEmail || 'Master Principal'}
              </div>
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
            {(isRootMaster || masterPermissions.companies_write) && (
              <button
                type="button"
                onClick={openNewCompanyModal}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Nova Empresa</span>
              </button>
            )}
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
          {activeTab === 'overview' && loading && !overview && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((item) => (
                  <div
                    key={item}
                    className="h-28 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
                  />
                ))}
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
                <div className="lg:col-span-5 h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
              </div>
            </div>
          )}

          {activeTab === 'overview' && overview && (
            <div className="space-y-6">
              {/* 4 KPIs Essenciais Reais (sem empresas de exemplo) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#334155] dark:text-slate-400">Empresas Reais</span>
                    <button
                      type="button"
                      onClick={() => {
                        setCompanyQueueFilter('sample');
                        setStatusFilter('all');
                        setActiveTab('companies');
                      }}
                      className="text-[11px] font-bold text-cyan-800 dark:text-cyan-300 hover:underline cursor-pointer whitespace-nowrap"
                    >
                      Exemplos: {overview.metrics.sampleCompanies ?? 0}
                    </button>
                  </div>
                  <div className="mt-2 font-display text-2xl font-extrabold text-[#0F172A] dark:text-slate-100 tabular-nums">
                    {overview.metrics.totalCompanies}
                  </div>
                  <div className="mt-1.5 text-[11px] font-medium text-[#334155] dark:text-slate-400 tabular-nums leading-relaxed">
                    {overview.metrics.activeCompanies} ativas · {overview.metrics.trialCompanies ?? 0} teste ·{' '}
                    {overview.metrics.expiredCompanies ?? 0} vencidas · {overview.metrics.cancelledCompanies ?? 0} cancel. ·{' '}
                    {overview.metrics.suspendedCompanies} susp. · {overview.metrics.blockedCompanies} bloq.
                  </div>
                </div>

                <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <div className="text-xs font-bold text-[#334155] dark:text-slate-400">Receita Mensal Real (MRR)</div>
                  <div className="mt-2 font-display text-2xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatBRL(overview.metrics.mrr)}
                  </div>
                  <div className="mt-1.5 text-xs font-medium text-[#334155] dark:text-slate-400">
                    Apenas pagantes ativas e vigentes
                  </div>
                </div>

                <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <div className="text-xs font-bold text-[#334155] dark:text-slate-400">Vendas na Plataforma</div>
                  <div className="mt-2 font-display text-2xl font-extrabold text-[#0F172A] dark:text-slate-100 tabular-nums">
                    {formatBRL(overview.metrics.totalGmv)}
                  </div>
                  <div className="mt-1.5 text-xs font-medium text-[#334155] dark:text-slate-400 tabular-nums">
                    {overview.metrics.totalSales} vendas concluídas (reais)
                  </div>
                </div>

                <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <div className="text-xs font-bold text-[#334155] dark:text-slate-400">Usuários Ativos</div>
                  <div className="mt-2 font-display text-2xl font-extrabold text-[#0F172A] dark:text-slate-100 tabular-nums">
                    {overview.metrics.activeUsers}
                  </div>
                  <div className="mt-1.5 text-xs font-medium text-[#334155] dark:text-slate-400 tabular-nums">
                    de {overview.metrics.totalUsers} cadastrados (reais)
                  </div>
                </div>
              </div>

              {/* Filas de Trabalho Clicáveis */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                {[
                  {
                    id: 'trial' as CompanyQueueFilter,
                    label: 'Em teste',
                    count: overview.metrics.trialCompanies ?? 0,
                    hint: 'Acompanhar conversão',
                    cls: 'border-sky-200 dark:border-sky-800/70 hover:border-sky-400',
                    numCls: 'text-sky-700 dark:text-sky-300',
                  },
                  {
                    id: 'expiring_7d' as CompanyQueueFilter,
                    label: 'Vencendo em 7 dias',
                    count: overview.metrics.expiringIn7Days ?? 0,
                    hint: 'Renovação próxima',
                    cls: 'border-amber-200 dark:border-amber-800/70 hover:border-amber-400',
                    numCls: 'text-amber-700 dark:text-amber-300',
                  },
                  {
                    id: 'expired' as CompanyQueueFilter,
                    label: 'Vencidas',
                    count: overview.metrics.expiredCompanies ?? 0,
                    hint: 'Cobrar ou suspender',
                    cls: 'border-red-200 dark:border-red-800/70 hover:border-red-400',
                    numCls: 'text-red-700 dark:text-red-300',
                  },
                  {
                    id: 'inactive_14d' as CompanyQueueFilter,
                    label: 'Empresas sem uso',
                    count: overview.metrics.inactive14Days ?? 0,
                    hint: 'Sem login/venda há 14d',
                    cls: 'border-slate-200 dark:border-slate-700 hover:border-teal-400',
                    numCls: 'text-teal-700 dark:text-teal-300',
                  },
                ].map((qCard) => (
                  <button
                    key={qCard.id}
                    type="button"
                    onClick={() => {
                      setCompanyQueueFilter(qCard.id);
                      setStatusFilter('all');
                      setActiveTab('companies');
                    }}
                    className={`p-4 rounded-xl border bg-white dark:bg-slate-900 text-left transition-colors cursor-pointer ${qCard.cls}`}
                  >
                    <div className="text-xs font-bold text-[#334155] dark:text-slate-300">{qCard.label}</div>
                    <div className={`mt-1.5 font-display text-2xl font-extrabold tabular-nums ${qCard.numCls}`}>
                      {qCard.count}
                    </div>
                    <div className="mt-1 text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      {qCard.hint} →
                    </div>
                  </button>
                ))}
              </div>

              {/* Resumo Operacional Compacto */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Principais Empresas */}
                <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                    <h2 className="font-display text-base font-extrabold text-[#0F172A] dark:text-slate-100">
                      Principais Empresas
                    </h2>
                    {(isRootMaster || masterPermissions.companies_read) && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('companies')}
                        className="text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer whitespace-nowrap"
                      >
                        Ver todas
                      </button>
                    )}
                  </div>
                  {topCompanies.length === 0 ? (
                    <div className="px-6 py-10 text-center space-y-3">
                      <p className="text-sm font-medium text-[#334155] dark:text-slate-400">
                        Nenhuma empresa cadastrada ainda.
                      </p>
                      {(isRootMaster || masterPermissions.companies_write) && (
                        <button
                          type="button"
                          onClick={openNewCompanyModal}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Cadastrar Primeira Empresa</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800/60 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                            <th className="py-3 px-6">Empresa</th>
                            <th className="py-3 px-4">Plano</th>
                            <th className="py-3 px-4">Status</th>
                            <th className="py-3 px-6 text-right">Faturamento</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-sm">
                          {topCompanies.slice(0, 6).map((c) => (
                            <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                              <td className="py-3 px-6 font-bold text-slate-900 dark:text-slate-100">
                                {c.trade_name}
                              </td>
                              <td className="py-3 px-4 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300">
                                {c.plan_name}
                              </td>
                              <td className={`py-3 px-4 text-xs font-bold ${STATUS_META[c.status].cls}`}>
                                {STATUS_META[c.status].label}
                              </td>
                              <td className="py-3 px-6 text-right font-mono tabular-nums font-extrabold text-slate-900 dark:text-slate-100">
                                {formatBRL(c.revenue)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Acesso Rápido + Atividades Recentes */}
                <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
                  {(isRootMaster ||
                    masterPermissions.companies_read ||
                    masterPermissions.plans_read ||
                    masterPermissions.billing_read ||
                    masterPermissions.team_manage ||
                    masterPermissions.audit_read) && (
                    <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
                      <h2 className="font-display text-base font-extrabold text-[#0F172A] dark:text-slate-100 mb-3">
                        Acesso Rápido
                      </h2>
                      <div className="grid grid-cols-2 gap-2.5">
                        {(isRootMaster || masterPermissions.companies_read) && (
                          <button
                            type="button"
                            onClick={() => setActiveTab('companies')}
                            className="flex items-center gap-2 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Building2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span className="truncate">Empresas</span>
                          </button>
                        )}
                        {(isRootMaster || masterPermissions.plans_read || masterPermissions.billing_read) && (
                          <button
                            type="button"
                            onClick={() => setActiveTab('plans')}
                            className="flex items-center gap-2 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <CreditCard className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span className="truncate">Planos e Faturas</span>
                          </button>
                        )}
                        {(isRootMaster || masterPermissions.team_manage) && (
                          <button
                            type="button"
                            onClick={() => setActiveTab('team')}
                            className="flex items-center gap-2 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span className="truncate">Equipe</span>
                          </button>
                        )}
                        {(isRootMaster || masterPermissions.audit_read) && (
                          <button
                            type="button"
                            onClick={() => setActiveTab('audit')}
                            className="flex items-center gap-2 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Activity className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span className="truncate">Logs</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="flex items-center justify-between gap-4 mb-3">
                      <h3 className="font-display text-sm font-extrabold text-[#0F172A] dark:text-slate-100">
                        Atividade Recente
                      </h3>
                      {(isRootMaster || masterPermissions.audit_read) && (
                        <button
                          type="button"
                          onClick={() => setActiveTab('audit')}
                          className="text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer whitespace-nowrap"
                        >
                          Ver logs
                        </button>
                      )}
                    </div>

                    {recentLogs.length === 0 ? (
                      <p className="text-xs font-medium text-[#334155] dark:text-slate-400 py-2">
                        Nenhuma atividade registrada recentemente.
                      </p>
                    ) : (
                      <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                        {recentLogs.slice(0, 5).map((log) => (
                          <li key={log.id} className="py-2.5 first:pt-0 last:pb-0">
                            <div className="text-xs font-bold text-[#0F172A] dark:text-slate-100 truncate">
                              {log.action}
                            </div>
                            <div className="mt-0.5 text-xs font-medium text-[#334155] dark:text-slate-400 truncate tabular-nums">
                              {log.actor_name}
                              {log.company_name ? ` · ${log.company_name}` : ''} · {formatDateTime(log.created_at)}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* COMPANIES TAB */}
          {activeTab === 'companies' && (
            <div className="space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-[#334155] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchCompany}
                    onChange={(e) => setSearchCompany(e.target.value)}
                    placeholder="Buscar por nome, CNPJ/CPF, e-mail, telefone ou segmento..."
                    className="w-full pl-9 pr-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-400 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-3">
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
                        {st === 'all' ? 'Status: Todos' : STATUS_META[st].label}
                      </button>
                    ))}
                  </div>
                  {(isRootMaster || masterPermissions.companies_write) && (
                    <>
                      <button
                        type="button"
                        disabled={seedingSamples}
                        onClick={() => setSeedModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-cyan-600/40 dark:border-cyan-500/40 bg-cyan-50 dark:bg-cyan-950/40 hover:bg-cyan-100 dark:hover:bg-cyan-900/50 disabled:opacity-60 text-cyan-900 dark:text-cyan-200 text-xs sm:text-sm font-bold shadow-xs transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Sparkles className="w-4 h-4" />
                        <span>Criar empresas de exemplo por segmento</span>
                      </button>
                      <button
                        type="button"
                        onClick={openNewCompanyModal}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-xs transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Cadastrar Empresa</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Filas Rápidas de Trabalho */}
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: 'all', label: 'Todas', count: companyQueueCounts.all },
                    { id: 'trial', label: 'Em teste', count: companyQueueCounts.trial },
                    { id: 'expiring_7d', label: 'Vencendo em 7 dias', count: companyQueueCounts.expiring7d },
                    { id: 'expired', label: 'Vencidas', count: companyQueueCounts.expired },
                    { id: 'cancelled', label: 'Canceladas', count: companyQueueCounts.cancelled },
                    { id: 'inactive_14d', label: 'Sem uso (14d)', count: companyQueueCounts.inactive14d },
                    { id: 'sample', label: 'Exemplos', count: companyQueueCounts.sample },
                  ] as Array<{ id: CompanyQueueFilter; label: string; count: number }>
                ).map((q) => {
                  const active = companyQueueFilter === q.id;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setCompanyQueueFilter(q.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-[#0B1F4D] dark:bg-[#2563EB] text-white border-[#0B1F4D] dark:border-[#2563EB]'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span>{q.label}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums ${
                          active
                            ? 'bg-white/20 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {q.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {seedResult && (
                <div className="p-3.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs sm:text-sm font-semibold text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      Seed concluído ({seedResult.total_segments} segmentos):{' '}
                      <strong>{seedResult.created_companies}</strong> empresa(s) criada(s),{' '}
                      <strong>{seedResult.existing_companies}</strong> já existente(s),{' '}
                      <strong>{seedResult.created_categories}</strong> categoria(s) e{' '}
                      <strong>{seedResult.created_products}</strong> item(ns) adicionado(s).
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setSeedResult(null)}
                    className="text-xs font-bold underline cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
              )}

              {catalogSeedResult && (
                <div className="p-3.5 rounded-xl border border-cyan-300 dark:border-cyan-800 bg-cyan-50 dark:bg-cyan-950/40 text-xs sm:text-sm font-semibold text-cyan-950 dark:text-cyan-200 flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2">
                    <PackagePlus className="w-4 h-4 shrink-0" />
                    <span>
                      Catálogo de <strong>{catalogSeedResult.trade_name}</strong> (
                      {SEGMENT_LABELS[catalogSeedResult.segment] || catalogSeedResult.segment}) atualizado:{' '}
                      <strong>{catalogSeedResult.created_categories}</strong> categoria(s) e{' '}
                      <strong>{catalogSeedResult.created_products}</strong> item(ns) adicionado(s),{' '}
                      <strong>{catalogSeedResult.skipped_products}</strong> já existente(s)/mantido(s). Total:{' '}
                      <strong>{catalogSeedResult.total_catalog_items}</strong> itens.
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setCatalogSeedResult(null)}
                    className="text-xs font-bold underline cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
              )}

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
                <div className="sm:hidden px-4 py-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-700/80">
                  Arraste a tabela para o lado →
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800/60 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                        <th className="py-3 px-5">Empresa</th>
                        <th className="py-3 px-4">Segmento / Plano</th>
                        <th className="py-3 px-4">Status / Vencimento</th>
                        <th className="py-3 px-4">Acesso / Última Venda</th>
                        <th className="py-3 px-4 text-right">Faturamento</th>
                        <th className="py-3 px-5 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-sm">
                      {loading && safeCompanies.length === 0 ? (
                        Array.from({ length: 5 }).map((_, idx) => (
                          <tr key={idx} className="animate-pulse">
                            <td colSpan={6} className="py-4 px-5">
                              <div className="h-5 w-full bg-slate-200 dark:bg-slate-700/70 rounded" />
                            </td>
                          </tr>
                        ))
                      ) : filteredCompanies.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-sm font-medium text-slate-700 dark:text-slate-300">
                            Nenhuma empresa encontrada na fila/filtro selecionado.
                          </td>
                        </tr>
                      ) : (
                        filteredCompanies.map((comp) => {
                          const daysDiff = getExpiryDaysDiff(comp.subscription_expires_at);
                          const sample = isSampleCompany(comp);
                          return (
                          <tr key={comp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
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
                                  <div className="font-bold text-slate-900 dark:text-slate-100 truncate flex items-center gap-1.5">
                                    <span className="truncate">{comp.trade_name}</span>
                                    {sample && (
                                      <span className="shrink-0 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide border border-cyan-300 dark:border-cyan-800 bg-cyan-50 dark:bg-cyan-950/60 text-cyan-800 dark:text-cyan-300">
                                        Exemplo
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate">
                                    {comp.document || comp.email || comp.name}
                                    {comp.phone ? ` · ${comp.phone}` : ''}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                                {SEGMENT_LABELS[comp.segment] || comp.segment}
                              </div>
                              <div className="text-xs font-medium text-slate-700 dark:text-slate-300 tabular-nums">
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
                              {daysDiff !== null && comp.subscription_status !== 'cancelled' && (
                                <div
                                  className={`text-[11px] font-bold mt-0.5 ${
                                    daysDiff < 0
                                      ? 'text-red-700 dark:text-red-400'
                                      : daysDiff <= 7
                                        ? 'text-amber-700 dark:text-amber-400'
                                        : 'text-slate-600 dark:text-slate-400'
                                  }`}
                                >
                                  {daysDiff < 0
                                    ? `vencida há ${Math.abs(daysDiff)} dia${Math.abs(daysDiff) === 1 ? '' : 's'}`
                                    : daysDiff === 0
                                      ? 'vence hoje'
                                      : `vence em ${daysDiff} dia${daysDiff === 1 ? '' : 's'}`}
                                </div>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-xs font-mono font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              <div>Acesso: {comp.last_access_at ? formatDateTime(comp.last_access_at) : '—'}</div>
                              <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                                Venda: {comp.last_sale_at ? formatDateTime(comp.last_sale_at) : 'Nenhuma'}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <div className="font-mono tabular-nums font-extrabold text-slate-900 dark:text-slate-100">
                                {formatBRL(comp.total_revenue)}
                              </div>
                              <div className="text-xs font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                                {comp.sales_count} vendas
                              </div>
                            </td>
                            <td className="py-3.5 px-5">
                              <div className="flex items-center justify-end gap-1.5">
                                {(isRootMaster || masterPermissions.companies_impersonate) && (
                                  <button
                                    type="button"
                                    onClick={() => requestImpersonateCompany(comp)}
                                    title="Acessar painel desta empresa (com registro de motivo)"
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
                                  >
                                    <LogIn className="w-3.5 h-3.5" />
                                    <span>Acessar</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleOpenDetails(comp)}
                                  title="Ver vendas, caixa e usuários"
                                  className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                                {(isRootMaster || masterPermissions.companies_write) && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => setCatalogSeedTarget(comp)}
                                      title="Popular produtos de exemplo"
                                      className={`p-1.5 rounded-md border cursor-pointer transition-colors ${
                                        comp.products_count === 0 || comp.id.startsWith('comp_sample_')
                                          ? 'border-cyan-400 dark:border-cyan-700 bg-cyan-50 dark:bg-cyan-950/50 text-cyan-800 dark:text-cyan-300 hover:bg-cyan-100 dark:hover:bg-cyan-900/60'
                                          : 'border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                                      }`}
                                    >
                                      <PackagePlus className="w-3.5 h-3.5" />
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
                                  </>
                                )}
                                {(isRootMaster || masterPermissions.companies_delete) && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteCompany(comp)}
                                    title="Excluir empresa"
                                    className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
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
                {(isRootMaster || masterPermissions.users_write) && (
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
                )}
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
                <div className="sm:hidden px-4 py-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-700/80">
                  Arraste a tabela para o lado →
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800/60 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                        <th className="py-3 px-5">Nome / Login</th>
                        <th className="py-3 px-4">Empresa</th>
                        <th className="py-3 px-4">Perfil</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Último Login</th>
                        <th className="py-3 px-5 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-sm">
                      {loading && safeUsers.length === 0 ? (
                        Array.from({ length: 4 }).map((_, idx) => (
                          <tr key={idx} className="animate-pulse">
                            <td colSpan={6} className="py-3.5 px-5">
                              <div className="h-4 w-full bg-slate-200 dark:bg-slate-700/70 rounded" />
                            </td>
                          </tr>
                        ))
                      ) : filteredUsers.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-sm font-medium text-slate-700 dark:text-slate-300">
                            Nenhum usuário encontrado para a empresa selecionada.
                          </td>
                        </tr>
                      ) : (
                      filteredUsers.map((u) => (
                        <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-5">
                            <div className="font-bold text-slate-900 dark:text-slate-100">{u.name}</div>
                            <div className="text-xs font-mono font-medium text-slate-700 dark:text-slate-300">
                              @{u.username}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {u.company_name}
                          </td>
                          <td className="py-3 px-4 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300 capitalize">
                            {u.role}
                          </td>
                          <td className="py-3 px-4 text-xs sm:text-sm font-bold">
                            <span className={u.active ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}>
                              {u.active ? 'Ativo' : 'Inativo'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-xs font-mono font-medium text-slate-700 dark:text-slate-300">
                            {formatDateTime(u.last_login_at)}
                          </td>
                          <td className="py-3 px-5 text-right space-x-2">
                            {(isRootMaster || masterPermissions.users_reset_password) && (
                              <button
                                type="button"
                                onClick={() => handleResetUserPassword(u)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <KeyRound className="w-3.5 h-3.5" />
                                <span>Gerar Nova Senha</span>
                              </button>
                            )}
                            {(isRootMaster || masterPermissions.users_write) ? (
                              <button
                                type="button"
                                onClick={() => handleToggleUserActive(u)}
                                className="px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                {u.active ? 'Desativar' : 'Ativar'}
                              </button>
                            ) : !(isRootMaster || masterPermissions.users_reset_password) ? (
                              <span className="text-xs text-[#334155] dark:text-slate-400">Somente leitura</span>
                            ) : null}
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
                {(isRootMaster || masterPermissions.plans_write) && (
                  <button
                    type="button"
                    onClick={() => openPlanModal()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white text-xs sm:text-sm font-bold cursor-pointer self-start"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Novo Plano</span>
                  </button>
                )}
              </div>

              {/* Firestore Billing Sync Panel */}
              {(isRootMaster || masterPermissions.billing_sync) && (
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
                    {safeCompanies.length} empresa(s) e{' '}
                    <strong className="text-[#0F172A] dark:text-slate-100">
                      {pendingSyncInvoices} fatura(s) pendente(s) de sincronização
                    </strong>{' '}
                    (de {syncSummary?.total ?? safeMasterInvoices.length} no total; {syncSummary?.pending ?? invoiceCounts.pending} aguardando pagamento).
                  </p>
                  {(syncSummary?.last_sync_at || billingSettings?.last_sync_at) && (
                    <p className="text-xs font-mono text-slate-600 dark:text-slate-400">
                      Última sincronização: {formatDateTime(syncSummary?.last_sync_at || billingSettings?.last_sync_at)}
                    </p>
                  )}
                  {(syncSummary?.last_sync_error || billingSettings?.last_sync_error) && !syncError && (
                    <div className="text-xs font-semibold text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2 mt-1.5">
                      Último erro registrado: {syncSummary?.last_sync_error || billingSettings?.last_sync_error}
                    </div>
                  )}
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
                          ? 'Sincronizar agora'
                          : 'Conectar Google e Sincronizar'}
                    </span>
                  </button>
                </div>
              </div>
              )}

              {planNotice && (
                <div className="p-3.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs sm:text-sm font-semibold text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{planNotice}</span>
                  </span>
                  <button type="button" onClick={() => setPlanNotice('')} className="text-xs font-bold underline cursor-pointer">
                    Fechar
                  </button>
                </div>
              )}

              {/* Rotina de Vencimento e Carência */}
              {(isRootMaster || masterPermissions.billing_sync) && (
                <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4 shadow-xs">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <h3 className="font-display text-sm font-extrabold text-[#0F172A] dark:text-slate-100 flex items-center gap-2">
                        <Clock className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                        <span>Rotina de Vencimento, Carência e Avisos</span>
                      </h3>
                      <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400">
                        Marca assinaturas vencidas como &quot;Vencida&quot;, suspende após o prazo de carência mantendo todos os dados salvos e registra avisos D-7/D-3/D-1 e fim de teste (canal atual: <strong>auditoria interna</strong> — sem SMTP/WhatsApp externo configurado).
                      </p>
                    </div>
                    <form onSubmit={handleSaveBillingGraceDays} className="flex items-center gap-2 shrink-0">
                      <label className="text-xs font-bold text-[#0F172A] dark:text-slate-200 whitespace-nowrap">
                        Carência (dias):
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={60}
                        value={billingGraceInput}
                        onChange={(e) => setBillingGraceInput(e.target.value)}
                        className="w-16 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono font-bold text-slate-900 dark:text-slate-100"
                      />
                      <button
                        type="submit"
                        disabled={savingBillingSettings}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                      >
                        {savingBillingSettings ? 'Salvando...' : 'Salvar'}
                      </button>
                    </form>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={runningSweep}
                      onClick={() => void handleRunBillingSweep(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-teal-500/40 bg-teal-50 dark:bg-teal-950/40 hover:bg-teal-100 dark:hover:bg-teal-900/50 text-teal-900 dark:text-teal-200 text-xs font-bold cursor-pointer disabled:opacity-60"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>{runningSweep ? 'Simulando...' : 'Simular rotina (dry-run)'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={runningSweep}
                      onClick={() => setSweepConfirmOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0B1F4D] hover:bg-[#102A66] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>Executar rotina agora</span>
                    </button>
                  </div>

                  {sweepResult && (
                    <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-extrabold text-[#0F172A] dark:text-slate-100">
                          {sweepResult.dry_run ? 'Prévia da Simulação (nenhum dado alterado)' : 'Resultado da Execução'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSweepResult(null)}
                          className="font-bold text-slate-600 dark:text-slate-400 underline cursor-pointer"
                        >
                          Limpar
                        </button>
                      </div>
                      <div className="text-slate-700 dark:text-slate-300">
                        Verificadas: <strong>{sweepResult.checked_companies}</strong> · Marcar vencidas:{' '}
                        <strong>{sweepResult.marked_past_due}</strong> · Suspender após carência ({sweepResult.grace_days}d):{' '}
                        <strong>{sweepResult.suspended_after_grace}</strong> · Avisos:{' '}
                        <strong>{sweepResult.notices_registered}</strong>
                      </div>
                      {sweepResult.actions.length > 0 && (
                        <ul className="divide-y divide-slate-200 dark:divide-slate-800 max-h-48 overflow-y-auto pt-1">
                          {sweepResult.actions.map((item, i) => (
                            <li key={`${item.company_id}-${item.action}-${i}`} className="py-1.5 flex flex-wrap justify-between gap-2">
                              <span className="font-bold text-slate-900 dark:text-slate-100">{item.trade_name}</span>
                              <span className="text-slate-600 dark:text-slate-400">{item.message}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              )}

              {(isRootMaster || masterPermissions.plans_read) && (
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

                    {(isRootMaster || masterPermissions.plans_write) && (
                      <div className="mt-6 space-y-2">
                        <button
                          type="button"
                          onClick={() => openPlanModal(plan)}
                          className="w-full py-2 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                        >
                          Editar Limites e Preço
                        </button>
                        <button
                          type="button"
                          disabled={standardizingPlanId === plan.id}
                          onClick={() => void handleStandardizePlanLimits(plan)}
                          className="w-full py-1.5 px-3 rounded-lg border border-teal-300 dark:border-teal-800 text-xs font-bold text-teal-800 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition-colors cursor-pointer disabled:opacity-60"
                        >
                          {standardizingPlanId === plan.id
                            ? 'Padronizando...'
                            : 'Padronizar limites nas lojas sem exceção'}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
              )}

              {/* Subscription Invoices History */}
              {(isRootMaster || masterPermissions.billing_read) && (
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
                        className="pl-8 pr-3 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-400 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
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

                <div className="sm:hidden px-4 py-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-700/80">
                  Arraste a tabela para o lado →
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800/60 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                        <th className="py-3 px-5">Criação / Pgto.</th>
                        <th className="py-3 px-4">Empresa / Fatura</th>
                        <th className="py-3 px-4">Plano / Método</th>
                        <th className="py-3 px-4">Vigência</th>
                        <th className="py-3 px-4 text-right">Valor</th>
                        <th className="py-3 px-5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs sm:text-sm">
                      {filteredInvoices.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-sm font-medium text-slate-700 dark:text-slate-300">
                            Nenhuma fatura encontrada para o filtro selecionado.
                          </td>
                        </tr>
                      ) : (
                        filteredInvoices.map((inv) => {
                          const meta = MASTER_INVOICE_STATUS_META[inv.status] || MASTER_INVOICE_STATUS_META.pending;
                          return (
                            <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                              <td className="py-3 px-5 font-mono text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                <div>{formatDateTime(inv.created_at)}</div>
                                {inv.status === 'approved' && inv.updated_at && inv.updated_at !== inv.created_at && (
                                  <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                                    Pago: {formatDateTime(inv.updated_at)}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-4">
                                <div className="font-bold text-slate-900 dark:text-slate-100">{inv.company_name}</div>
                                <div className="font-mono text-xs font-medium text-slate-700 dark:text-slate-300">
                                  {inv.id}
                                  {inv.mp_payment_id ? ` · MP #${inv.mp_payment_id}` : ''}
                                </div>
                              </td>
                              <td className="py-3 px-4">
                                <div className="font-bold text-slate-900 dark:text-slate-100">{inv.plan_name}</div>
                                <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                                  {MASTER_BILLING_LABELS[inv.billing_type] || inv.billing_type}
                                </div>
                              </td>
                              <td className="py-3 px-4 font-mono text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                {inv.period_start && inv.period_end
                                  ? `${formatShortDate(inv.period_start)} → ${formatShortDate(inv.period_end)}`
                                  : '—'}
                              </td>
                              <td className="py-3 px-4 text-right font-mono font-extrabold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                                {formatBRL(inv.amount)}
                              </td>
                              <td className="py-3 px-5 whitespace-nowrap">
                                <span className={`inline-flex px-2.5 py-0.5 rounded border text-xs font-bold ${meta.cls}`}>
                                  {meta.label}
                                </span>
                                <div className="text-[11px] font-medium text-slate-700 dark:text-slate-300 mt-0.5">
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
              )}
            </div>
          )}

          {/* TEAM TAB */}
          {activeTab === 'team' && (isRootMaster || masterPermissions.team_manage) && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-slate-100">
                    Equipe Interna Up Vendas
                  </h2>
                  <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400">
                    Cadastre colaboradores de suporte, operação e gestão interna com e-mail e senha próprios, sem compartilhar o acesso Master principal.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openNewTeamModal}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold transition-colors whitespace-nowrap cursor-pointer self-start"
                >
                  <Plus className="w-4 h-4" />
                  <span>Novo Membro</span>
                </button>
              </div>

              {/* 2FA Security Card for current operator */}
              <div className="p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Lock className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                    <h3 className="font-display text-sm font-extrabold text-[#0F172A] dark:text-slate-100">
                      Autenticação em Dois Fatores (2FA / TOTP)
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded text-xs font-bold ${
                        twoFaStatus?.enabled
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                          : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                      }`}
                    >
                      {twoFaStatus?.enabled ? 'Proteção ativa' : 'Recomendado ativar'}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400">
                    {twoFaStatus?.enabled
                      ? `Sua conta está protegida por código temporário (TOTP). Códigos de recuperação restantes: ${twoFaStatus.recovery_codes_remaining}.`
                      : 'Adicione verificação por aplicativo autenticador (Google Authenticator, Authy etc.) ao seu acesso administrativo.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleOpenTwoFaModal()}
                  className="px-4 py-2 rounded-lg bg-[#0B1F4D] hover:bg-[#102A66] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] text-white text-xs sm:text-sm font-bold whitespace-nowrap cursor-pointer self-start sm:self-auto"
                >
                  {twoFaStatus?.enabled ? 'Gerenciar 2FA' : 'Ativar 2FA'}
                </button>
              </div>

              {/* Team Metrics */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
                  <div className="text-xs font-bold text-[#334155] dark:text-slate-400">Total na Equipe</div>
                  <div className="mt-1.5 font-display text-2xl font-extrabold text-[#0F172A] dark:text-slate-100 tabular-nums">
                    {safeTeamMembers.length}
                  </div>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
                  <div className="text-xs font-bold text-[#334155] dark:text-slate-400">Ativos</div>
                  <div className="mt-1.5 font-display text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {safeTeamMembers.filter((m) => m.active).length}
                  </div>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
                  <div className="text-xs font-bold text-[#334155] dark:text-slate-400">Suporte / Operação</div>
                  <div className="mt-1.5 font-display text-2xl font-extrabold text-[#0F172A] dark:text-slate-100 tabular-nums">
                    {safeTeamMembers.filter((m) => m.role === 'suporte' || m.role === 'operacao').length}
                  </div>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
                  <div className="text-xs font-bold text-[#334155] dark:text-slate-400">Admins de Equipe</div>
                  <div className="mt-1.5 font-display text-2xl font-extrabold text-[#0F172A] dark:text-slate-100 tabular-nums">
                    {safeTeamMembers.filter((m) => m.role === 'admin_equipe').length}
                  </div>
                </div>
              </div>

              {/* Filters */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-[#334155] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={teamSearch}
                    onChange={(e) => setTeamSearch(e.target.value)}
                    placeholder="Buscar membro por nome, e-mail ou função..."
                    className="w-full pl-9 pr-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-400 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={teamRoleFilter}
                    onChange={(e) => setTeamRoleFilter(e.target.value as 'all' | PlatformTeamRole)}
                    className="px-3 py-2 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  >
                    <option value="all">Todas as funções</option>
                    <option value="suporte">Suporte</option>
                    <option value="operacao">Operação</option>
                    <option value="admin_equipe">Admin da Equipe</option>
                  </select>
                  <div className="flex items-center gap-1 p-1 bg-slate-200/80 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
                    {(['all', 'active', 'inactive'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setTeamStatusFilter(st)}
                        className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                          teamStatusFilter === st
                            ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-100 shadow-xs'
                            : 'text-[#334155] dark:text-slate-400 hover:text-[#0F172A]'
                        }`}
                      >
                        {st === 'all' ? 'Todos' : st === 'active' ? 'Ativos' : 'Inativos'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800/60 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                        <th className="py-3 px-5">Membro / E-mail</th>
                        <th className="py-3 px-4">Função</th>
                        <th className="py-3 px-4">Permissões</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Último Acesso</th>
                        <th className="py-3 px-5 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-sm">
                      {filteredTeamMembers.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-sm font-medium text-slate-700 dark:text-slate-300">
                            {safeTeamMembers.length === 0
                              ? 'Nenhum membro cadastrado na equipe interna ainda. Clique em "Novo Membro" para adicionar.'
                              : 'Nenhum membro encontrado com os filtros selecionados.'}
                          </td>
                        </tr>
                      ) : (
                        filteredTeamMembers.map((member) => {
                          const roleMeta = TEAM_ROLE_META[member.role];
                          const enabledCount = Object.values(member.permissions).filter(Boolean).length;
                          const isSelf = activeTeamMember?.id === member.id;
                          return (
                            <tr key={member.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                              <td className="py-3.5 px-5">
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-slate-900 dark:text-slate-100">{member.name}</span>
                                  {isSelf && (
                                    <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-700 dark:text-slate-300">
                                      Você
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs font-mono font-medium text-slate-700 dark:text-slate-300">
                                  {member.email}
                                </div>
                              </td>
                              <td className="py-3.5 px-4">
                                <span className={`inline-flex px-2.5 py-0.5 rounded border text-xs font-bold ${roleMeta.badgeCls}`}>
                                  {roleMeta.label}
                                </span>
                              </td>
                              <td className="py-3.5 px-4 text-xs font-medium text-slate-700 dark:text-slate-300">
                                <span className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                                  {enabledCount}
                                </span>{' '}
                                de {TEAM_PERMISSION_ITEMS.length} permissões
                              </td>
                              <td className="py-3.5 px-4 text-xs font-bold space-y-1">
                                <div
                                  className={
                                    member.active
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-red-700 dark:text-red-400'
                                  }
                                >
                                  {member.active ? 'Ativo' : 'Inativo'}
                                </div>
                                <span
                                  className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                    member.totp_enabled
                                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700'
                                  }`}
                                >
                                  {member.totp_enabled ? '2FA OK' : 'Sem 2FA'}
                                </span>
                              </td>
                              <td className="py-3.5 px-4 text-xs font-mono font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                {formatDateTime(member.last_login_at)}
                              </td>
                              <td className="py-3.5 px-5">
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openEditTeamModal(member)}
                                    title="Editar função e permissões"
                                    className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleResetTeamMemberPassword(member)}
                                    title="Gerar nova senha"
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    <KeyRound className="w-3.5 h-3.5" />
                                    <span>Nova Senha</span>
                                  </button>
                                  {!isSelf && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => void handleToggleTeamMemberActive(member)}
                                        title={member.active ? 'Desativar acesso' : 'Reativar acesso'}
                                        className="px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                      >
                                        {member.active ? 'Desativar' : 'Ativar'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setDeleteTeamTarget(member)}
                                        title="Remover membro"
                                        className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}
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

              {/* Mobile Cards */}
              <div className="md:hidden space-y-3">
                {filteredTeamMembers.length === 0 ? (
                  <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center text-sm font-medium text-[#334155] dark:text-slate-400">
                    {safeTeamMembers.length === 0
                      ? 'Nenhum membro cadastrado na equipe interna ainda.'
                      : 'Nenhum membro encontrado com os filtros atuais.'}
                  </div>
                ) : (
                  filteredTeamMembers.map((member) => {
                    const roleMeta = TEAM_ROLE_META[member.role];
                    const enabledCount = Object.values(member.permissions).filter(Boolean).length;
                    const isSelf = activeTeamMember?.id === member.id;
                    return (
                      <div
                        key={member.id}
                        className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 shadow-xs"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-bold text-[#0F172A] dark:text-slate-100 truncate">
                              {member.name} {isSelf ? '(Você)' : ''}
                            </div>
                            <div className="text-xs font-mono text-[#334155] dark:text-slate-400 truncate">
                              {member.email}
                            </div>
                          </div>
                          <span className={`px-2 py-0.5 rounded border text-xs font-bold shrink-0 ${roleMeta.badgeCls}`}>
                            {roleMeta.label}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className={member.active ? 'font-bold text-emerald-700 dark:text-emerald-400' : 'font-bold text-red-700 dark:text-red-400'}>
                            {member.active ? 'Ativo' : 'Inativo'}
                          </span>
                          <span className="text-[#334155] dark:text-slate-400">
                            {enabledCount}/{TEAM_PERMISSION_ITEMS.length} permissões
                          </span>
                          <span className="font-mono text-[#334155] dark:text-slate-400">
                            {formatDateTime(member.last_login_at)}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                          <button
                            type="button"
                            onClick={() => openEditTeamModal(member)}
                            className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-slate-200"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Editar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleResetTeamMemberPassword(member)}
                            className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-slate-200"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>Nova Senha</span>
                          </button>
                          {!isSelf && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleToggleTeamMemberActive(member)}
                                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-slate-200"
                              >
                                {member.active ? 'Desativar' : 'Ativar'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTeamTarget(member)}
                                className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-red-600"
                                aria-label="Remover membro"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* RESELLERS TAB */}
          {activeTab === 'resellers' && (isRootMaster || masterPermissions.companies_read) && (
            <MasterResellersTab
              companies={companies}
              canWrite={isRootMaster || masterPermissions.companies_write}
              canDelete={isRootMaster || masterPermissions.companies_delete}
              onRefreshCompanies={() => void loadAll()}
              onResellersChanged={setResellers}
            />
          )}

          {/* AUDIT TAB */}
          {activeTab === 'audit' && (
            <div className="space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleFilterAuditLogs();
                }}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 shadow-xs"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h2 className="font-display text-base font-extrabold text-[#0F172A] dark:text-slate-100">
                    Histórico de Atividade e Auditoria
                  </h2>
                  <button
                    type="button"
                    disabled={exportingAudit}
                    onClick={() => void handleExportAuditCsv()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0B1F4D] hover:bg-[#102A66] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer disabled:opacity-60 self-start sm:self-auto"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{exportingAudit ? 'Exportando...' : 'Exportar CSV'}</span>
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
                  <input
                    type="text"
                    value={auditFilters.q}
                    onChange={(e) => setAuditFilters((prev) => ({ ...prev, q: e.target.value }))}
                    placeholder="Buscar detalhes..."
                    className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="text"
                    value={auditFilters.actor}
                    onChange={(e) => setAuditFilters((prev) => ({ ...prev, actor: e.target.value }))}
                    placeholder="Responsável..."
                    className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="text"
                    value={auditFilters.action}
                    onChange={(e) => setAuditFilters((prev) => ({ ...prev, action: e.target.value }))}
                    placeholder="Ação..."
                    className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <select
                    value={auditFilters.companyId}
                    onChange={(e) => setAuditFilters((prev) => ({ ...prev, companyId: e.target.value }))}
                    className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="all">Todas as empresas</option>
                    <option value="platform">Plataforma Master</option>
                    {safeCompanies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.trade_name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    value={auditFilters.from}
                    onChange={(e) => setAuditFilters((prev) => ({ ...prev, from: e.target.value }))}
                    className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="date"
                    value={auditFilters.to}
                    onChange={(e) => setAuditFilters((prev) => ({ ...prev, to: e.target.value }))}
                    className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    disabled={auditLoading}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    {auditLoading ? 'Filtrando...' : 'Filtrar logs'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const reset = { q: '', actor: '', companyId: 'all', action: '', from: '', to: '' };
                      setAuditFilters(reset);
                      void handleFilterAuditLogs(reset);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Limpar
                  </button>
                </div>
              </form>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
                <div className="sm:hidden px-4 py-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-700/80">
                  Arraste a tabela para o lado →
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800/60 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                        <th className="py-3 px-5">Data / Hora</th>
                        <th className="py-3 px-4">Empresa</th>
                        <th className="py-3 px-4">Responsável</th>
                        <th className="py-3 px-4">Ação</th>
                        <th className="py-3 px-5">Detalhes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs sm:text-sm">
                      {auditLoading || (loading && safeAuditLogs.length === 0) ? (
                        Array.from({ length: 5 }).map((_, idx) => (
                          <tr key={idx} className="animate-pulse">
                            <td colSpan={5} className="py-3.5 px-5">
                              <div className="h-4 w-full bg-slate-200 dark:bg-slate-700/70 rounded" />
                            </td>
                          </tr>
                        ))
                      ) : safeAuditLogs.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-10 text-center text-sm font-medium text-slate-700 dark:text-slate-300">
                            Nenhum registro de auditoria encontrado para os filtros informados.
                          </td>
                        </tr>
                      ) : (
                        safeAuditLogs.map((log) => (
                          <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="py-3 px-5 font-mono text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {formatDateTime(log.created_at)}
                            </td>
                            <td className="py-3 px-4 font-bold text-slate-900 dark:text-slate-100">
                              {log.company_name || 'Plataforma Master'}
                            </td>
                            <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                              {log.actor_name} <span className="text-slate-700 dark:text-slate-300">· {log.actor_role}</span>
                            </td>
                            <td className="py-3 px-4 font-bold text-slate-900 dark:text-slate-100">{log.action}</td>
                            <td className="py-3 px-5 font-medium text-slate-700 dark:text-slate-300">{log.details}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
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
              {companyFormError && (
                <div className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs sm:text-sm font-semibold text-red-700 dark:text-red-300">
                  {companyFormError}
                </div>
              )}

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
                    {SEGMENT_GROUPS.map((group) => (
                      <optgroup key={group.label} label={group.label}>
                        {group.segments.map((segKey) => (
                          <option key={segKey} value={segKey}>
                            {SEGMENT_LABELS[segKey]}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                    Revendedor Vinculado (opcional)
                  </label>
                  <select
                    value={cResellerId}
                    onChange={(e) => setCResellerId(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  >
                    <option value="">Sem revendedor (venda direta)</option>
                    {resellers.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.codigo_indicacao})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                    Plano de Créditos (Revendedor)
                  </label>
                  <select
                    value={cCreditPlan}
                    onChange={(e) => setCCreditPlan(e.target.value as '' | ResellerCreditPlanSlug)}
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  >
                    <option value="">Padrão (Essencial · 1 cr / 30d)</option>
                    {RESELLER_CREDIT_PLANS.map((plan) => (
                      <option key={plan.slug} value={plan.slug}>
                        {plan.label} ({plan.credit_cost} cr / {plan.days}d)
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

              <div className="space-y-4 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                      Plano de Assinatura *
                    </label>
                    <select
                      value={cPlanId}
                      onChange={(e) => handlePlanSelectionInCompanyForm(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    >
                      {safePlans.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} · {formatBRL(p.price_monthly)}/mês · {formatPlanUsersLimit(p.max_users)} · {formatPlanProductsLimit(p.max_products)}
                        </option>
                      ))}
                    </select>
                    {(() => {
                      const selectedPlan = safePlans.find((p) => p.id === cPlanId);
                      if (!selectedPlan) return null;
                      return (
                        <div className="mt-1.5 text-xs font-medium text-[#334155] dark:text-slate-400">
                          Limites do plano: {formatPlanUsersLimit(selectedPlan.max_users)} ·{' '}
                          {formatPlanProductsLimit(selectedPlan.max_products)} ·{' '}
                          {formatPlanSalesLimit(selectedPlan.max_monthly_sales)}
                        </div>
                      );
                    })()}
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

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                      {editingCompany ? 'Status da Assinatura' : 'Status Inicial'}
                    </label>
                    <select
                      value={cSubStatus}
                      onChange={(e) => setCSubStatus(e.target.value as 'active' | 'trial' | 'pending')}
                      className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    >
                      {INITIAL_SUB_STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-bold text-[#0F172A] dark:text-slate-200">
                        Data de Vencimento *
                      </label>
                      <div className="flex items-center gap-1.5">
                        {[7, 30, 90].map((days) => (
                          <button
                            key={days}
                            type="button"
                            onClick={() => setCExpiresAt(defaultExpiryDateInput(days))}
                            className="px-1.5 py-0.5 rounded text-[11px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 cursor-pointer"
                          >
                            +{days}d
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      type="date"
                      required
                      value={cExpiresAt}
                      onChange={(e) => setCExpiresAt(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <label className="flex items-start gap-2.5 text-xs font-semibold text-[#0F172A] dark:text-slate-200 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={cIsSample}
                      onChange={(e) => setCIsSample(e.target.checked)}
                      className="mt-0.5 accent-cyan-600"
                    />
                    <span>
                      <strong>Empresa de exemplo</strong>
                      <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Exclui esta loja do MRR, total de empresas, usuários e vendas reais da Visão Geral.
                      </span>
                    </span>
                  </label>
                  <div>
                    <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                      Motivo de exceção de limites (opcional)
                    </label>
                    <input
                      type="text"
                      value={cLimitOverrideReason}
                      onChange={(e) => setCLimitOverrideReason(e.target.value)}
                      placeholder="Ex: Contrato especial negociado"
                      className="w-full px-3 py-2 text-xs font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950"
                    />
                  </div>
                </div>
              </div>

              {!editingCompany && (
                <div className="p-4 rounded-lg bg-[#F8FAFC] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#0F172A] dark:text-slate-100">
                      <Shield className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                      <span>Credenciais Iniciais de Acesso do Cliente</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCPassword(generateClientPassword(12));
                        setCopiedFormPwd(false);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Gerar senha</span>
                    </button>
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
                      <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Senha inicial (mín. 6)</label>
                      <div className="flex items-center gap-1.5">
                        <input
                          value={cPassword}
                          onChange={(e) => {
                            setCPassword(e.target.value);
                            setCopiedFormPwd(false);
                          }}
                          placeholder="Auto se vazia"
                          autoComplete="new-password"
                          className="w-full min-w-0 px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                        {cPassword && (
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(cPassword);
                              setCopiedFormPwd(true);
                              setTimeout(() => setCopiedFormPwd(false), 1800);
                            }}
                            title="Copiar senha"
                            className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                          >
                            {copiedFormPwd ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-[#0F172A] dark:text-slate-200">
                    Observação Interna (apenas equipe Master)
                  </label>
                  <span className="text-[11px] font-medium text-[#334155] dark:text-slate-400 tabular-nums">
                    {cInternalNotes.length}/1000
                  </span>
                </div>
                <textarea
                  value={cInternalNotes}
                  onChange={(e) => setCInternalNotes(e.target.value)}
                  maxLength={1000}
                  rows={2}
                  placeholder="Ex.: Cliente veio por indicação, cortesia combinada de 30 dias..."
                  className="w-full px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-400 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600 resize-none"
                />
              </div>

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
              <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-slate-100">
                {createdCredentials.title || 'Credenciais Geradas'}
              </h3>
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
                <span className="text-xs font-semibold text-[#334155] dark:text-slate-400 block">
                  {createdCredentials.accountLabel || 'Usuário:'}
                </span>
                <strong>{createdCredentials.username}</strong>
              </div>
              <div>
                <span className="text-xs font-semibold text-[#334155] dark:text-slate-400 block">Senha:</span>
                <strong>{createdCredentials.password}</strong>
              </div>
            </div>
            {(createdCredentials.planName || createdCredentials.subscriptionStatus || createdCredentials.expiresAt) && (
              <div className="p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 space-y-1.5 text-xs text-[#0F172A] dark:text-slate-200">
                {createdCredentials.planName && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#334155] dark:text-slate-400 font-medium">Plano</span>
                    <strong className="font-bold">{createdCredentials.planName}</strong>
                  </div>
                )}
                {createdCredentials.subscriptionStatus && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#334155] dark:text-slate-400 font-medium">Status inicial</span>
                    <strong className="font-bold">
                      {SUBSCRIPTION_META[createdCredentials.subscriptionStatus]?.label || createdCredentials.subscriptionStatus}
                    </strong>
                  </div>
                )}
                {createdCredentials.expiresAt && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#334155] dark:text-slate-400 font-medium">Vencimento</span>
                    <strong className="font-bold font-mono">{formatShortDate(createdCredentials.expiresAt)}</strong>
                  </div>
                )}
                {createdCredentials.hasInternalNotes && (
                  <div className="pt-1 border-t border-emerald-200/70 dark:border-emerald-900/60 text-[11px] font-medium text-[#334155] dark:text-slate-400">
                    Observação interna salva com segurança nos detalhes da empresa (não registrada nos logs).
                  </div>
                )}
              </div>
            )}
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  const accountText = createdCredentials.accountLabel
                    ? `${createdCredentials.accountLabel} ${createdCredentials.username}`
                    : `Usuário: ${createdCredentials.username}`;
                  const extraLines: string[] = [];
                  if (createdCredentials.planName) extraLines.push(`Plano: ${createdCredentials.planName}`);
                  if (createdCredentials.expiresAt) {
                    extraLines.push(`Vencimento: ${formatShortDate(createdCredentials.expiresAt)}`);
                  }
                  const suffix = extraLines.length > 0 ? `\n${extraLines.join('\n')}` : '';
                  navigator.clipboard.writeText(
                    `Conta: ${createdCredentials.companyName}\n${accountText}\nSenha: ${createdCredentials.password}${suffix}`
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
                    {SEGMENT_LABELS[detailsDrawer.company.segment] || detailsDrawer.company.segment} · Plano {detailsDrawer.company.plan_name} ·{' '}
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

            {detailsDrawer.company.internal_notes && (
              <div className="p-3.5 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30">
                <div className="text-xs font-bold text-amber-900 dark:text-amber-300 mb-1">
                  Observação Interna (Master)
                </div>
                <p className="text-xs font-medium text-amber-950 dark:text-amber-100 whitespace-pre-wrap break-words">
                  {detailsDrawer.company.internal_notes}
                </p>
              </div>
            )}

            <div>
              <h4 className="font-display text-sm font-extrabold text-[#0F172A] dark:text-slate-100 mb-2">Usuários da Empresa</h4>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                {detailsDrawer.users.map((u) => (
                  <div key={u.id} className="p-3 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-bold text-[#0F172A] dark:text-slate-100">{u.name}</div>
                      <div className="font-mono font-medium text-[#334155] dark:text-slate-400">@{u.username} · {u.role}</div>
                    </div>
                    {(isRootMaster || masterPermissions.users_reset_password) && (
                      <button
                        type="button"
                        onClick={() => handleResetUserPassword(u)}
                        className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Resetar Senha
                      </button>
                    )}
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

            <div className="pt-2 flex flex-col gap-2">
              {(isRootMaster || masterPermissions.companies_write) && (
                <button
                  type="button"
                  onClick={() => setCatalogSeedTarget(detailsDrawer.company)}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg border border-cyan-300 dark:border-cyan-800 bg-cyan-50 dark:bg-cyan-950/50 hover:bg-cyan-100 dark:hover:bg-cyan-900/60 text-cyan-900 dark:text-cyan-200 text-xs sm:text-sm font-bold cursor-pointer"
                >
                  <PackagePlus className="w-4 h-4" />
                  <span>Popular produtos de exemplo</span>
                </button>
              )}
              {(isRootMaster || masterPermissions.companies_impersonate) && (
                <button
                  type="button"
                  onClick={() => requestImpersonateCompany(detailsDrawer.company)}
                  className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold cursor-pointer"
                >
                  Acessar Painel Completo da Empresa
                </button>
              )}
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

      {/* Create / Edit Team Member Modal */}
      {teamModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <UserCog className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
                <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-slate-100">
                  {editingTeamMember ? `Editar Membro: ${editingTeamMember.name}` : 'Novo Membro da Equipe Up Vendas'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTeamModalOpen(false)}
                className="p-1.5 text-[#334155] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveTeamMember} className="mt-5 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Nome Completo *</label>
                  <input
                    required
                    value={tName}
                    onChange={(e) => setTName(e.target.value)}
                    placeholder="Ex: Ana Paula Silva"
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">E-mail de Acesso *</label>
                  <input
                    type="email"
                    required
                    value={tEmail}
                    onChange={(e) => setTEmail(e.target.value)}
                    placeholder="ana@upvendas.com"
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Função / Perfil *</label>
                  <select
                    value={tRole}
                    onChange={(e) => handleSelectTeamRole(e.target.value as PlatformTeamRole)}
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  >
                    <option value="suporte">Suporte</option>
                    <option value="operacao">Operação</option>
                    <option value="admin_equipe">Admin da Equipe</option>
                  </select>
                  <p className="mt-1 text-[11px] font-medium text-[#334155] dark:text-slate-400">
                    {TEAM_ROLE_META[tRole].summary}
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                    {editingTeamMember ? 'Nova Senha (opcional — mantém a atual se vazio)' : 'Senha Inicial (opcional — gera automática)'}
                  </label>
                  <input
                    type="password"
                    minLength={tPassword ? 6 : undefined}
                    value={tPassword}
                    onChange={(e) => setTPassword(e.target.value)}
                    placeholder={editingTeamMember ? 'Deixe em branco para manter' : 'Mín. 6 caracteres ou automática'}
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60">
                <div>
                  <div className="text-xs font-bold text-[#0F172A] dark:text-slate-100">Status da Conta</div>
                  <div className="text-[11px] font-medium text-[#334155] dark:text-slate-400">
                    Membros inativos perdem imediatamente o acesso ao Painel Master.
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-bold text-[#0F172A] dark:text-slate-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={tActive}
                    disabled={editingTeamMember?.id === activeTeamMember?.id}
                    onChange={(e) => setTActive(e.target.checked)}
                    className="accent-emerald-600"
                  />
                  <span>{tActive ? 'Ativo' : 'Inativo'}</span>
                </label>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="text-xs font-bold text-[#0F172A] dark:text-slate-200">
                    Permissões Granulares do Membro
                  </div>
                  <button
                    type="button"
                    onClick={() => setTPermissions(defaultPermissionsForTeamRole(tRole))}
                    className="text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    Aplicar padrão ({TEAM_ROLE_META[tRole].label})
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {TEAM_PERMISSION_ITEMS.map((item) => {
                    const lockSelfTeamManage =
                      editingTeamMember?.id === activeTeamMember?.id && item.key === 'team_manage';
                    return (
                      <label
                        key={item.key}
                        className="flex items-start gap-2.5 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={tPermissions[item.key]}
                          disabled={lockSelfTeamManage}
                          onChange={(e) =>
                            setTPermissions({
                              ...tPermissions,
                              [item.key]: e.target.checked,
                            })
                          }
                          className="mt-0.5 accent-emerald-600"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#0F172A] dark:text-slate-100">{item.label}</div>
                          <div className="text-[11px] font-medium text-[#334155] dark:text-slate-400 leading-snug">
                            {item.hint}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-[11px] font-medium text-[#334155] dark:text-slate-400">
                Proteção Master: nenhuma conta da equipe interna pode alterar a senha ou o e-mail do Administrador Master principal.
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setTeamModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs sm:text-sm font-bold cursor-pointer"
                >
                  {saving ? 'Salvando...' : editingTeamMember ? 'Salvar Alterações' : 'Cadastrar Membro'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Team Member Confirmation Modal */}
      {deleteTeamTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-slate-100">
                Remover Membro da Equipe
              </h3>
              <button
                type="button"
                onClick={() => setDeleteTeamTarget(null)}
                className="p-1 text-[#334155] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm font-medium text-[#334155] dark:text-slate-300">
              Tem certeza que deseja remover <strong className="text-[#0F172A] dark:text-slate-100">{deleteTeamTarget.name}</strong> ({deleteTeamTarget.email}) da equipe interna da Up Vendas? Esta ação revoga o acesso imediatamente.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTeamTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleConfirmDeleteTeamMember()}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs sm:text-sm font-bold cursor-pointer"
              >
                {saving ? 'Removendo...' : 'Confirmar Remoção'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Seed Sample Companies Confirmation Modal */}
      {seedModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-cyan-50 dark:bg-cyan-950/60 border border-cyan-200 dark:border-cyan-800 flex items-center justify-center">
                  <Sparkles className="w-5 h-5 text-cyan-700 dark:text-cyan-300" />
                </div>
                <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-slate-100">
                  Criar empresas de exemplo por segmento
                </h3>
              </div>
              <button
                type="button"
                disabled={seedingSamples}
                onClick={() => setSeedModalOpen(false)}
                className="p-1 text-[#334155] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-slate-100 cursor-pointer disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-2.5 text-sm font-medium text-[#334155] dark:text-slate-300">
              <p>
                Esta ação vai gerar no banco real uma empresa modelo identificada com{' '}
                <strong className="text-[#0F172A] dark:text-slate-100">[Exemplo]</strong> para cada um dos{' '}
                <strong className="text-[#0F172A] dark:text-slate-100">{Object.keys(SEGMENT_LABELS).length}</strong>{' '}
                segmentos do sistema (Supermercado, Farmácia, Açougue, Açaiteria, Sorveteria, Lava Jato e demais).
              </p>
              <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm">
                <li>Cada loja recebe categorias, produtos/serviços com SKU e preço, cliente fictício e caixa aberto para testar o PDV Tradicional via Modo Suporte Master.</li>
                <li>Operação 100% idempotente: se rodar novamente, empresas e itens já criados não serão duplicados nem sobrescritos.</li>
                <li>Não afeta nem mistura dados com o modo demo local.</li>
              </ul>
            </div>
            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                disabled={seedingSamples}
                onClick={() => setSeedModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={seedingSamples}
                onClick={() => void handleConfirmSeedSamples()}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs sm:text-sm font-bold cursor-pointer"
              >
                {seedingSamples && <RefreshCw className="w-4 h-4 animate-spin" />}
                <span>{seedingSamples ? 'Criando exemplos...' : 'Confirmar e criar exemplos'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Seed Single Company Catalog Confirmation Modal */}
      {catalogSeedTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-cyan-50 dark:bg-cyan-950/60 border border-cyan-200 dark:border-cyan-800 flex items-center justify-center">
                  <PackagePlus className="w-5 h-5 text-cyan-700 dark:text-cyan-300" />
                </div>
                <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-slate-100">
                  Popular produtos de exemplo
                </h3>
              </div>
              <button
                type="button"
                disabled={seedingCatalog}
                onClick={() => setCatalogSeedTarget(null)}
                className="p-1 text-[#334155] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-slate-100 cursor-pointer disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-2.5 text-sm font-medium text-[#334155] dark:text-slate-300">
              <p>
                Esta ação vai adicionar o catálogo modelo do segmento{' '}
                <strong className="text-[#0F172A] dark:text-slate-100">
                  {SEGMENT_LABELS[catalogSeedTarget.segment] || catalogSeedTarget.segment}
                </strong>{' '}
                na empresa{' '}
                <strong className="text-[#0F172A] dark:text-slate-100">
                  {catalogSeedTarget.trade_name}
                </strong>
                .
              </p>
              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm">
                Itens atuais nesta loja:{' '}
                <strong className="text-[#0F172A] dark:text-slate-100 tabular-nums">
                  {catalogSeedTarget.products_count ?? 0}
                </strong>
                {(catalogSeedTarget.products_count ?? 0) > 0 && (
                  <span className="block mt-1 text-xs text-amber-800 dark:text-amber-300">
                    Esta loja já possui itens cadastrados. Apenas categorias e produtos/serviços de exemplo que ainda não existirem serão adicionados.
                  </span>
                )}
              </div>
              <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm">
                <li>Inclui 4 categorias, 11–12 produtos/serviços variados, SKUs e códigos de barras EAN-13 únicos, preços, estoque inicial e metadados de ícone de fallback.</li>
                <li>Operação 100% idempotente: nunca duplica nem sobrescreve itens já editados pelo cliente.</li>
                <li>Estritamente isolada por empresa e sem misturar dados com o modo demo local.</li>
              </ul>
            </div>
            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                disabled={seedingCatalog}
                onClick={() => setCatalogSeedTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={seedingCatalog}
                onClick={() => void handleConfirmSeedCompanyCatalog()}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs sm:text-sm font-bold cursor-pointer"
              >
                {seedingCatalog && <RefreshCw className="w-4 h-4 animate-spin" />}
                <span>{seedingCatalog ? 'Populando catálogo...' : 'Confirmar e popular catálogo'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Impersonation Reason Modal */}
      {impersonateTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <form
            onSubmit={confirmImpersonateCompany}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-slate-100">
                  Acessar como Suporte
                </h3>
                <p className="text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-400 mt-0.5">
                  Loja: <strong>{impersonateTarget.trade_name}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImpersonateTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300 leading-relaxed">
              Este acesso será registrado na auditoria com seu usuário, data/hora e motivo, e exibirá uma faixa permanente de suporte dentro da loja.
            </p>
            {impersonateError && (
              <div className="p-2.5 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs font-semibold text-red-700 dark:text-red-300">
                {impersonateError}
              </div>
            )}
            <div>
              <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                Motivo do acesso (mín. 5 caracteres) *
              </label>
              <input
                type="text"
                required
                autoFocus
                value={impersonateReason}
                onChange={(e) => setImpersonateReason(e.target.value)}
                placeholder="Ex: Chamado #42 — ajudar na configuração do caixa"
                className="w-full px-3 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setImpersonateTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={impersonatingNow}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {impersonatingNow ? 'Abrindo...' : 'Confirmar e acessar'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Billing Sweep Modal */}
      {sweepConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-4">
            <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-slate-100">
              Executar Rotina de Vencimento
            </h3>
            <p className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300 leading-relaxed">
              Esta rotina vai atualizar empresas reais com assinatura vencida para <strong>Vencida</strong>, suspender aquelas que ultrapassaram <strong>{billingGraceInput} dia(s) de carência</strong> (mantendo todos os dados salvos) e registrar avisos deduplicados em Auditoria.
            </p>
            <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg p-3">
              Dica: use &quot;Simular rotina (dry-run)&quot; antes se quiser conferir a lista sem alterar nenhum registro.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                disabled={runningSweep}
                onClick={() => setSweepConfirmOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={runningSweep}
                onClick={() => void handleRunBillingSweep(false)}
                className="px-4 py-2 rounded-lg bg-[#0B1F4D] hover:bg-[#102A66] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {runningSweep ? 'Executando...' : 'Confirmar execução'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2FA Setup / Manage Modal */}
      {twoFaModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-slate-100 flex items-center gap-2">
                <Lock className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                <span>Segurança em 2 Etapas (2FA)</span>
              </h3>
              <button
                type="button"
                onClick={() => setTwoFaModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {twoFaError && (
              <div className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs font-semibold text-red-700 dark:text-red-300">
                {twoFaError}
              </div>
            )}

            {twoFaRecoveryCodes.length > 0 && (
              <div className="p-4 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 space-y-2">
                <p className="text-xs font-extrabold text-emerald-900 dark:text-emerald-200">
                  2FA ativado! Salve estes códigos de recuperação em local seguro (mostrados apenas uma vez):
                </p>
                <div className="grid grid-cols-2 gap-1.5 font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                  {twoFaRecoveryCodes.map((code) => (
                    <div key={code} className="px-2 py-1 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-center">
                      {code}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {!twoFaStatus?.enabled && !twoFaSetupData && (
              <div className="space-y-3">
                <p className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300 leading-relaxed">
                  Conta: <strong>{twoFaStatus?.account_label || session.masterEmail}</strong>. Proteja o acesso ao Painel Master usando um aplicativo autenticador (Google Authenticator, Authy, 1Password etc.).
                </p>
                <button
                  type="button"
                  disabled={twoFaBusy}
                  onClick={() => void handleStartTwoFaSetup()}
                  className="w-full py-2.5 px-4 rounded-lg bg-[#0B1F4D] hover:bg-[#102A66] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] text-white text-sm font-bold cursor-pointer disabled:opacity-60"
                >
                  {twoFaBusy ? 'Gerando chave...' : 'Gerar chave de configuração 2FA'}
                </button>
              </div>
            )}

            {!twoFaStatus?.enabled && twoFaSetupData && (
              <form onSubmit={handleEnableTwoFa} className="space-y-4">
                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 space-y-2">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    1. Adicione esta chave manual no seu aplicativo autenticador (TOTP · SHA1 · 6 dígitos):
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 px-2.5 py-2 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono text-xs font-bold break-all">
                      {twoFaSetupData.secret}
                    </code>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(twoFaSetupData.secret);
                          setCopiedSecret(true);
                          setTimeout(() => setCopiedSecret(false), 1800);
                        } catch {}
                      }}
                      className="p-2 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {copiedSecret ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                    </button>
                  </div>
                  <a
                    href={twoFaSetupData.otpauth_uri}
                    className="inline-block text-xs font-bold text-[#2563EB] dark:text-blue-400 hover:underline"
                  >
                    Abrir no app autenticador (otpauth://)
                  </a>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                    2. Digite o código de 6 dígitos exibido no app
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={twoFaVerifyCode}
                    onChange={(e) => setTwoFaVerifyCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="000000"
                    className="w-full px-3 py-2.5 text-center font-mono text-lg font-bold tracking-widest rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <button
                  type="submit"
                  disabled={twoFaBusy || twoFaVerifyCode.length !== 6}
                  className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold cursor-pointer disabled:opacity-60"
                >
                  {twoFaBusy ? 'Confirmando...' : 'Ativar 2FA agora'}
                </button>
              </form>
            )}

            {twoFaStatus?.enabled && (
              <form onSubmit={handleDisableTwoFa} className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  2FA ativo. Códigos de recuperação restantes: <strong>{twoFaStatus.recovery_codes_remaining}</strong>.
                  Para desativar, confirme um código atual do app ou código de recuperação:
                </p>
                <input
                  type="text"
                  required
                  value={twoFaDisableCode}
                  onChange={(e) => setTwoFaDisableCode(e.target.value)}
                  placeholder="000000 ou XXXX-XXXX"
                  className="w-full px-3 py-2 font-mono text-sm font-bold rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={twoFaBusy}
                  className="w-full py-2 px-4 rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {twoFaBusy ? 'Desativando...' : 'Desativar 2FA'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
