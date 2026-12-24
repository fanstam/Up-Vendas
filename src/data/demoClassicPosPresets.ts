import type {
  BusinessSegment,
  CashRegister,
  Category,
  Company,
  CompanyUser,
  Customer,
  Product,
} from '../types/pos';
import { DEFAULT_SIDEBAR_ORDER } from '../types/pos';

export type DemoClassicSegment =
  | 'supermercado'
  | 'farmacia'
  | 'acougue'
  | 'variedades'
  | 'restaurante'
  | 'padaria';

export interface DemoClassicPreset {
  segment: DemoClassicSegment;
  shortLabel: string;
  company: Company;
  user: CompanyUser;
  openRegister: CashRegister;
  categories: Category[];
  products: Product[];
  customers: Customer[];
}

export const DEMO_CLASSIC_SEGMENT_TABS: Array<{ id: DemoClassicSegment; label: string }> = [
  { id: 'supermercado', label: 'Supermercado' },
  { id: 'farmacia', label: 'Farmácia' },
  { id: 'acougue', label: 'Açougue' },
  { id: 'variedades', label: 'Variedades' },
  { id: 'restaurante', label: 'Restaurante' },
  { id: 'padaria', label: 'Padaria' },
];

const DEMO_CREATED_AT = '2026-01-15T10:00:00.000Z';

function buildDemoCompany(params: {
  segment: DemoClassicSegment;
  name: string;
  trade_name: string;
  logo_initials: string;
  theme_color: string;
  allow_decimal_qty: boolean;
  track_expiry_batch?: boolean;
  enable_table_reference?: boolean;
  receipt_footer: string;
}): Company {
  return {
    id: `demo-company-${params.segment}`,
    name: params.name,
    trade_name: params.trade_name,
    document: '00.000.000/0001-00',
    segment: params.segment as BusinessSegment,
    email: `demo+${params.segment}@upvendas.local`,
    phone: '(11) 99999-0000',
    address: 'Av. Comercial, 450 — Centro',
    status: 'active',
    plan_id: 'plan_profissional',
    plan_name: 'Profissional',
    subscription_status: 'trial',
    max_users: 5,
    max_products: 1000,
    features: {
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
    },
    theme_color: params.theme_color,
    logo_initials: params.logo_initials,
    payment_methods: ['Dinheiro', 'PIX', 'Cartão de Crédito', 'Cartão de Débito'],
    receipt_footer: params.receipt_footer,
    sidebar_order: DEFAULT_SIDEBAR_ORDER,
    niche_settings: {
      allow_decimal_qty: params.allow_decimal_qty,
      require_open_register: true,
      track_expiry_batch: Boolean(params.track_expiry_batch),
      track_size_color: false,
      track_warranty_serial: false,
      enable_table_reference: Boolean(params.enable_table_reference),
      default_tax_note: 'Documento sem valor fiscal — Modo Demonstração Local',
    },
    last_access_at: null,
    created_at: DEMO_CREATED_AT,
  };
}

function buildDemoUser(companyId: string): CompanyUser {
  return {
    id: `demo-user-${companyId}`,
    company_id: companyId,
    name: 'Operador Demo',
    username: 'demo',
    role: 'owner',
    permissions: {
      pos: true,
      products: true,
      inventory: true,
      customers: true,
      suppliers: true,
      employees: true,
      cash_register: true,
      reports: true,
      settings: true,
    },
    active: true,
    last_login_at: null,
    created_at: DEMO_CREATED_AT,
  };
}

function buildDemoRegister(companyId: string, userId: string): CashRegister {
  return {
    id: 'demo-reg-0101',
    company_id: companyId,
    user_id: userId,
    user_name: 'Operador Demo',
    status: 'open',
    opening_amount: 200,
    closing_amount: null,
    expected_amount: 200,
    total_sales_cash: 0,
    total_sales_card: 0,
    total_sales_debit: 0,
    total_sales_credit: 0,
    total_sales_pix: 0,
    total_sales_crediario: 0,
    total_bleeds: 0,
    total_supplies: 0,
    closing_breakdown: null,
    notes: 'Caixa pré-aberto automaticamente para demonstração.',
    opened_at: new Date().toISOString(),
    closed_at: null,
  };
}

