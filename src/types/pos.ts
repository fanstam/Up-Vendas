export type BusinessSegment =
  | 'supermercado'
  | 'mercadinho'
  | 'hortifruti'
  | 'acougue'
  | 'casa_de_carnes'
  | 'peixaria'
  | 'padaria'
  | 'confeitaria'
  | 'doceria'
  | 'cafeteria'
  | 'acaiteria'
  | 'sorveteria'
  | 'restaurante'
  | 'lanchonete'
  | 'hamburgueria'
  | 'pizzaria'
  | 'marmitaria'
  | 'bar'
  | 'adega'
  | 'distribuidora_bebidas'
  | 'farmacia'
  | 'drogaria'
  | 'otica'
  | 'suplementos'
  | 'barbearia'
  | 'salao_beleza'
  | 'cosmeticos'
  | 'perfumaria'
  | 'vestuario'
  | 'calcados'
  | 'bijuterias'
  | 'lava_jato'
  | 'oficina_mecanica'
  | 'autopecas'
  | 'borracharia'
  | 'estetica_automotiva'
  | 'eletronicos'
  | 'loja_celulares'
  | 'informatica'
  | 'assistencia_tecnica'
  | 'pet_shop'
  | 'agropecuaria'
  | 'material_construcao'
  | 'ferragens'
  | 'floricultura'
  | 'variedades'
  | 'papelaria'
  | 'grafica'
  | 'tabacaria'
  | 'lavanderia'
  | 'servicos';

export type CompanyStatus = 'active' | 'suspended' | 'blocked';

export type UserRole = 'owner' | 'manager' | 'cashier' | 'stockist';

export interface FeatureFlags {
  pos: boolean;
  products: boolean;
  services: boolean;
  inventory: boolean;
  customers: boolean;
  suppliers: boolean;
  employees: boolean;
  cash_register: boolean;
  reports: boolean;
  custom_branding: boolean;
}

export interface UserPermissions {
  pos: boolean;
  products: boolean;
  inventory: boolean;
  customers: boolean;
  suppliers: boolean;
  employees: boolean;
  cash_register: boolean;
  reports: boolean;
  settings: boolean;
}

export interface NicheSettings {
  allow_decimal_qty: boolean;
  require_open_register: boolean;
  track_expiry_batch: boolean;
  track_size_color: boolean;
  track_warranty_serial: boolean;
  enable_table_reference: boolean;
  default_tax_note: string;
  pix_key?: string;
  printer_paper_width?: '58' | '80';
  auto_print_receipt?: boolean;
  allow_discount?: boolean;
  max_discount_percent?: number;
  require_customer_on_sale?: boolean;
}

export interface SidebarConfigItem {
  id: string;
  label: string;
  visible: boolean;
}

export interface Plan {
  id: string;
  name: string;
  slug: string;
  price_monthly: number;
  max_users: number;
  max_products: number;
  max_monthly_sales: number;
  default_features: FeatureFlags;
  description: string;
  company_count?: number;
}

/**
 * Single source of truth for public plan pricing used by the site, Master fallback and DB seed.
 */
export const UNIFIED_PLAN_PRICES: Readonly<Record<string, { name: string; price_monthly: number; cycle_days: number }>> = {
  plan_essencial: { name: 'Essencial', price_monthly: 39.9, cycle_days: 30 },
  plan_profissional: { name: 'Profissional', price_monthly: 79.9, cycle_days: 30 },
  plan_enterprise: { name: 'Master / Empresarial', price_monthly: 129.9, cycle_days: 30 },
};

