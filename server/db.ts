import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  BusinessSegment,
  Company,
  CompanyUser,
  FeatureFlags,
  NicheSettings,
  Plan,
  SidebarConfigItem,
  UserPermissions,
} from '../src/types/pos';
import { DEFAULT_SIDEBAR_ORDER } from '../src/types/pos';
import { hashPassword } from './auth';

const DATA_DIR = path.resolve(process.cwd(), 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'orbe_pdv.db');
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export const DEFAULT_FEATURES: FeatureFlags = {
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
};

export const FULL_PERMISSIONS: UserPermissions = {
  pos: true,
  products: true,
  inventory: true,
  customers: true,
  suppliers: true,
  employees: true,
  cash_register: true,
  reports: true,
  settings: true,
};

export function defaultNicheForSegment(segment: BusinessSegment): NicheSettings {
  return {
    allow_decimal_qty: segment === 'acougue' || segment === 'supermercado',
    require_open_register: true,
    track_expiry_batch: segment === 'farmacia' || segment === 'supermercado',
    track_size_color: segment === 'vestuario',
    track_warranty_serial: segment === 'eletronicos',
    enable_table_reference: segment === 'restaurante',
    default_tax_note: 'Documento sem valor fiscal · Controle interno PDV',
  };
}

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS platform_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      master_email TEXT NOT NULL DEFAULT '',
      master_password_hash TEXT NOT NULL DEFAULT '',
      master_salt TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS plans (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      price_monthly REAL NOT NULL DEFAULT 0,
      max_users INTEGER NOT NULL DEFAULT 5,
      max_products INTEGER NOT NULL DEFAULT 500,
      max_monthly_sales INTEGER NOT NULL DEFAULT 2000,
      default_features_json TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS companies (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      trade_name TEXT NOT NULL,
      document TEXT NOT NULL DEFAULT '',
      segment TEXT NOT NULL DEFAULT 'variedades',
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      plan_id TEXT NOT NULL,
      max_users INTEGER NOT NULL DEFAULT 5,
      max_products INTEGER NOT NULL DEFAULT 500,
      features_json TEXT NOT NULL,
      theme_color TEXT NOT NULL DEFAULT '#0f766e',
      logo_initials TEXT NOT NULL DEFAULT 'PD',
      payment_methods_json TEXT NOT NULL,
      receipt_footer TEXT NOT NULL DEFAULT 'Obrigado pela preferência!',
      sidebar_order_json TEXT NOT NULL,
      niche_settings_json TEXT NOT NULL,
      last_access_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (plan_id) REFERENCES plans(id)
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'cashier',
      permissions_json TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      last_login_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'product',
      color TEXT NOT NULL DEFAULT '#475569',
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      category_id TEXT,
      sku TEXT NOT NULL DEFAULT '',
      barcode TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      item_type TEXT NOT NULL DEFAULT 'product',
      unit TEXT NOT NULL DEFAULT 'UN',
      cost_price REAL NOT NULL DEFAULT 0,
      sale_price REAL NOT NULL DEFAULT 0,
      stock_qty REAL NOT NULL DEFAULT 0,
      min_stock REAL NOT NULL DEFAULT 5,
      attributes_json TEXT NOT NULL DEFAULT '{}',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      type TEXT NOT NULL,
      quantity REAL NOT NULL,
      previous_qty REAL NOT NULL,
      new_qty REAL NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      name TEXT NOT NULL,
      document TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      total_spent REAL NOT NULL DEFAULT 0,
      visits_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      name TEXT NOT NULL,
      document TEXT NOT NULL DEFAULT '',
      contact_name TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cash_registers (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      opening_amount REAL NOT NULL DEFAULT 0,
      closing_amount REAL,
      expected_amount REAL NOT NULL DEFAULT 0,
      total_sales_cash REAL NOT NULL DEFAULT 0,
      total_sales_card REAL NOT NULL DEFAULT 0,
      total_sales_pix REAL NOT NULL DEFAULT 0,
      total_bleeds REAL NOT NULL DEFAULT 0,
      total_supplies REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      opened_at TEXT NOT NULL,
      closed_at TEXT,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cash_movements (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      register_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      type TEXT NOT NULL,
      amount REAL NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
      FOREIGN KEY (register_id) REFERENCES cash_registers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sales (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      register_id TEXT,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      customer_id TEXT,
      customer_name TEXT,
      sale_number INTEGER NOT NULL,
      subtotal REAL NOT NULL,
      discount REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL,
      payment_method TEXT NOT NULL,
      payment_details_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'completed',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sale_items (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      sale_id TEXT NOT NULL,
      product_id TEXT,
      product_name TEXT NOT NULL,
      unit TEXT NOT NULL DEFAULT 'UN',
      quantity REAL NOT NULL,
      unit_price REAL NOT NULL,
      total_price REAL NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
      FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      company_id TEXT,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscription_invoices (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      plan_id TEXT NOT NULL,
      plan_name TEXT NOT NULL,
      amount REAL NOT NULL,
      billing_type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      mp_payment_id TEXT NOT NULL DEFAULT '',
      mp_preference_id TEXT NOT NULL DEFAULT '',
      mp_preapproval_id TEXT NOT NULL DEFAULT '',
      external_reference TEXT NOT NULL,
      checkout_url TEXT NOT NULL DEFAULT '',
      pix_qr_code TEXT NOT NULL DEFAULT '',
      pix_qr_code_base64 TEXT NOT NULL DEFAULT '',
      pix_expiration TEXT,
      period_start TEXT,
      period_end TEXT,
      firestore_synced INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS mp_webhook_events (
      event_key TEXT PRIMARY KEY,
      topic TEXT NOT NULL,
      resource_id TEXT NOT NULL,
      action TEXT NOT NULL DEFAULT '',
      status_applied TEXT NOT NULL DEFAULT '',
      company_id TEXT,
      invoice_id TEXT,
      processed_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_users_company ON users(company_id);
    CREATE INDEX IF NOT EXISTS idx_categories_company ON categories(company_id);
    CREATE INDEX IF NOT EXISTS idx_products_company ON products(company_id);
    CREATE INDEX IF NOT EXISTS idx_stock_company ON stock_movements(company_id);
    CREATE INDEX IF NOT EXISTS idx_customers_company ON customers(company_id);
    CREATE INDEX IF NOT EXISTS idx_suppliers_company ON suppliers(company_id);
    CREATE INDEX IF NOT EXISTS idx_registers_company ON cash_registers(company_id);
    CREATE INDEX IF NOT EXISTS idx_sales_company ON sales(company_id);
    CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);
    CREATE INDEX IF NOT EXISTS idx_sub_invoices_company ON subscription_invoices(company_id);
    CREATE INDEX IF NOT EXISTS idx_sub_invoices_extref ON subscription_invoices(external_reference);
  `);

  ensureSubscriptionColumns();
  seedInitialData();
}

function ensureSubscriptionColumns(): void {
  const cols = db.prepare("PRAGMA table_info('companies')").all() as Array<{ name: string }>;
  const existing = new Set(cols.map((c) => c.name));
  const defaultExpiry = new Date(Date.now() + 30 * 86400_000).toISOString();

  if (!existing.has('subscription_status')) {
    db.exec("ALTER TABLE companies ADD COLUMN subscription_status TEXT NOT NULL DEFAULT 'active'");
  }
  if (!existing.has('subscription_expires_at')) {
    db.exec('ALTER TABLE companies ADD COLUMN subscription_expires_at TEXT');
    db.prepare('UPDATE companies SET subscription_expires_at = ? WHERE subscription_expires_at IS NULL').run(
      defaultExpiry
    );
  }
  if (!existing.has('mp_preapproval_id')) {
    db.exec("ALTER TABLE companies ADD COLUMN mp_preapproval_id TEXT NOT NULL DEFAULT ''");
  }
  if (!existing.has('mp_last_payment_id')) {
    db.exec("ALTER TABLE companies ADD COLUMN mp_last_payment_id TEXT NOT NULL DEFAULT ''");
  }
  if (!existing.has('subscription_synced_at')) {
    db.exec('ALTER TABLE companies ADD COLUMN subscription_synced_at TEXT');
  }

  const invCols = db.prepare("PRAGMA table_info('subscription_invoices')").all() as Array<{ name: string }>;
  const existingInv = new Set(invCols.map((c) => c.name));
  if (!existingInv.has('pix_qr_code_base64')) {
    db.exec("ALTER TABLE subscription_invoices ADD COLUMN pix_qr_code_base64 TEXT NOT NULL DEFAULT ''");
  }
}

function daysAgoIso(days: number, hourOffset = 10): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hourOffset, 15, 0, 0);
  return d.toISOString();
}

function seedInitialData(): void {
  const now = new Date().toISOString();

  // Ensure singleton platform_config row exists
  const cfg = db.prepare('SELECT id FROM platform_config WHERE id = 1').get();
  if (!cfg) {
    db.prepare(
      `INSERT INTO platform_config (id, master_email, master_password_hash, master_salt, updated_at)
       VALUES (1, '', '', '', ?)`
    ).run(now);
  }

  const planCount = (db.prepare('SELECT COUNT(*) as c FROM plans').get() as { c: number }).c;
  if (planCount === 0) {
    const plansData = [
      {
        id: 'plan_essencial',
        name: 'Essencial',
        slug: 'essencial',
        price_monthly: 99.9,
        max_users: 3,
        max_products: 300,
        max_monthly_sales: 1500,
        default_features: { ...DEFAULT_FEATURES, suppliers: false, custom_branding: false, services: false },
        description: 'Ideal para pequenos comércios, bancas e mercadinhos em início de operação.',
      },
      {
        id: 'plan_profissional',
        name: 'Profissional',
        slug: 'profissional',
        price_monthly: 199.9,
        max_users: 12,
        max_products: 3000,
        max_monthly_sales: 10000,
        default_features: { ...DEFAULT_FEATURES },
        description: 'Operação completa com múltiplos caixas, serviços, relatórios e identidade própria.',
      },
      {
        id: 'plan_enterprise',
        name: 'Enterprise',
        slug: 'enterprise',
        price_monthly: 399.9,
        max_users: 50,
        max_products: 25000,
        max_monthly_sales: 100000,
        default_features: { ...DEFAULT_FEATURES },
        description: 'Escala ilimitada para redes, supermercados, farmácias e operações multi-turnos.',
      },
    ];

    const insertPlan = db.prepare(`
      INSERT INTO plans (id, name, slug, price_monthly, max_users, max_products, max_monthly_sales, default_features_json, description)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const p of plansData) {
      insertPlan.run(
        p.id,
        p.name,
        p.slug,
        p.price_monthly,
        p.max_users,
        p.max_products,
        p.max_monthly_sales,
        JSON.stringify(p.default_features),
        p.description
      );
    }
  }

  const compCount = (db.prepare('SELECT COUNT(*) as c FROM companies').get() as { c: number }).c;
  if (compCount === 0) {
    seedSampleCompanies();
  }
}

function seedSampleCompanies(): void {
  const companiesSeed: Array<{
    id: string;
    name: string;
    trade_name: string;
    document: string;
    segment: BusinessSegment;
    email: string;
    phone: string;
    address: string;
    plan_id: string;
    max_users: number;
    max_products: number;
    theme_color: string;
    logo_initials: string;
    ownerName: string;
    ownerUsername: string;
    categories: Array<{ id: string; name: string; type: 'product' | 'service'; color: string }>;
    products: Array<{
      sku: string;
      barcode: string;
      name: string;
      catIdx: number;
      item_type: 'product' | 'service';
      unit: string;
      cost: number;
      sale: number;
      stock: number;
      min: number;
    }>;
    customers: Array<{ name: string; doc: string; phone: string; email: string }>;
    suppliers: Array<{ name: string; doc: string; contact: string; phone: string; category: string }>;
  }> = [
    {
      id: 'comp_bompreco',
      name: 'Mercado Bom Preço Ltda',
      trade_name: 'Mercado Bom Preço',
      document: '12.345.678/0001-90',
      segment: 'supermercado',
      email: 'contato@mercadobompreco.com.br',
      phone: '(11) 3456-7890',
      address: 'Av. Brasil, 1240 - Centro',
      plan_id: 'plan_profissional',
      max_users: 12,
      max_products: 3000,
      theme_color: '#0f766e',
      logo_initials: 'BP',
      ownerName: 'Carlos Eduardo',
      ownerUsername: 'bompreco.admin',
      categories: [
        { id: 'cat_bp_1', name: 'Mercearia', type: 'product', color: '#0f766e' },
        { id: 'cat_bp_2', name: 'Bebidas', type: 'product', color: '#0284c7' },
        { id: 'cat_bp_3', name: 'Hortifruti', type: 'product', color: '#16a34a' },
        { id: 'cat_bp_4', name: 'Limpeza', type: 'product', color: '#7c3aed' },
      ],
      products: [
        { sku: 'MER-001', barcode: '7891000100011', name: 'Arroz Branco Tipo 1 (5kg)', catIdx: 0, item_type: 'product', unit: 'UN', cost: 21.5, sale: 28.9, stock: 48, min: 15 },
        { sku: 'MER-002', barcode: '7891000100028', name: 'Feijão Carioca Selecionado (1kg)', catIdx: 0, item_type: 'product', unit: 'UN', cost: 5.9, sale: 8.5, stock: 62, min: 20 },
        { sku: 'MER-003', barcode: '7891000100035', name: 'Café Torrado e Moído (500g)', catIdx: 0, item_type: 'product', unit: 'UN', cost: 13.2, sale: 18.9, stock: 8, min: 12 },
        { sku: 'BEB-001', barcode: '7894900011517', name: 'Refrigerante Cola 2L', catIdx: 1, item_type: 'product', unit: 'UN', cost: 6.4, sale: 9.9, stock: 74, min: 24 },
        { sku: 'BEB-002', barcode: '7891991010856', name: 'Água Mineral Sem Gás 500ml', catIdx: 1, item_type: 'product', unit: 'UN', cost: 1.1, sale: 2.5, stock: 120, min: 30 },
        { sku: 'HOR-001', barcode: '2000000000101', name: 'Tomate Italiano Selecionado', catIdx: 2, item_type: 'product', unit: 'KG', cost: 4.8, sale: 8.9, stock: 32.5, min: 10 },
        { sku: 'LIM-001', barcode: '7891150036888', name: 'Detergente Líquido Neutro 500ml', catIdx: 3, item_type: 'product', unit: 'UN', cost: 1.85, sale: 3.29, stock: 55, min: 15 },
      ],
      customers: [
        { name: 'Ana Paula Ferreira', doc: '321.654.987-00', phone: '(11) 99123-4567', email: 'ana.ferreira@email.com' },
        { name: 'Roberto Almeida', doc: '456.789.123-11', phone: '(11) 98234-5678', email: 'roberto@email.com' },
      ],
      suppliers: [
        { name: 'Distribuidora Paulista Alimentos', doc: '23.456.789/0001-12', contact: 'Marcos Silva', phone: '(11) 3222-1100', category: 'Mercearia e Bebidas' },
      ],
    },
    {
      id: 'comp_villanova',
      name: 'Bistrô Villa Nova Gastronomia ME',
      trade_name: 'Bistrô Villa Nova',
      document: '34.567.890/0001-44',
      segment: 'restaurante',
      email: 'gerencia@bistrovillanova.com.br',
      phone: '(21) 2541-9900',
      address: 'Rua das Palmeiras, 88 - Jardim',
      plan_id: 'plan_profissional',
      max_users: 12,
      max_products: 3000,
      theme_color: '#d97706',
      logo_initials: 'VN',
      ownerName: 'Juliana Costa',
      ownerUsername: 'villanova.admin',
      categories: [
        { id: 'cat_vn_1', name: 'Pratos Principais', type: 'product', color: '#d97706' },
        { id: 'cat_vn_2', name: 'Bebidas e Drinks', type: 'product', color: '#0284c7' },
        { id: 'cat_vn_3', name: 'Sobremesas', type: 'product', color: '#db2777' },
        { id: 'cat_vn_4', name: 'Taxas e Serviços', type: 'service', color: '#475569' },
      ],
      products: [
        { sku: 'PRT-001', barcode: '1001', name: 'Filé Mignon ao Molho Madeira', catIdx: 0, item_type: 'product', unit: 'UN', cost: 28.0, sale: 68.0, stock: 35, min: 10 },
        { sku: 'PRT-002', barcode: '1002', name: 'Risoto de Cogumelos Frescos', catIdx: 0, item_type: 'product', unit: 'UN', cost: 19.5, sale: 54.0, stock: 28, min: 8 },
        { sku: 'PRT-003', barcode: '1003', name: 'Hambúrguer Artesanal da Casa', catIdx: 0, item_type: 'product', unit: 'UN', cost: 14.0, sale: 38.9, stock: 45, min: 12 },
        { sku: 'BEB-101', barcode: '2001', name: 'Suco Natural de Laranja 400ml', catIdx: 1, item_type: 'product', unit: 'UN', cost: 3.5, sale: 12.0, stock: 60, min: 15 },
        { sku: 'SOB-001', barcode: '3001', name: 'Petit Gâteau com Sorvete', catIdx: 2, item_type: 'product', unit: 'UN', cost: 7.5, sale: 26.0, stock: 22, min: 6 },
        { sku: 'SRV-001', barcode: '9001', name: 'Taxa de Entrega Local', catIdx: 3, item_type: 'service', unit: 'SRV', cost: 0, sale: 10.0, stock: 0, min: 0 },
      ],
      customers: [
        { name: 'Lucas Mendes', doc: '112.233.445-55', phone: '(21) 99876-5432', email: 'lucas.mendes@email.com' },
      ],
      suppliers: [
        { name: 'Frigorífico Serra Noble', doc: '45.678.901/0001-33', contact: 'Fernanda Lima', phone: '(21) 3399-4400', category: 'Carnes e Frios' },
      ],
    },
    {
      id: 'comp_vidaplena',
      name: 'Farmácia Vida Plena Ltda',
      trade_name: 'Farmácia Vida Plena',
      document: '56.789.012/0001-77',
      segment: 'farmacia',
      email: 'atendimento@vidaplena.far.br',
      phone: '(31) 3291-8800',
      address: 'Av. Afonso Pena, 910 - Loja 2',
      plan_id: 'plan_enterprise',
      max_users: 50,
      max_products: 25000,
      theme_color: '#2563eb',
      logo_initials: 'VP',
      ownerName: 'Dra. Beatriz Santos',
      ownerUsername: 'vidaplena.admin',
      categories: [
        { id: 'cat_vp_1', name: 'Medicamentos', type: 'product', color: '#2563eb' },
        { id: 'cat_vp_2', name: 'Higiene e Beleza', type: 'product', color: '#0d9488' },
        { id: 'cat_vp_3', name: 'Serviços Farmacêuticos', type: 'service', color: '#7c3aed' },
      ],
      products: [
        { sku: 'MED-001', barcode: '7896004700014', name: 'Dipirona Sódica 500mg (10 comp)', catIdx: 0, item_type: 'product', unit: 'CX', cost: 3.2, sale: 8.9, stock: 95, min: 20 },
        { sku: 'MED-002', barcode: '7896181900123', name: 'Vitamina C Efervescente 1g', catIdx: 0, item_type: 'product', unit: 'CX', cost: 11.0, sale: 24.9, stock: 34, min: 10 },
        { sku: 'HIG-001', barcode: '7891150056789', name: 'Protetor Solar FPS 50 (120ml)', catIdx: 1, item_type: 'product', unit: 'UN', cost: 28.5, sale: 59.9, stock: 7, min: 10 },
        { sku: 'SRV-101', barcode: '9101', name: 'Aferição de Pressão Arterial', catIdx: 2, item_type: 'service', unit: 'SRV', cost: 0, sale: 15.0, stock: 0, min: 0 },
        { sku: 'SRV-102', barcode: '9102', name: 'Aplicação de Injetáveis', catIdx: 2, item_type: 'service', unit: 'SRV', cost: 2.0, sale: 20.0, stock: 0, min: 0 },
      ],
      customers: [
        { name: 'Mariana Oliveira', doc: '778.899.001-22', phone: '(31) 99111-2233', email: 'mariana@email.com' },
      ],
      suppliers: [
        { name: 'MedDistribuidora Nacional', doc: '67.890.123/0001-55', contact: 'Ricardo Nunes', phone: '(31) 3000-2200', category: 'Medicamentos' },
      ],
    },
  ];

  const insertCompany = db.prepare(`
    INSERT INTO companies (
      id, name, trade_name, document, segment, email, phone, address, status, plan_id,
      max_users, max_products, features_json, theme_color, logo_initials,
      payment_methods_json, receipt_footer, sidebar_order_json, niche_settings_json, last_access_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertUser = db.prepare(`
    INSERT INTO users (id, company_id, name, username, password_hash, password_salt, role, permissions_json, active, last_login_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `);

  const insertCat = db.prepare(`INSERT INTO categories (id, company_id, name, type, color) VALUES (?, ?, ?, ?, ?)`);
  const insertProd = db.prepare(`
    INSERT INTO products (id, company_id, category_id, sku, barcode, name, item_type, unit, cost_price, sale_price, stock_qty, min_stock, attributes_json, active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', 1, ?)
  `);
  const insertCust = db.prepare(`
    INSERT INTO customers (id, company_id, name, document, phone, email, address, notes, total_spent, visits_count, created_at)
    VALUES (?, ?, ?, ?, ?, ?, '', '', ?, ?, ?)
  `);
  const insertSupp = db.prepare(`
    INSERT INTO suppliers (id, company_id, name, document, contact_name, phone, email, category, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, '', ?, '', ?)
  `);
  const insertReg = db.prepare(`
    INSERT INTO cash_registers (id, company_id, user_id, user_name, status, opening_amount, closing_amount, expected_amount, total_sales_cash, total_sales_card, total_sales_pix, total_bleeds, total_supplies, notes, opened_at, closed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?)
  `);
  const insertSale = db.prepare(`
    INSERT INTO sales (id, company_id, register_id, user_id, user_name, customer_id, customer_name, sale_number, subtotal, discount, total, payment_method, payment_details_json, status, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, '{}', 'completed', '', ?)
  `);
  const insertSaleItem = db.prepare(`
    INSERT INTO sale_items (id, company_id, sale_id, product_id, product_name, unit, quantity, unit_price, total_price)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const c of companiesSeed) {
    const createdAt = daysAgoIso(18, 9);
    const lastAccess = daysAgoIso(0, 14);

    insertCompany.run(
      c.id,
      c.name,
      c.trade_name,
      c.document,
      c.segment,
      c.email,
      c.phone,
      c.address,
      c.plan_id,
      c.max_users,
      c.max_products,
      JSON.stringify(DEFAULT_FEATURES),
      c.theme_color,
      c.logo_initials,
      JSON.stringify(['Dinheiro', 'PIX', 'Cartão de Crédito', 'Cartão de Débito']),
      `${c.trade_name} · Obrigado pela preferência!`,
      JSON.stringify(DEFAULT_SIDEBAR_ORDER),
      JSON.stringify(defaultNicheForSegment(c.segment)),
      lastAccess,
      createdAt
    );

    // Seed company owner with unguessable initial secret; Super Admin can impersonate or generate/reset credentials at any time
    const ownerPass = hashPassword(crypto.randomBytes(24).toString('hex'));
    const ownerId = `usr_${c.id}_owner`;
    insertUser.run(
      ownerId,
      c.id,
      c.ownerName,
      c.ownerUsername,
      ownerPass.hash,
      ownerPass.salt,
      'owner',
      JSON.stringify(FULL_PERMISSIONS),
      lastAccess,
      createdAt
    );

    for (const cat of c.categories) {
      insertCat.run(cat.id, c.id, cat.name, cat.type, cat.color);
    }

    const prodIds: string[] = [];
    c.products.forEach((p, idx) => {
      const pid = `prd_${c.id}_${idx + 1}`;
      prodIds.push(pid);
      insertProd.run(
        pid,
        c.id,
        c.categories[p.catIdx]?.id || null,
        p.sku,
        p.barcode,
        p.name,
        p.item_type,
        p.unit,
        p.cost,
        p.sale,
        p.stock,
        p.min,
        createdAt
      );
    });

    const custIds: string[] = [];
    c.customers.forEach((cu, idx) => {
      const cid = `cst_${c.id}_${idx + 1}`;
      custIds.push(cid);
      insertCust.run(cid, c.id, cu.name, cu.doc, cu.phone, cu.email, 185.4, 3, createdAt);
    });

    c.suppliers.forEach((su, idx) => {
      insertSupp.run(`sup_${c.id}_${idx + 1}`, c.id, su.name, su.doc, su.contact, su.phone, su.category, createdAt);
    });

    // Open cash register for today
    const regId = `reg_${c.id}_1`;
    insertReg.run(
      regId,
      c.id,
      ownerId,
      c.ownerName,
      'open',
      250.0,
      null,
      412.5,
      162.5,
      248.0,
      194.2,
      'Turno Manhã / Tarde',
      daysAgoIso(0, 8),
      null
    );

    // Seed 6 realistic sales over the past 6 days
    const paymentMethods = ['PIX', 'Cartão de Crédito', 'Dinheiro', 'Cartão de Débito', 'PIX', 'Cartão de Crédito'];
    for (let sIdx = 0; sIdx < 6; sIdx++) {
      const saleId = `sal_${c.id}_${sIdx + 1}`;
      const p1 = c.products[sIdx % c.products.length];
      const p2 = c.products[(sIdx + 1) % c.products.length];
      const q1 = sIdx % 2 === 0 ? 2 : 1;
      const q2 = 1;
      const t1 = Number((p1.sale * q1).toFixed(2));
      const t2 = Number((p2.sale * q2).toFixed(2));
      const total = Number((t1 + t2).toFixed(2));
      const saleDate = daysAgoIso(5 - sIdx, 10 + sIdx);

      insertSale.run(
        saleId,
        c.id,
        sIdx === 5 ? regId : null,
        ownerId,
        c.ownerName,
        custIds[0] || null,
        c.customers[0]?.name || null,
        100 + sIdx + 1,
        total,
        total,
        paymentMethods[sIdx],
        saleDate
      );

      insertSaleItem.run(`si_${saleId}_1`, c.id, saleId, prodIds[sIdx % prodIds.length], p1.name, p1.unit, q1, p1.sale, t1);
      insertSaleItem.run(`si_${saleId}_2`, c.id, saleId, prodIds[(sIdx + 1) % prodIds.length], p2.name, p2.unit, q2, p2.sale, t2);
    }
  }

  db.prepare(
    `INSERT INTO audit_logs (id, company_id, actor_name, actor_role, action, details, created_at)
     VALUES (?, NULL, 'Sistema', 'system', 'Inicialização da Plataforma', 'Ambiente SaaS inicializado com 3 planos e 3 empresas de demonstração.', ?)`
  ).run(`aud_${Date.now()}`, new Date().toISOString());
}

export function mapCompanyRow(row: Record<string, unknown>): Company {
  let features: FeatureFlags = { ...DEFAULT_FEATURES };
  let paymentMethods: string[] = ['Dinheiro', 'PIX', 'Cartão de Crédito', 'Cartão de Débito'];
  let sidebarOrder: SidebarConfigItem[] = [...DEFAULT_SIDEBAR_ORDER];
  let nicheSettings: NicheSettings = defaultNicheForSegment((row.segment as BusinessSegment) || 'variedades');

  try {
    features = { ...DEFAULT_FEATURES, ...JSON.parse(String(row.features_json || '{}')) };
  } catch {}
  try {
    paymentMethods = JSON.parse(String(row.payment_methods_json || '[]'));
  } catch {}
  try {
    const parsedSidebar = JSON.parse(String(row.sidebar_order_json || '[]'));
    if (Array.isArray(parsedSidebar) && parsedSidebar.length > 0) {
      sidebarOrder = parsedSidebar;
    }
  } catch {}
  try {
    nicheSettings = { ...nicheSettings, ...JSON.parse(String(row.niche_settings_json || '{}')) };
  } catch {}

  return {
    id: String(row.id),
    name: String(row.name),
    trade_name: String(row.trade_name),
    document: String(row.document || ''),
    segment: (row.segment as BusinessSegment) || 'variedades',
    email: String(row.email || ''),
    phone: String(row.phone || ''),
    address: String(row.address || ''),
    status: (row.status as Company['status']) || 'active',
    plan_id: String(row.plan_id),
    plan_name: row.plan_name ? String(row.plan_name) : undefined,
    subscription_status: (row.subscription_status as Company['subscription_status']) || 'active',
    subscription_expires_at: row.subscription_expires_at ? String(row.subscription_expires_at) : null,
    mp_preapproval_id: row.mp_preapproval_id ? String(row.mp_preapproval_id) : '',
    mp_last_payment_id: row.mp_last_payment_id ? String(row.mp_last_payment_id) : '',
    subscription_synced_at: row.subscription_synced_at ? String(row.subscription_synced_at) : null,
    max_users: Number(row.max_users || 5),
    max_products: Number(row.max_products || 500),
    features,
    theme_color: String(row.theme_color || '#0f766e'),
    logo_initials: String(row.logo_initials || 'PD'),
    payment_methods: paymentMethods,
    receipt_footer: String(row.receipt_footer || ''),
    sidebar_order: sidebarOrder,
    niche_settings: nicheSettings,
    last_access_at: row.last_access_at ? String(row.last_access_at) : null,
    created_at: String(row.created_at),
    users_count: row.users_count !== undefined ? Number(row.users_count) : undefined,
    products_count: row.products_count !== undefined ? Number(row.products_count) : undefined,
    sales_count: row.sales_count !== undefined ? Number(row.sales_count) : undefined,
    total_revenue: row.total_revenue !== undefined ? Number(row.total_revenue) : undefined,
  };
}

export function mapUserRow(row: Record<string, unknown>): CompanyUser {
  let permissions: UserPermissions = { ...FULL_PERMISSIONS };
  try {
    permissions = { ...FULL_PERMISSIONS, ...JSON.parse(String(row.permissions_json || '{}')) };
  } catch {}

  return {
    id: String(row.id),
    company_id: String(row.company_id),
    company_name: row.company_name ? String(row.company_name) : undefined,
    name: String(row.name),
    username: String(row.username),
    role: (row.role as CompanyUser['role']) || 'cashier',
    permissions,
    active: Boolean(row.active),
    last_login_at: row.last_login_at ? String(row.last_login_at) : null,
    created_at: String(row.created_at),
  };
}

export function mapPlanRow(row: Record<string, unknown>): Plan {
  let defaultFeatures: FeatureFlags = { ...DEFAULT_FEATURES };
  try {
    defaultFeatures = { ...DEFAULT_FEATURES, ...JSON.parse(String(row.default_features_json || '{}')) };
  } catch {}

  return {
    id: String(row.id),
    name: String(row.name),
    slug: String(row.slug),
    price_monthly: Number(row.price_monthly || 0),
    max_users: Number(row.max_users || 5),
    max_products: Number(row.max_products || 500),
    max_monthly_sales: Number(row.max_monthly_sales || 2000),
    default_features: defaultFeatures,
    description: String(row.description || ''),
    company_count: row.company_count !== undefined ? Number(row.company_count) : undefined,
  };
}

export function logAudit(
  companyId: string | null,
  actorName: string,
  actorRole: string,
  action: string,
  details: string
): void {
  db.prepare(
    `INSERT INTO audit_logs (id, company_id, actor_name, actor_role, action, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(`aud_${crypto.randomUUID()}`, companyId, actorName, actorRole, action, details, new Date().toISOString());
}