function buildDemoCustomers(companyId: string): Customer[] {
  return [
    {
      id: `demo-cust-1-${companyId}`,
      company_id: companyId,
      name: 'Maria Oliveira',
      document: '111.222.333-44',
      phone: '(11) 98888-1111',
      email: 'maria.demo@example.local',
      address: 'Rua das Flores, 120',
      notes: 'Cliente recorrente (demo)',
      total_spent: 420.5,
      visits_count: 6,
      credit_balance: 35,
      credit_limit: 300,
      created_at: DEMO_CREATED_AT,
    },
    {
      id: `demo-cust-2-${companyId}`,
      company_id: companyId,
      name: 'João Santos',
      document: '555.666.777-88',
      phone: '(11) 97777-2222',
      email: 'joao.demo@example.local',
      address: 'Av. Brasil, 890',
      notes: '',
      total_spent: 185,
      visits_count: 3,
      credit_balance: 0,
      credit_limit: 200,
      created_at: DEMO_CREATED_AT,
    },
  ];
}

function cat(companyId: string, id: string, name: string, color: string): Category {
  return { id, company_id: companyId, name, type: 'product', color };
}

function prod(
  companyId: string,
  data: {
    id: string;
    category_id: string;
    category_name: string;
    sku: string;
    barcode: string;
    name: string;
    unit: string;
    cost_price: number;
    sale_price: number;
    stock_qty: number;
    min_stock: number;
    attributes?: Product['attributes'];
  }
): Product {
  return {
    id: data.id,
    company_id: companyId,
    category_id: data.category_id,
    category_name: data.category_name,
    sku: data.sku,
    barcode: data.barcode,
    name: data.name,
    item_type: 'product',
    unit: data.unit,
    cost_price: data.cost_price,
    sale_price: data.sale_price,
    stock_qty: data.stock_qty,
    min_stock: data.min_stock,
    attributes: data.attributes ?? {},
    active: true,
    created_at: DEMO_CREATED_AT,
  };
}

function buildSupermercadoPreset(): DemoClassicPreset {
  const company = buildDemoCompany({
    segment: 'supermercado',
    name: 'Mercadinho Bom Preço Demo Ltda',
    trade_name: 'Mercadinho Bom Preço',
    logo_initials: 'BP',
    theme_color: '#0f766e',
    allow_decimal_qty: true,
    receipt_footer: 'Obrigado por comprar no Mercadinho Bom Preço (Demo)!',
  });
  const id = company.id;
  const user = buildDemoUser(id);
  const categories = [
    cat(id, 'demo-sm-c1', 'Mercearia', '#0f766e'),
    cat(id, 'demo-sm-c2', 'Bebidas', '#0284c7'),
    cat(id, 'demo-sm-c3', 'Hortifruti', '#16a34a'),
    cat(id, 'demo-sm-c4', 'Limpeza', '#0d9488'),
    cat(id, 'demo-sm-c5', 'Higiene', '#0891b2'),
  ];
  const products = [
    prod(id, { id: 'demo-sm-p1', category_id: 'demo-sm-c1', category_name: 'Mercearia', sku: 'SM001', barcode: '7891000100101', name: 'Arroz Branco Tipo 1 5kg', unit: 'UN', cost_price: 21.5, sale_price: 29.9, stock_qty: 42, min_stock: 10 }),
    prod(id, { id: 'demo-sm-p2', category_id: 'demo-sm-c1', category_name: 'Mercearia', sku: 'SM002', barcode: '7891000100102', name: 'Feijão Carioca 1kg', unit: 'UN', cost_price: 5.8, sale_price: 8.49, stock_qty: 60, min_stock: 15 }),
    prod(id, { id: 'demo-sm-p3', category_id: 'demo-sm-c1', category_name: 'Mercearia', sku: 'SM003', barcode: '7891000100103', name: 'Óleo de Soja 900ml', unit: 'UN', cost_price: 5.2, sale_price: 7.29, stock_qty: 50, min_stock: 12 }),
    prod(id, { id: 'demo-sm-p4', category_id: 'demo-sm-c1', category_name: 'Mercearia', sku: 'SM004', barcode: '7891000100104', name: 'Café Torrado e Moído 500g', unit: 'UN', cost_price: 13.9, sale_price: 19.9, stock_qty: 28, min_stock: 8 }),
    prod(id, { id: 'demo-sm-p5', category_id: 'demo-sm-c2', category_name: 'Bebidas', sku: 'SM005', barcode: '7891000100201', name: 'Refrigerante Cola 2L', unit: 'UN', cost_price: 6.1, sale_price: 9.5, stock_qty: 48, min_stock: 12 }),
    prod(id, { id: 'demo-sm-p6', category_id: 'demo-sm-c2', category_name: 'Bebidas', sku: 'SM006', barcode: '7891000100202', name: 'Água Mineral sem Gás 500ml', unit: 'UN', cost_price: 1.1, sale_price: 2.5, stock_qty: 120, min_stock: 24 }),
    prod(id, { id: 'demo-sm-p7', category_id: 'demo-sm-c2', category_name: 'Bebidas', sku: 'SM007', barcode: '7891000100203', name: 'Suco de Laranja Integral 1L', unit: 'UN', cost_price: 7.9, sale_price: 12.9, stock_qty: 22, min_stock: 6 }),
    prod(id, { id: 'demo-sm-p8', category_id: 'demo-sm-c3', category_name: 'Hortifruti', sku: 'SM008', barcode: '200010000001', name: 'Banana Prata (kg)', unit: 'KG', cost_price: 3.4, sale_price: 6.99, stock_qty: 35.5, min_stock: 8, attributes: { allow_variable_price: true } }),
    prod(id, { id: 'demo-sm-p9', category_id: 'demo-sm-c3', category_name: 'Hortifruti', sku: 'SM009', barcode: '200010000002', name: 'Tomate Italiano (kg)', unit: 'KG', cost_price: 4.9, sale_price: 8.9, stock_qty: 24, min_stock: 6, attributes: { allow_variable_price: true } }),
    prod(id, { id: 'demo-sm-p10', category_id: 'demo-sm-c4', category_name: 'Limpeza', sku: 'SM010', barcode: '7891000100401', name: 'Detergente Líquido 500ml', unit: 'UN', cost_price: 1.65, sale_price: 2.89, stock_qty: 75, min_stock: 15 }),
    prod(id, { id: 'demo-sm-p11', category_id: 'demo-sm-c5', category_name: 'Higiene', sku: 'SM011', barcode: '7891000100501', name: 'Sabonete em Barra 90g', unit: 'UN', cost_price: 1.8, sale_price: 3.25, stock_qty: 90, min_stock: 20 }),
  ];

  return {
    segment: 'supermercado',
    shortLabel: 'Supermercado',
    company,
    user,
    openRegister: buildDemoRegister(id, user.id),
    categories,
    products,
    customers: buildDemoCustomers(id),
  };
}