export function formatUnifiedPlanPriceBRL(price: number): string {
  return price.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export type SubscriptionStatus = 'active' | 'trial' | 'past_due' | 'cancelled' | 'pending';

export interface SubscriptionInvoice {
  id: string;
  company_id: string;
  plan_id: string;
  plan_name: string;
  amount: number;
  billing_type: 'pix' | 'checkout' | 'recurring';
  status: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'refunded';
  mp_payment_id: string;
  mp_preference_id: string;
  mp_preapproval_id: string;
  external_reference: string;
  checkout_url: string;
  pix_qr_code: string;
  pix_qr_code_base64?: string;
  pix_expiration: string | null;
  period_start: string | null;
  period_end: string | null;
  firestore_synced: boolean;
  created_at: string;
  updated_at: string;
}

export interface Company {
  id: string;
  name: string;
  trade_name: string;
  document: string;
  segment: BusinessSegment;
  email: string;
  phone: string;
  address: string;
  status: CompanyStatus;
  plan_id: string;
  plan_name?: string;
  subscription_status?: SubscriptionStatus;
  subscription_expires_at?: string | null;
  mp_preapproval_id?: string;
  mp_last_payment_id?: string;
  subscription_synced_at?: string | null;
  max_users: number;
  max_products: number;
  max_monthly_sales?: number;
  features: FeatureFlags;
  theme_color: string;
  logo_initials: string;
  logo_url?: string;
  payment_methods: string[];
  receipt_footer: string;
  sidebar_order: SidebarConfigItem[];
  niche_settings: NicheSettings;
  internal_notes?: string;
  is_sample?: boolean;
  grace_suspended_at?: string | null;
  limit_override_reason?: string;
  last_billing_notice_stage?: string;
  last_billing_notice_at?: string | null;
  last_billing_notice_for_expiry?: string | null;
  reseller_id?: string | null;
  reseller_name?: string | null;
  created_by_reseller_id?: string | null;
  credit_plan?: ResellerCreditPlanSlug | null;
  last_access_at: string | null;
  last_sale_at?: string | null;
  created_at: string;
  // Computed stats in Master view
  users_count?: number;
  products_count?: number;
  sales_count?: number;
  total_revenue?: number;
}

export type PlanLimitResource = 'users' | 'products' | 'monthly_sales';

export interface PlanUsageSummary {
  plan_id: string;
  plan_name: string;
  users_used: number;
  max_users: number;
  products_used: number;
  max_products: number;
  monthly_sales_used: number;
  max_monthly_sales: number;
}

export interface CompanyUser {
  id: string;
  company_id: string;
  company_name?: string;
  name: string;
  username: string;
  role: UserRole;
  permissions: UserPermissions;
  active: boolean;
  last_login_at: string | null;
  created_at: string;
}

export interface Category {
  id: string;
  company_id: string;
  name: string;
  type: 'product' | 'service';
  color: string;
}

export interface ProductAttributes {
  batch?: string;
  expiry?: string;
  size?: string;
  color?: string;
  warranty_months?: string;
  brand?: string;
  cut_origin?: string;
  allow_variable_price?: boolean;
  fallback_icon?: string;
}

export interface Product {
  id: string;
  company_id: string;
  category_id: string | null;
  category_name?: string;
  sku: string;
  barcode: string;
  name: string;
  item_type: 'product' | 'service';
  unit: string;
  cost_price: number;
  sale_price: number;
  stock_qty: number;
  min_stock: number;
  attributes: ProductAttributes;
  active: boolean;
  created_at: string;
}

export interface StockMovement {
  id: string;
  company_id: string;
  product_id: string;
  product_name?: string;
  product_unit?: string;
  user_id: string;
  user_name: string;
  type: 'entry' | 'exit' | 'adjustment' | 'sale';
  quantity: number;
  previous_qty: number;
  new_qty: number;
  reason: string;
  created_at: string;
}

export interface Customer {
  id: string;
  company_id: string;
  name: string;
  document: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  total_spent: number;
  visits_count: number;
  credit_balance?: number;
  credit_limit?: number;
  created_at: string;
}

export interface CustomerCreditPayment {
  id: string;
  company_id: string;
  customer_id: string;
  user_id: string;
  user_name: string;
  amount: number;
  payment_method: string;
  notes: string;
  created_at: string;
}

export interface Supplier {
  id: string;
  company_id: string;
  name: string;
  document: string;
  contact_name: string;
  phone: string;
  email: string;
  category: string;
  notes: string;
  created_at: string;
}

export interface CashMethodReconciliation {
  expected: number;
  counted: number;
  diff: number;
}

export interface CashClosingBreakdown {
  cash: CashMethodReconciliation;
  pix: CashMethodReconciliation;
  debit: CashMethodReconciliation;
  credit: CashMethodReconciliation;
  crediario?: number;
  blind_count?: boolean;
  total_expected: number;
  total_counted: number;
  total_diff: number;
}

export interface CashRegister {
  id: string;
  company_id: string;
  user_id: string;
  user_name: string;
  status: 'open' | 'closed';
  opening_amount: number;
  closing_amount: number | null;
  expected_amount: number;
  total_sales_cash: number;
  total_sales_card: number;
  total_sales_debit?: number;
  total_sales_credit?: number;
  total_sales_pix: number;
  total_sales_crediario?: number;
  total_bleeds: number;
  total_supplies: number;
  closing_breakdown?: CashClosingBreakdown | null;
  notes: string;
  opened_at: string;
  closed_at: string | null;
}

export interface CashMovement {
  id: string;
  company_id: string;
  register_id: string;
  user_id: string;
  user_name: string;
  type: 'opening' | 'supply' | 'bleed' | 'sale' | 'closing';
  amount: number;
  description: string;
  created_at: string;
}

export interface SaleItem {
  id: string;
  company_id: string;
  sale_id: string;
  product_id: string | null;
  product_name: string;
  unit: string;
  quantity: number;
  unit_price: number;
  total_price: number;
}

export interface Sale {
  id: string;
  company_id: string;
  register_id: string | null;
  user_id: string;
  user_name: string;
  customer_id: string | null;
  customer_name: string | null;
  client_sale_id?: string | null;
  offline_pending?: boolean;
  sale_number: number;
  subtotal: number;
  discount: number;
  total: number;
  payment_method: string;
  payment_details: {
    received_amount?: number;
    change_amount?: number;
    installments?: number;
    table_reference?: string;
    card_fee_percent?: number;
    card_fee_amount?: number;
    card_fee_mode?: 'gross_up' | 'simple';
    mixed_payments?: Array<{
      method: string;
      amount: number;
    }>;
  };
  status: 'completed' | 'cancelled';
  notes: string;
  created_at: string;
  items?: SaleItem[];
}

export interface AuditLog {
  id: string;
  company_id: string | null;
  company_name?: string | null;
  actor_name: string;
  actor_role: string;
  action: string;
  details: string;
  created_at: string;
}

export type PlatformTeamRole = 'suporte' | 'operacao' | 'admin_equipe';

export interface PlatformTeamPermissions {
  overview: boolean;
  companies_read: boolean;
  companies_write: boolean;
  companies_impersonate: boolean;
  companies_delete: boolean;
  users_read: boolean;
  users_write: boolean;
  users_reset_password: boolean;
  plans_read: boolean;
  plans_write: boolean;
  billing_read: boolean;
  billing_sync: boolean;
  audit_read: boolean;
  team_manage: boolean;
}

export interface PlatformTeamMember {
  id: string;
  name: string;
  email: string;
  role: PlatformTeamRole;
  permissions: PlatformTeamPermissions;
  active: boolean;
  totp_enabled?: boolean;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export const FULL_PLATFORM_TEAM_PERMISSIONS: PlatformTeamPermissions = {
  overview: true,
  companies_read: true,
  companies_write: true,
  companies_impersonate: true,
  companies_delete: true,
  users_read: true,
  users_write: true,
  users_reset_password: true,
  plans_read: true,
  plans_write: true,
  billing_read: true,
  billing_sync: true,
  audit_read: true,
  team_manage: true,
};

export function defaultPermissionsForTeamRole(role: PlatformTeamRole): PlatformTeamPermissions {
  switch (role) {
    case 'admin_equipe':
      return { ...FULL_PLATFORM_TEAM_PERMISSIONS };
    case 'operacao':
      return {
        overview: true,
        companies_read: true,
        companies_write: true,
        companies_impersonate: true,
        companies_delete: false,
        users_read: true,
        users_write: true,
        users_reset_password: false,
        plans_read: true,
        plans_write: true,
        billing_read: true,
        billing_sync: true,
        audit_read: true,
        team_manage: false,
      };
    case 'suporte':
    default:
      return {
        overview: true,
        companies_read: true,
        companies_write: false,
        companies_impersonate: true,
        companies_delete: false,
        users_read: true,
        users_write: false,
        users_reset_password: false,
        plans_read: true,
        plans_write: false,
        billing_read: true,
        billing_sync: false,
        audit_read: true,
        team_manage: false,
      };
  }
}

export const PLATFORM_TEAM_ROLE_LABELS: Record<PlatformTeamRole, string> = {
  suporte: 'Suporte',
  operacao: 'Operação',
  admin_equipe: 'Admin da Equipe',
};

export type ResellerStatus = 'ativo' | 'pendente' | 'bloqueado';

export type ResellerCommissionStatus = 'pendente' | 'pago';

export type ResellerBillingMode = 'commission' | 'credits';

export type ResellerCreditPlanSlug = 'essencial' | 'pro' | 'completo';

export type ResellerCreditTxType = 'recarga' | 'consumo' | 'ajuste';

export interface ResellerCreditPlanDef {
  slug: ResellerCreditPlanSlug;
  label: string;
  credit_cost: number;
  days: number;
  description: string;
}

export const RESELLER_CREDIT_PLANS: readonly ResellerCreditPlanDef[] = [
  {
    slug: 'essencial',
    label: 'Essencial',
    credit_cost: 1,
    days: 30,
    description: 'Ideal para pequenos comércios · 1 crédito / 30 dias',
  },
  {
    slug: 'pro',
    label: 'Pro',
    credit_cost: 2,
    days: 30,
    description: 'Operação completa e relatórios · 2 créditos / 30 dias',
  },
  {
    slug: 'completo',
    label: 'Completo',
    credit_cost: 3,
    days: 30,
    description: 'Escala total e multi-turnos · 3 créditos / 30 dias',
  },
];

export const RESELLER_CREDIT_PLAN_MAP: Record<ResellerCreditPlanSlug, ResellerCreditPlanDef> = {
  essencial: RESELLER_CREDIT_PLANS[0],
  pro: RESELLER_CREDIT_PLANS[1],
  completo: RESELLER_CREDIT_PLANS[2],
};

export function resolveResellerCreditPlan(value?: string | null): ResellerCreditPlanDef {
  const normalized = (value || '').trim().toLowerCase();
  if (normalized === 'completo' || normalized === 'enterprise' || normalized === 'plan_enterprise') {
    return RESELLER_CREDIT_PLAN_MAP.completo;
  }
  if (normalized === 'pro' || normalized === 'profissional' || normalized === 'plan_profissional') {
    return RESELLER_CREDIT_PLAN_MAP.pro;
  }
  return RESELLER_CREDIT_PLAN_MAP.essencial;
}

export interface ResellerCreditPackage {
  id: string;
  name: string;
  credits: number;
  price_brl: number;
  active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface ResellerCreditTransaction {
  id: string;
  reseller_id: string;
  reseller_name?: string;
  company_id: string | null;
  company_name?: string | null;
  package_id: string | null;
  package_name?: string | null;
  type: ResellerCreditTxType;
  amount: number;
  amount_paid: number | null;
  description: string;
  created_at: string;
}

export type ResellerCreditOrderStatus = 'pending' | 'approved' | 'rejected' | 'cancelled' | 'expired';

export interface ResellerCreditOrder {
  id: string;
  reseller_id: string;
  package_id: string;
  package_name?: string | null;
  credits_amount: number;
  amount_brl: number;
  mp_payment_id: string | null;
  status: ResellerCreditOrderStatus;
  qr_code: string;
  qr_code_base64: string;
  created_at: string;
  approved_at: string | null;
}

export const RESELLER_CREDIT_ORDER_STATUS_LABELS: Record<ResellerCreditOrderStatus, string> = {
  pending: 'Aguardando pagamento',
  approved: 'Aprovado',
  rejected: 'Recusado',
  cancelled: 'Cancelado',
  expired: 'Expirado',
};

export type CompanyPlanOrderStatus = 'pending' | 'approved' | 'rejected' | 'cancelled' | 'expired';
export type CompanyPlanOrderAction = 'subscribe' | 'renew';

export interface CompanyPlanOrder {
  id: string;
  company_id: string;
  plan_id: string;
  plan_name?: string | null;
  action: CompanyPlanOrderAction;
  amount_brl: number;
  mp_payment_id: string | null;
  status: CompanyPlanOrderStatus;
  qr_code: string;
  qr_code_base64: string;
  expires_at: string | null;
  created_at: string;
  approved_at: string | null;
}

export const COMPANY_PLAN_ORDER_STATUS_LABELS: Record<CompanyPlanOrderStatus, string> = {
  pending: 'Aguardando pagamento',
  approved: 'Aprovado',
  rejected: 'Recusado',
  cancelled: 'Cancelado',
  expired: 'Expirado',
};

export interface Reseller {
  id: string;
  name: string;
  email: string;
  phone: string;
  codigo_indicacao: string;
  percentual_comissao: number;
  billing_mode: ResellerBillingMode;
  credit_balance: number;
  status: ResellerStatus;
  pix_key: string;
  pix_holder_name: string;
  notes: string;
  created_at: string;
  updated_at: string;
  companies_count?: number;
  active_companies_count?: number;
  pending_commission_total?: number;
  paid_commission_total?: number;
}

export interface ResellerCommission {
  id: string;
  reseller_id: string;
  reseller_name?: string;
  company_id: string;
  company_name?: string;
  competencia: string;
  valor_base: number;
  percentual: number;
  valor_comissao: number;
  status: ResellerCommissionStatus;
  paid_at: string | null;
  obs: string;
  created_at: string;
  updated_at: string;
}

export const RESELLER_STATUS_LABELS: Record<ResellerStatus, string> = {
  ativo: 'Ativo',
  pendente: 'Pendente',
  bloqueado: 'Bloqueado',
};

export const RESELLER_BILLING_MODE_LABELS: Record<ResellerBillingMode, string> = {
  commission: 'Comissão',
  credits: 'Créditos Pré-pagos',
};

export const RESELLER_CREDIT_TX_TYPE_LABELS: Record<ResellerCreditTxType, string> = {
  recarga: 'Recarga',
  consumo: 'Consumo',
  ajuste: 'Ajuste',
};

export const RESELLER_COMMISSION_STATUS_LABELS: Record<ResellerCommissionStatus, string> = {
  pendente: 'Pendente',
  pago: 'Pago',
};

export interface AuthSession {
  mode: 'master' | 'company' | 'reseller';
  token: string;
  impersonating?: boolean;
  impersonatedBy?: string;
  impersonationReason?: string;
  masterTokenBackup?: string;
  masterEmail?: string;
  isRootMaster?: boolean;
  teamMember?: PlatformTeamMember | null;
  masterPermissions?: PlatformTeamPermissions;
  user?: CompanyUser;
  company?: Company;
  reseller?: Reseller;
}

export interface MpReturnContext {
  tab?: string;
  statusHint?: 'success' | 'pending' | 'failure' | 'recurring';
  invoiceId?: string;
  paymentId?: string;
}

export const SEGMENT_LABELS: Record<BusinessSegment, string> = {
  supermercado: 'Supermercado',
  mercadinho: 'Mercadinho',
  hortifruti: 'Hortifruti',
  acougue: 'Açougue',
  casa_de_carnes: 'Casa de Carnes',
  peixaria: 'Peixaria',
  padaria: 'Padaria',
  confeitaria: 'Confeitaria',
  doceria: 'Doceria',
  cafeteria: 'Cafeteria',
  acaiteria: 'Açaiteria',
  sorveteria: 'Sorveteria',
  restaurante: 'Restaurante',
  lanchonete: 'Lanchonete',
  hamburgueria: 'Hamburgueria',
  pizzaria: 'Pizzaria',
  marmitaria: 'Marmitaria',
  bar: 'Bar',
  adega: 'Adega',
  distribuidora_bebidas: 'Distribuidora de Bebidas',
  farmacia: 'Farmácia',
  drogaria: 'Drogaria',
  otica: 'Ótica',
  suplementos: 'Loja de Suplementos',
  barbearia: 'Barbearia',
  salao_beleza: 'Salão de Beleza',
  cosmeticos: 'Loja de Cosméticos',
  perfumaria: 'Perfumaria',
  vestuario: 'Loja de Roupas',
  calcados: 'Loja de Calçados',
  bijuterias: 'Loja de Bijuterias',
  lava_jato: 'Lava Jato',
  oficina_mecanica: 'Oficina Mecânica',
  autopecas: 'Loja de Autopeças',
  borracharia: 'Borracharia',
  estetica_automotiva: 'Estética Automotiva',
  eletronicos: 'Eletrônicos',
  loja_celulares: 'Loja de Celulares',
  informatica: 'Loja de Informática',
  assistencia_tecnica: 'Assistência Técnica',
  pet_shop: 'Pet Shop',
  agropecuaria: 'Agropecuária',
  material_construcao: 'Material de Construção',
  ferragens: 'Loja de Ferragens',
  floricultura: 'Floricultura',
  variedades: 'Loja de Variedades',
  papelaria: 'Papelaria',
  grafica: 'Gráfica',
  tabacaria: 'Tabacaria',
  lavanderia: 'Lavanderia',
  servicos: 'Prestação de Serviços',
};

export const SEGMENT_GROUPS: ReadonlyArray<{
  label: string;
  segments: ReadonlyArray<BusinessSegment>;
}> = [
  {
    label: 'Mercado e Açougue',
    segments: ['supermercado', 'mercadinho', 'hortifruti', 'acougue', 'casa_de_carnes', 'peixaria'],
  },
  {
    label: 'Padaria e Alimentação',
    segments: [
      'padaria',
      'confeitaria',
      'doceria',
      'cafeteria',
      'acaiteria',
      'sorveteria',
      'restaurante',
      'lanchonete',
      'hamburgueria',
      'pizzaria',
      'marmitaria',
      'bar',
      'adega',
      'distribuidora_bebidas',
    ],
  },
  {
    label: 'Saúde',
    segments: ['farmacia', 'drogaria', 'otica', 'suplementos'],
  },
  {
    label: 'Beleza',
    segments: ['barbearia', 'salao_beleza', 'cosmeticos', 'perfumaria'],
  },
  {
    label: 'Moda e Calçados',
    segments: ['vestuario', 'calcados', 'bijuterias'],
  },
  {
    label: 'Automotivo',
    segments: ['lava_jato', 'oficina_mecanica', 'autopecas', 'borracharia', 'estetica_automotiva'],
  },
  {
    label: 'Tecnologia',
    segments: ['eletronicos', 'loja_celulares', 'informatica', 'assistencia_tecnica'],
  },
  {
    label: 'Pet e Agro',
    segments: ['pet_shop', 'agropecuaria'],
  },
  {
    label: 'Casa e Construção',
    segments: ['material_construcao', 'ferragens', 'floricultura'],
  },
  {
    label: 'Variedades e Serviços',
    segments: ['variedades', 'papelaria', 'grafica', 'tabacaria', 'lavanderia', 'servicos'],
  },
];

export const CLASSIC_POS_SEGMENTS: readonly BusinessSegment[] = [
  'supermercado',
  'mercadinho',
  'hortifruti',
  'peixaria',
  'farmacia',
  'drogaria',
  'suplementos',
  'acougue',
  'casa_de_carnes',
  'variedades',
  'papelaria',
  'tabacaria',
  'pet_shop',
  'restaurante',
  'lanchonete',
  'hamburgueria',
  'pizzaria',
  'marmitaria',
  'bar',
  'adega',
  'distribuidora_bebidas',
  'padaria',
  'confeitaria',
  'doceria',
  'cafeteria',
  'acaiteria',
  'sorveteria',
];

export const DEFAULT_CATEGORIES_BY_SEGMENT: Partial<Record<BusinessSegment, readonly string[]>> = {
  supermercado: ['Bebidas', 'Hortifruti', 'Mercearia', 'Limpeza', 'Higiene', 'Diversos'],
  mercadinho: ['Bebidas', 'Hortifruti', 'Mercearia', 'Limpeza', 'Higiene', 'Diversos'],
  hortifruti: ['Frutas', 'Verduras', 'Legumes', 'Temperos', 'Orgânicos', 'Diversos'],
  peixaria: ['Peixes', 'Frutos do Mar', 'Congelados', 'Temperos', 'Acompanhamentos', 'Diversos'],
  farmacia: ['Medicamentos', 'Genéricos', 'Higiene', 'Perfumaria', 'Vitaminas', 'Diversos'],
  drogaria: ['Medicamentos', 'Genéricos', 'Higiene', 'Perfumaria', 'Vitaminas', 'Diversos'],
  suplementos: ['Proteínas', 'Creatina', 'Pré-treino', 'Vitaminas', 'Acessórios', 'Diversos'],
  acougue: ['Bovinos', 'Suínos', 'Aves', 'Embutidos', 'Churrasco', 'Temperos'],
  casa_de_carnes: ['Bovinos', 'Suínos', 'Aves', 'Embutidos', 'Churrasco', 'Temperos'],
  variedades: ['Utilidades', 'Papelaria', 'Brinquedos', 'Acessórios', 'Presentes', 'Diversos'],
  papelaria: ['Escolar', 'Escritório', 'Cadernos', 'Artes', 'Presentes', 'Diversos'],
  tabacaria: ['Cigarros', 'Essências', 'Acessórios', 'Bebidas', 'Isqueiros', 'Diversos'],
  pet_shop: ['Rações', 'Petiscos', 'Higiene', 'Brinquedos', 'Medicamentos', 'Serviços'],
  restaurante: ['Lanches', 'Pratos', 'Bebidas', 'Sobremesas', 'Combos', 'Diversos'],
  lanchonete: ['Lanches', 'Pratos', 'Bebidas', 'Sobremesas', 'Combos', 'Diversos'],
  hamburgueria: ['Hambúrgueres', 'Combos', 'Porções', 'Bebidas', 'Sobremesas', 'Adicionais'],
  pizzaria: ['Pizzas', 'Bordas', 'Esfihas', 'Bebidas', 'Sobremesas', 'Combos'],
  marmitaria: ['Marmitas', 'Executivos', 'Bebidas', 'Sobremesas', 'Adicionais', 'Diversos'],
  bar: ['Cervejas', 'Drinks', 'Destilados', 'Porções', 'Refrigerantes', 'Diversos'],
  adega: ['Cervejas', 'Vinhos', 'Destilados', 'Refrigerantes', 'Gelo', 'Conveniência'],
  distribuidora_bebidas: ['Cervejas', 'Refrigerantes', 'Águas', 'Energéticos', 'Destilados', 'Gelo'],
  padaria: ['Pães', 'Bolos', 'Salgados', 'Confeitaria', 'Bebidas', 'Diversos'],
  confeitaria: ['Bolos', 'Doces', 'Tortas', 'Salgados', 'Bebidas', 'Diversos'],
  doceria: ['Doces', 'Bolos', 'Sobremesas', 'Salgados', 'Bebidas', 'Presentes'],
  cafeteria: ['Cafés', 'Bebidas Geladas', 'Salgados', 'Doces', 'Bolos', 'Combos'],
  acaiteria: ['Açaí', 'Copos', 'Barcas', 'Adicionais', 'Sorvetes', 'Bebidas'],
  sorveteria: ['Sorvetes', 'Picolés', 'Açaí', 'Milk-shakes', 'Coberturas', 'Bebidas'],
};

export const DEFAULT_SIDEBAR_ORDER: SidebarConfigItem[] = [
  { id: 'dashboard', label: 'Visão Geral', visible: true },
  { id: 'pos', label: 'Frente de Caixa (PDV)', visible: true },
  { id: 'products', label: 'Produtos e Serviços', visible: true },
  { id: 'inventory', label: 'Estoque', visible: true },
  { id: 'cash_register', label: 'Caixa Financeiro', visible: true },
  { id: 'customers', label: 'Clientes', visible: true },
  { id: 'suppliers', label: 'Fornecedores', visible: true },
  { id: 'reports', label: 'Relatórios e Vendas', visible: true },
  { id: 'employees', label: 'Funcionários', visible: true },
  { id: 'subscription', label: 'Assinatura e Planos', visible: true },
  { id: 'settings', label: 'Personalização', visible: true },
];