function buildFarmaciaPreset(): DemoClassicPreset {
  const company = buildDemoCompany({
    segment: 'farmacia',
    name: 'Drogaria Vida Plus Demo Ltda',
    trade_name: 'Drogaria Vida Plus',
    logo_initials: 'VP',
    theme_color: '#0369a1',
    allow_decimal_qty: false,
    track_expiry_batch: true,
    receipt_footer: 'Drogaria Vida Plus (Demo) — Consulte sempre seu farmacêutico.',
  });
  const id = company.id;
  const user = buildDemoUser(id);
  const categories = [
    cat(id, 'demo-fa-c1', 'Medicamentos', '#2563eb'),
    cat(id, 'demo-fa-c2', 'Genéricos', '#0284c7'),
    cat(id, 'demo-fa-c3', 'Higiene', '#0891b2'),
    cat(id, 'demo-fa-c4', 'Perfumaria', '#0d9488'),
    cat(id, 'demo-fa-c5', 'Vitaminas', '#16a34a'),
  ];
  const products = [
    prod(id, { id: 'demo-fa-p1', category_id: 'demo-fa-c1', category_name: 'Medicamentos', sku: 'FA001', barcode: '7892000100101', name: 'Dipirona Monoidratada 500mg 10cp', unit: 'CX', cost_price: 3.1, sale_price: 6.9, stock_qty: 85, min_stock: 20, attributes: { batch: 'LT-2026A', expiry: '2027-08-30' } }),
    prod(id, { id: 'demo-fa-p2', category_id: 'demo-fa-c2', category_name: 'Genéricos', sku: 'FA002', barcode: '7892000100201', name: 'Paracetamol 750mg Genérico 20cp', unit: 'CX', cost_price: 4.9, sale_price: 11.5, stock_qty: 64, min_stock: 15, attributes: { batch: 'LT-2026B', expiry: '2027-11-15' } }),
    prod(id, { id: 'demo-fa-p3', category_id: 'demo-fa-c2', category_name: 'Genéricos', sku: 'FA003', barcode: '7892000100202', name: 'Ibuprofeno 600mg Genérico 20cp', unit: 'CX', cost_price: 7.4, sale_price: 16.9, stock_qty: 40, min_stock: 10, attributes: { batch: 'LT-2026C', expiry: '2028-02-28' } }),
    prod(id, { id: 'demo-fa-p4', category_id: 'demo-fa-c1', category_name: 'Medicamentos', sku: 'FA004', barcode: '7892000100102', name: 'Soro Fisiológico 0,9% 500ml', unit: 'FR', cost_price: 4.2, sale_price: 8.9, stock_qty: 36, min_stock: 10 }),
    prod(id, { id: 'demo-fa-p5', category_id: 'demo-fa-c3', category_name: 'Higiene', sku: 'FA005', barcode: '7892000100301', name: 'Creme Dental Flúor 90g', unit: 'UN', cost_price: 3.5, sale_price: 6.49, stock_qty: 70, min_stock: 15 }),
    prod(id, { id: 'demo-fa-p6', category_id: 'demo-fa-c3', category_name: 'Higiene', sku: 'FA006', barcode: '7892000100302', name: 'Álcool em Gel 70% 500ml', unit: 'FR', cost_price: 6.8, sale_price: 12.9, stock_qty: 32, min_stock: 8 }),
    prod(id, { id: 'demo-fa-p7', category_id: 'demo-fa-c4', category_name: 'Perfumaria', sku: 'FA007', barcode: '7892000100401', name: 'Protetor Solar FPS 50 120ml', unit: 'UN', cost_price: 29.0, sale_price: 49.9, stock_qty: 20, min_stock: 5 }),
    prod(id, { id: 'demo-fa-p8', category_id: 'demo-fa-c5', category_name: 'Vitaminas', sku: 'FA008', barcode: '7892000100501', name: 'Vitamina C Efervescente 10cp', unit: 'TB', cost_price: 8.9, sale_price: 17.5, stock_qty: 44, min_stock: 10 }),
    prod(id, { id: 'demo-fa-p9', category_id: 'demo-fa-c5', category_name: 'Vitaminas', sku: 'FA009', barcode: '7892000100502', name: 'Vitamina D3 2000UI 30caps', unit: 'FR', cost_price: 19.5, sale_price: 34.9, stock_qty: 26, min_stock: 6 }),
    prod(id, { id: 'demo-fa-p10', category_id: 'demo-fa-c1', category_name: 'Medicamentos', sku: 'FA010', barcode: '7892000100199', name: 'Manipulado / Encomenda (Valor variável)', unit: 'UN', cost_price: 0, sale_price: 0, stock_qty: 99, min_stock: 0, attributes: { allow_variable_price: true } }),
  ];

  return {
    segment: 'farmacia',
    shortLabel: 'Farmácia',
    company,
    user,
    openRegister: buildDemoRegister(id, user.id),
    categories,
    products,
    customers: buildDemoCustomers(id),
  };
}

function buildAcouguePreset(): DemoClassicPreset {
  const company = buildDemoCompany({
    segment: 'acougue',
    name: 'Casa de Carnes Boi Nobre Demo Ltda',
    trade_name: 'Casa de Carnes Boi Nobre',
    logo_initials: 'BN',
    theme_color: '#b91c1c',
    allow_decimal_qty: true,
    receipt_footer: 'Casa de Carnes Boi Nobre (Demo) — Cortes selecionados diariamente!',
  });
  const id = company.id;
  const user = buildDemoUser(id);
  const categories = [
    cat(id, 'demo-ac-c1', 'Bovinos', '#dc2626'),
    cat(id, 'demo-ac-c2', 'Suínos', '#ea580c'),
    cat(id, 'demo-ac-c3', 'Aves', '#ca8a04'),
    cat(id, 'demo-ac-c4', 'Embutidos', '#991b1b'),
    cat(id, 'demo-ac-c5', 'Churrasco', '#0f766e'),
    cat(id, 'demo-ac-c6', 'Temperos', '#16a34a'),
  ];
  const products = [
    prod(id, { id: 'demo-ac-p1', category_id: 'demo-ac-c1', category_name: 'Bovinos', sku: 'AC001', barcode: '200030000001', name: 'Picanha Bovina (kg)', unit: 'KG', cost_price: 49.0, sale_price: 74.9, stock_qty: 18.5, min_stock: 4, attributes: { allow_variable_price: true } }),
    prod(id, { id: 'demo-ac-p2', category_id: 'demo-ac-c1', category_name: 'Bovinos', sku: 'AC002', barcode: '200030000002', name: 'Contrafilé (kg)', unit: 'KG', cost_price: 34.0, sale_price: 52.9, stock_qty: 26.2, min_stock: 5, attributes: { allow_variable_price: true } }),
    prod(id, { id: 'demo-ac-p3', category_id: 'demo-ac-c1', category_name: 'Bovinos', sku: 'AC003', barcode: '200030000003', name: 'Patinho Moído (kg)', unit: 'KG', cost_price: 25.5, sale_price: 38.9, stock_qty: 22.0, min_stock: 5, attributes: { allow_variable_price: true } }),
    prod(id, { id: 'demo-ac-p4', category_id: 'demo-ac-c2', category_name: 'Suínos', sku: 'AC004', barcode: '200030000004', name: 'Costelinha Suína (kg)', unit: 'KG', cost_price: 18.9, sale_price: 29.9, stock_qty: 15.0, min_stock: 4 }),
    prod(id, { id: 'demo-ac-p5', category_id: 'demo-ac-c3', category_name: 'Aves', sku: 'AC005', barcode: '200030000005', name: 'Filé de Peito de Frango (kg)', unit: 'KG', cost_price: 15.2, sale_price: 24.5, stock_qty: 30.5, min_stock: 6 }),
    prod(id, { id: 'demo-ac-p6', category_id: 'demo-ac-c4', category_name: 'Embutidos', sku: 'AC006', barcode: '200030000006', name: 'Linguiça Toscana (kg)', unit: 'KG', cost_price: 14.5, sale_price: 23.9, stock_qty: 20.0, min_stock: 5 }),
    prod(id, { id: 'demo-ac-p7', category_id: 'demo-ac-c5', category_name: 'Churrasco', sku: 'AC007', barcode: '7893000100501', name: 'Carvão Vegetal 5kg', unit: 'SC', cost_price: 12.0, sale_price: 21.9, stock_qty: 35, min_stock: 8 }),
    prod(id, { id: 'demo-ac-p8', category_id: 'demo-ac-c5', category_name: 'Churrasco', sku: 'AC008', barcode: '7893000100502', name: 'Pão de Alho Tradicional 400g', unit: 'PC', cost_price: 8.5, sale_price: 14.9, stock_qty: 28, min_stock: 6 }),
    prod(id, { id: 'demo-ac-p9', category_id: 'demo-ac-c6', category_name: 'Temperos', sku: 'AC009', barcode: '7893000100601', name: 'Sal Grosso para Churrasco 1kg', unit: 'PC', cost_price: 2.9, sale_price: 5.5, stock_qty: 40, min_stock: 10 }),
  ];

  return {
    segment: 'acougue',
    shortLabel: 'Açougue',
    company,
    user,
    openRegister: buildDemoRegister(id, user.id),
    categories,
    products,
    customers: buildDemoCustomers(id),
  };
}

function buildVariedadesPreset(): DemoClassicPreset {
  const company = buildDemoCompany({
    segment: 'variedades',
    name: 'Loja de Variedades Modelo Demo Ltda',
    trade_name: 'Empório das Variedades',
    logo_initials: 'EV',
    theme_color: '#0f766e',
    allow_decimal_qty: false,
    receipt_footer: 'Empório das Variedades (Demo) — Volte sempre!',
  });
  const id = company.id;
  const user = buildDemoUser(id);
  const categories = [
    cat(id, 'demo-va-c1', 'Utilidades', '#0284c7'),
    cat(id, 'demo-va-c2', 'Papelaria', '#7c3aed'),
    cat(id, 'demo-va-c3', 'Brinquedos', '#ea580c'),
    cat(id, 'demo-va-c4', 'Acessórios', '#0d9488'),
    cat(id, 'demo-va-c5', 'Presentes', '#db2777'),
  ];
  const products = [
    prod(id, { id: 'demo-va-p1', category_id: 'demo-va-c1', category_name: 'Utilidades', sku: 'VA001', barcode: '7894000100101', name: 'Garrafa Térmica Inox 750ml', unit: 'UN', cost_price: 24.0, sale_price: 44.9, stock_qty: 30, min_stock: 6 }),
    prod(id, { id: 'demo-va-p2', category_id: 'demo-va-c1', category_name: 'Utilidades', sku: 'VA002', barcode: '7894000100102', name: 'Kit 5 Potes Herméticos', unit: 'KT', cost_price: 19.5, sale_price: 36.9, stock_qty: 24, min_stock: 5 }),
    prod(id, { id: 'demo-va-p3', category_id: 'demo-va-c2', category_name: 'Papelaria', sku: 'VA003', barcode: '7894000100201', name: 'Caderno Universitário 10 Matérias', unit: 'UN', cost_price: 11.2, sale_price: 22.9, stock_qty: 52, min_stock: 10 }),
    prod(id, { id: 'demo-va-p4', category_id: 'demo-va-c2', category_name: 'Papelaria', sku: 'VA004', barcode: '7894000100202', name: 'Kit Canetas Esferográficas 4 cores', unit: 'KT', cost_price: 4.5, sale_price: 9.9, stock_qty: 80, min_stock: 15 }),
    prod(id, { id: 'demo-va-p5', category_id: 'demo-va-c3', category_name: 'Brinquedos', sku: 'VA005', barcode: '7894000100301', name: 'Cubo Mágico Profissional 3x3', unit: 'UN', cost_price: 12.0, sale_price: 24.9, stock_qty: 18, min_stock: 4 }),
    prod(id, { id: 'demo-va-p6', category_id: 'demo-va-c4', category_name: 'Acessórios', sku: 'VA006', barcode: '7894000100401', name: 'Cabo USB-C Turbo 1,5m', unit: 'UN', cost_price: 9.8, sale_price: 21.9, stock_qty: 45, min_stock: 10 }),
    prod(id, { id: 'demo-va-p7', category_id: 'demo-va-c4', category_name: 'Acessórios', sku: 'VA007', barcode: '7894000100402', name: 'Fita Adesiva Larga Transparente', unit: 'UN', cost_price: 3.1, sale_price: 6.5, stock_qty: 66, min_stock: 12 }),
    prod(id, { id: 'demo-va-p8', category_id: 'demo-va-c5', category_name: 'Presentes', sku: 'VA008', barcode: '7894000100501', name: 'Caneca Cerâmica Estampada 325ml', unit: 'UN', cost_price: 14.0, sale_price: 29.9, stock_qty: 28, min_stock: 6 }),
    prod(id, { id: 'demo-va-p9', category_id: 'demo-va-c5', category_name: 'Presentes', sku: 'VA009', barcode: '7894000100599', name: 'Cesta / Presente Sob Medida', unit: 'UN', cost_price: 0, sale_price: 45.0, stock_qty: 99, min_stock: 0, attributes: { allow_variable_price: true } }),
  ];

  return {
    segment: 'variedades',
    shortLabel: 'Variedades',
    company,
    user,
    openRegister: buildDemoRegister(id, user.id),
    categories,
    products,
    customers: buildDemoCustomers(id),
  };
}

function buildRestaurantePreset(): DemoClassicPreset {
  const company = buildDemoCompany({
    segment: 'restaurante',
    name: 'Sabor da Casa Restaurante e Lanchonete Demo',
    trade_name: 'Sabor da Casa Bistro',
    logo_initials: 'SC',
    theme_color: '#ea580c',
    allow_decimal_qty: true,
    enable_table_reference: true,
    receipt_footer: 'Sabor da Casa (Demo) — Bom apetite! Informe mesa/comanda nas observações.',
  });
  const id = company.id;
  const user = buildDemoUser(id);
  const categories = [
    cat(id, 'demo-re-c1', 'Lanches', '#ea580c'),
    cat(id, 'demo-re-c2', 'Pratos', '#dc2626'),
    cat(id, 'demo-re-c3', 'Combos', '#0f766e'),
    cat(id, 'demo-re-c4', 'Bebidas', '#0284c7'),
    cat(id, 'demo-re-c5', 'Sobremesas', '#db2777'),
    cat(id, 'demo-re-c6', 'Diversos', '#64748b'),
  ];
  const products = [
    prod(id, { id: 'demo-re-p1', category_id: 'demo-re-c1', category_name: 'Lanches', sku: 'RE001', barcode: '7895000100101', name: 'X-Burguer Artesanal 180g', unit: 'UN', cost_price: 11.5, sale_price: 24.9, stock_qty: 60, min_stock: 10 }),
    prod(id, { id: 'demo-re-p2', category_id: 'demo-re-c1', category_name: 'Lanches', sku: 'RE002', barcode: '7895000100102', name: 'X-Bacon Duplo Cheddar', unit: 'UN', cost_price: 14.9, sale_price: 31.9, stock_qty: 45, min_stock: 10 }),
    prod(id, { id: 'demo-re-p3', category_id: 'demo-re-c1', category_name: 'Lanches', sku: 'RE003', barcode: '7895000100103', name: 'Sanduíche Natural de Frango', unit: 'UN', cost_price: 8.2, sale_price: 18.5, stock_qty: 30, min_stock: 6 }),
    prod(id, { id: 'demo-re-p4', category_id: 'demo-re-c2', category_name: 'Pratos', sku: 'RE004', barcode: '7895000100201', name: 'PF Contrafilé Acebolado', unit: 'UN', cost_price: 16.0, sale_price: 34.9, stock_qty: 40, min_stock: 8 }),
    prod(id, { id: 'demo-re-p5', category_id: 'demo-re-c2', category_name: 'Pratos', sku: 'RE005', barcode: '7895000100202', name: 'Parmegiana de Frango c/ Fritas', unit: 'UN', cost_price: 15.5, sale_price: 32.9, stock_qty: 35, min_stock: 8 }),
    prod(id, { id: 'demo-re-p6', category_id: 'demo-re-c2', category_name: 'Pratos', sku: 'RE006', barcode: '200050000001', name: 'Buffet por Quilo (kg)', unit: 'KG', cost_price: 32.0, sale_price: 69.9, stock_qty: 50, min_stock: 10, attributes: { allow_variable_price: true } }),
    prod(id, { id: 'demo-re-p7', category_id: 'demo-re-c3', category_name: 'Combos', sku: 'RE007', barcode: '7895000100301', name: 'Combo X-Burguer + Fritas + Refri', unit: 'CB', cost_price: 17.5, sale_price: 38.9, stock_qty: 50, min_stock: 10 }),
    prod(id, { id: 'demo-re-p8', category_id: 'demo-re-c3', category_name: 'Combos', sku: 'RE008', barcode: '7895000100302', name: 'Combo Família (4 Lanches + 2 Refri)', unit: 'CB', cost_price: 54.0, sale_price: 109.9, stock_qty: 20, min_stock: 4 }),
    prod(id, { id: 'demo-re-p9', category_id: 'demo-re-c4', category_name: 'Bebidas', sku: 'RE009', barcode: '7895000100401', name: 'Refrigerante Lata 350ml', unit: 'UN', cost_price: 2.8, sale_price: 6.5, stock_qty: 120, min_stock: 24 }),
    prod(id, { id: 'demo-re-p10', category_id: 'demo-re-c4', category_name: 'Bebidas', sku: 'RE010', barcode: '7895000100402', name: 'Suco Natural de Laranja 400ml', unit: 'UN', cost_price: 3.9, sale_price: 9.9, stock_qty: 40, min_stock: 10 }),
    prod(id, { id: 'demo-re-p11', category_id: 'demo-re-c5', category_name: 'Sobremesas', sku: 'RE011', barcode: '7895000100501', name: 'Pudim de Leite Condensado (fatia)', unit: 'UN', cost_price: 4.5, sale_price: 12.0, stock_qty: 22, min_stock: 5 }),
    prod(id, { id: 'demo-re-p12', category_id: 'demo-re-c6', category_name: 'Diversos', sku: 'RE012', barcode: '7895000100601', name: 'Porção de Batata Frita 400g', unit: 'PC', cost_price: 7.5, sale_price: 19.9, stock_qty: 38, min_stock: 8 }),
  ];

  return {
    segment: 'restaurante',
    shortLabel: 'Restaurante',
    company,
    user,
    openRegister: buildDemoRegister(id, user.id),
    categories,
    products,
    customers: buildDemoCustomers(id),
  };
}

function buildPadariaPreset(): DemoClassicPreset {
  const company = buildDemoCompany({
    segment: 'padaria',
    name: 'Padaria Pão Dourado Demo Ltda',
    trade_name: 'Padaria Pão Dourado',
    logo_initials: 'PD',
    theme_color: '#d97706',
    allow_decimal_qty: true,
    receipt_footer: 'Padaria Pão Dourado (Demo) — Pão quentinho toda hora!',
  });
  const id = company.id;
  const user = buildDemoUser(id);
  const categories = [
    cat(id, 'demo-pa-c1', 'Pães', '#d97706'),
    cat(id, 'demo-pa-c2', 'Bolos', '#db2777'),
    cat(id, 'demo-pa-c3', 'Salgados', '#ea580c'),
    cat(id, 'demo-pa-c4', 'Confeitaria', '#be185d'),
    cat(id, 'demo-pa-c5', 'Bebidas', '#0284c7'),
    cat(id, 'demo-pa-c6', 'Diversos', '#64748b'),
  ];
  const products = [
    prod(id, { id: 'demo-pa-p1', category_id: 'demo-pa-c1', category_name: 'Pães', sku: 'PA001', barcode: '200060000001', name: 'Pão Francês (kg)', unit: 'KG', cost_price: 8.5, sale_price: 16.9, stock_qty: 40, min_stock: 8, attributes: { allow_variable_price: true } }),
    prod(id, { id: 'demo-pa-p2', category_id: 'demo-pa-c1', category_name: 'Pães', sku: 'PA002', barcode: '7896000100101', name: 'Pão de Queijo Tradicional (100g)', unit: 'UN', cost_price: 1.8, sale_price: 4.0, stock_qty: 90, min_stock: 20 }),
    prod(id, { id: 'demo-pa-p3', category_id: 'demo-pa-c1', category_name: 'Pães', sku: 'PA003', barcode: '7896000100102', name: 'Baguete Recheada de Queijo', unit: 'UN', cost_price: 6.5, sale_price: 12.9, stock_qty: 20, min_stock: 5 }),
    prod(id, { id: 'demo-pa-p4', category_id: 'demo-pa-c2', category_name: 'Bolos', sku: 'PA004', barcode: '7896000100201', name: 'Bolo de Cenoura c/ Chocolate (fatia)', unit: 'UN', cost_price: 3.5, sale_price: 8.5, stock_qty: 24, min_stock: 6 }),
    prod(id, { id: 'demo-pa-p5', category_id: 'demo-pa-c2', category_name: 'Bolos', sku: 'PA005', barcode: '7896000100202', name: 'Bolo de Fubá Cremoso (inteiro)', unit: 'UN', cost_price: 11.0, sale_price: 22.9, stock_qty: 12, min_stock: 3 }),
    prod(id, { id: 'demo-pa-p6', category_id: 'demo-pa-c3', category_name: 'Salgados', sku: 'PA006', barcode: '7896000100301', name: 'Coxinha de Frango c/ Catupiry', unit: 'UN', cost_price: 3.1, sale_price: 7.5, stock_qty: 50, min_stock: 10 }),
    prod(id, { id: 'demo-pa-p7', category_id: 'demo-pa-c3', category_name: 'Salgados', sku: 'PA007', barcode: '7896000100302', name: 'Enroladinho de Presunto e Queijo', unit: 'UN', cost_price: 2.8, sale_price: 6.9, stock_qty: 40, min_stock: 10 }),
    prod(id, { id: 'demo-pa-p8', category_id: 'demo-pa-c4', category_name: 'Confeitaria', sku: 'PA008', barcode: '7896000100401', name: 'Sonho de Creme', unit: 'UN', cost_price: 2.6, sale_price: 6.5, stock_qty: 28, min_stock: 6 }),
    prod(id, { id: 'demo-pa-p9', category_id: 'demo-pa-c4', category_name: 'Confeitaria', sku: 'PA009', barcode: '7896000100402', name: 'Torta Holandesa (fatia)', unit: 'UN', cost_price: 5.5, sale_price: 12.9, stock_qty: 16, min_stock: 4 }),
    prod(id, { id: 'demo-pa-p10', category_id: 'demo-pa-c5', category_name: 'Bebidas', sku: 'PA010', barcode: '7896000100501', name: 'Café Expresso 100ml', unit: 'UN', cost_price: 1.5, sale_price: 5.0, stock_qty: 150, min_stock: 20 }),
    prod(id, { id: 'demo-pa-p11', category_id: 'demo-pa-c5', category_name: 'Bebidas', sku: 'PA011', barcode: '7896000100502', name: 'Cappuccino Cremoso 200ml', unit: 'UN', cost_price: 3.2, sale_price: 8.9, stock_qty: 80, min_stock: 15 }),
    prod(id, { id: 'demo-pa-p12', category_id: 'demo-pa-c6', category_name: 'Diversos', sku: 'PA012', barcode: '200060000002', name: 'Mussarela Fatiada (kg)', unit: 'KG', cost_price: 34.0, sale_price: 54.9, stock_qty: 15, min_stock: 4, attributes: { allow_variable_price: true } }),
  ];

  return {
    segment: 'padaria',
    shortLabel: 'Padaria',
    company,
    user,
    openRegister: buildDemoRegister(id, user.id),
    categories,
    products,
    customers: buildDemoCustomers(id),
  };
}

export function createDemoClassicPreset(segment: DemoClassicSegment): DemoClassicPreset {
  switch (segment) {
    case 'supermercado':
      return buildSupermercadoPreset();
    case 'farmacia':
      return buildFarmaciaPreset();
    case 'acougue':
      return buildAcouguePreset();
    case 'variedades':
      return buildVariedadesPreset();
    case 'restaurante':
      return buildRestaurantePreset();
    case 'padaria':
      return buildPadariaPreset();
  }
}
