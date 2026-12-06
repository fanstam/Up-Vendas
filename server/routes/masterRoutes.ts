import crypto from 'crypto';
import { Router } from 'express';
import type { BusinessSegment, FeatureFlags, UserPermissions, UserRole } from '../../src/types/pos';
import { DEFAULT_SIDEBAR_ORDER, SEGMENT_LABELS } from '../../src/types/pos';
import {
  type AuthenticatedRequest,
  generateReadablePassword,
  hashPassword,
  requireAuth,
  requireMaster,
  setSessionCookie,
  signToken,
} from '../auth';
import {
  DEFAULT_FEATURES,
  FULL_PERMISSIONS,
  db,
  defaultNicheForSegment,
  logAudit,
  mapCompanyRow,
  mapPlanRow,
  mapUserRow,
} from '../db';

export const masterRouter = Router();
masterRouter.use(requireAuth, requireMaster);

function defaultCategoriesForSegment(segment: BusinessSegment): Array<{ name: string; type: 'product' | 'service'; color: string }> {
  switch (segment) {
    case 'supermercado':
      return [
        { name: 'Mercearia', type: 'product', color: '#0f766e' },
        { name: 'Bebidas', type: 'product', color: '#0284c7' },
        { name: 'Hortifruti', type: 'product', color: '#16a34a' },
      ];
    case 'acougue':
      return [
        { name: 'Bovinos', type: 'product', color: '#dc2626' },
        { name: 'Suínos e Aves', type: 'product', color: '#d97706' },
        { name: 'Embutidos e Churrasco', type: 'product', color: '#7c3aed' },
      ];
    case 'farmacia':
      return [
        { name: 'Medicamentos', type: 'product', color: '#2563eb' },
        { name: 'Higiene e Beleza', type: 'product', color: '#0d9488' },
        { name: 'Serviços Farmacêuticos', type: 'service', color: '#7c3aed' },
      ];
    case 'vestuario':
      return [
        { name: 'Moda Feminina', type: 'product', color: '#db2777' },
        { name: 'Moda Masculina', type: 'product', color: '#1d4ed8' },
        { name: 'Calçados e Acessórios', type: 'product', color: '#0f766e' },
      ];
    case 'restaurante':
      return [
        { name: 'Pratos e Lanches', type: 'product', color: '#d97706' },
        { name: 'Bebidas', type: 'product', color: '#0284c7' },
        { name: 'Taxas e Serviços', type: 'service', color: '#475569' },
      ];
    case 'eletronicos':
      return [
        { name: 'Smartphones e Tablets', type: 'product', color: '#2563eb' },
        { name: 'Acessórios e Cabos', type: 'product', color: '#0f766e' },
        { name: 'Assistência Técnica', type: 'service', color: '#7c3aed' },
      ];
    case 'servicos':
      return [
        { name: 'Serviços Especializados', type: 'service', color: '#0f766e' },
        { name: 'Materiais e Insumos', type: 'product', color: '#475569' },
      ];
    default:
      return [
        { name: 'Geral', type: 'product', color: '#0f766e' },
        { name: 'Utilidades', type: 'product', color: '#0284c7' },
        { name: 'Serviços', type: 'service', color: '#7c3aed' },
      ];
  }
}

masterRouter.get('/overview', (_req, res) => {
  const companyCounts = db
    .prepare(
      `SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active,
        SUM(CASE WHEN status = 'suspended' THEN 1 ELSE 0 END) as suspended,
        SUM(CASE WHEN status = 'blocked' THEN 1 ELSE 0 END) as blocked
       FROM companies`
    )
    .get() as { total: number; active: number; suspended: number; blocked: number };

  const userCounts = db
    .prepare(
      `SELECT COUNT(*) as total, SUM(CASE WHEN active = 1 THEN 1 ELSE 0 END) as active
       FROM users`
    )
    .get() as { total: number; active: number };

  const salesTotals = db
    .prepare(
      `SELECT COUNT(*) as total_sales, COALESCE(SUM(total), 0) as total_gmv
       FROM sales WHERE status = 'completed'`
    )
    .get() as { total_sales: number; total_gmv: number };

  const mrrRow = db
    .prepare(
      `SELECT COALESCE(SUM(p.price_monthly), 0) as mrr
       FROM companies c
       JOIN plans p ON c.plan_id = p.id
       WHERE c.status = 'active'`
    )
    .get() as { mrr: number };

  const bySegment = db
    .prepare(
      `SELECT c.segment, COUNT(DISTINCT c.id) as companies_count, COALESCE(SUM(s.total), 0) as revenue
       FROM companies c
       LEFT JOIN sales s ON s.company_id = c.id AND s.status = 'completed'
       GROUP BY c.segment
       ORDER BY revenue DESC`
    )
    .all() as Array<{ segment: BusinessSegment; companies_count: number; revenue: number }>;

  const dailySales = db
    .prepare(
      `SELECT substr(created_at, 1, 10) as date, COUNT(*) as count, COALESCE(SUM(total), 0) as revenue
       FROM sales
       WHERE status = 'completed'
       GROUP BY substr(created_at, 1, 10)
       ORDER BY date DESC
       LIMIT 14`
    )
    .all() as Array<{ date: string; count: number; revenue: number }>;

  const topCompanies = db
    .prepare(
      `SELECT c.id, c.trade_name, c.segment, c.status, c.last_access_at, p.name as plan_name,
        COUNT(DISTINCT s.id) as sales_count,
        COALESCE(SUM(CASE WHEN s.status = 'completed' THEN s.total ELSE 0 END), 0) as revenue
       FROM companies c
       LEFT JOIN plans p ON c.plan_id = p.id
       LEFT JOIN sales s ON s.company_id = c.id
       GROUP BY c.id
       ORDER BY revenue DESC
       LIMIT 8`
    )
    .all();

  const recentLogs = db
    .prepare(
      `SELECT a.*, c.trade_name as company_name
       FROM audit_logs a
       LEFT JOIN companies c ON a.company_id = c.id
       ORDER BY a.created_at DESC
       LIMIT 15`
    )
    .all();

  res.json({
    metrics: {
      totalCompanies: Number(companyCounts.total || 0),
      activeCompanies: Number(companyCounts.active || 0),
      suspendedCompanies: Number(companyCounts.suspended || 0),
      blockedCompanies: Number(companyCounts.blocked || 0),
      totalUsers: Number(userCounts.total || 0),
      activeUsers: Number(userCounts.active || 0),
      totalSales: Number(salesTotals.total_sales || 0),
      totalGmv: Number(salesTotals.total_gmv || 0),
      mrr: Number(mrrRow.mrr || 0),
    },
    bySegment: bySegment.map((s) => ({
      ...s,
      label: SEGMENT_LABELS[s.segment] || s.segment,
    })),
    dailySales: dailySales.reverse(),
    topCompanies,
    recentLogs,
  });
});

masterRouter.get('/plans', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT p.*, COUNT(c.id) as company_count
       FROM plans p
       LEFT JOIN companies c ON c.plan_id = p.id
       GROUP BY p.id
       ORDER BY p.price_monthly ASC`
    )
    .all() as Record<string, unknown>[];

  res.json(rows.map(mapPlanRow));
});

masterRouter.post('/plans', (req: AuthenticatedRequest, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name) {
    res.status(400).json({ error: 'Informe o nome do plano.' });
    return;
  }
  const slug = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

  const id = `plan_${crypto.randomUUID().slice(0, 8)}`;
  const price_monthly = Number(req.body?.price_monthly || 0);
  const max_users = Math.max(1, Number(req.body?.max_users || 5));
  const max_products = Math.max(10, Number(req.body?.max_products || 500));
  const max_monthly_sales = Math.max(50, Number(req.body?.max_monthly_sales || 2000));
  const default_features: FeatureFlags = { ...DEFAULT_FEATURES, ...(req.body?.default_features || {}) };
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';

  db.prepare(
    `INSERT INTO plans (id, name, slug, price_monthly, max_users, max_products, max_monthly_sales, default_features_json, description)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    name,
    `${slug}-${id.slice(-4)}`,
    price_monthly,
    max_users,
    max_products,
    max_monthly_sales,
    JSON.stringify(default_features),
    description
  );

  logAudit(null, req.auth?.email || 'Master', 'master', 'Plano Criado', `Novo plano "${name}" criado.`);
  const row = db.prepare('SELECT * FROM plans WHERE id = ?').get(id) as Record<string, unknown>;
  res.status(201).json(mapPlanRow(row));
});

masterRouter.patch('/plans/:id', (req: AuthenticatedRequest, res) => {
  const { id } = req.params;
  const existing = db.prepare('SELECT * FROM plans WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Plano não encontrado.' });
    return;
  }

  const parsedCurrent = mapPlanRow(existing);
  const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : parsedCurrent.name;
  const price_monthly =
    req.body?.price_monthly !== undefined ? Number(req.body.price_monthly) : parsedCurrent.price_monthly;
  const max_users = req.body?.max_users !== undefined ? Math.max(1, Number(req.body.max_users)) : parsedCurrent.max_users;
  const max_products =
    req.body?.max_products !== undefined ? Math.max(10, Number(req.body.max_products)) : parsedCurrent.max_products;
  const max_monthly_sales =
    req.body?.max_monthly_sales !== undefined
      ? Math.max(50, Number(req.body.max_monthly_sales))
      : parsedCurrent.max_monthly_sales;
  const default_features = req.body?.default_features
    ? { ...parsedCurrent.default_features, ...req.body.default_features }
    : parsedCurrent.default_features;
  const description =
    typeof req.body?.description === 'string' ? req.body.description.trim() : parsedCurrent.description;

  db.prepare(
    `UPDATE plans
     SET name = ?, price_monthly = ?, max_users = ?, max_products = ?, max_monthly_sales = ?, default_features_json = ?, description = ?
     WHERE id = ?`
  ).run(name, price_monthly, max_users, max_products, max_monthly_sales, JSON.stringify(default_features), description, id);

  logAudit(null, req.auth?.email || 'Master', 'master', 'Plano Atualizado', `Plano "${name}" atualizado.`);
  const updated = db.prepare('SELECT * FROM plans WHERE id = ?').get(id) as Record<string, unknown>;
  res.json(mapPlanRow(updated));
});

masterRouter.get('/companies', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT c.*, p.name as plan_name,
        (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id) as users_count,
        (SELECT COUNT(*) FROM products pr WHERE pr.company_id = c.id) as products_count,
        (SELECT COUNT(*) FROM sales s WHERE s.company_id = c.id AND s.status = 'completed') as sales_count,
        (SELECT COALESCE(SUM(s.total), 0) FROM sales s WHERE s.company_id = c.id AND s.status = 'completed') as total_revenue
       FROM companies c
       LEFT JOIN plans p ON c.plan_id = p.id
       ORDER BY c.created_at DESC`
    )
    .all() as Record<string, unknown>[];

  res.json(rows.map(mapCompanyRow));
});

masterRouter.post('/companies', (req: AuthenticatedRequest, res) => {
  const trade_name = typeof req.body?.trade_name === 'string' ? req.body.trade_name.trim() : '';
  const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : trade_name;
  const segment = (req.body?.segment as BusinessSegment) || 'variedades';
  const plan_id = typeof req.body?.plan_id === 'string' ? req.body.plan_id : 'plan_profissional';
  const document = typeof req.body?.document === 'string' ? req.body.document.trim() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
  const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
  const address = typeof req.body?.address === 'string' ? req.body.address.trim() : '';
  const theme_color = typeof req.body?.theme_color === 'string' ? req.body.theme_color.trim() : '#0f766e';

  const owner_name = typeof req.body?.owner_name === 'string' && req.body.owner_name.trim() ? req.body.owner_name.trim() : 'Administrador';
  const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
  const username =
    rawUsername ||
    `${trade_name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 12)}.admin`;

  const requestedPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
  const generatedPassword = requestedPassword || generateReadablePassword(10);

  if (!trade_name) {
    res.status(400).json({ error: 'Informe o nome fantasia da empresa.' });
    return;
  }
  if (generatedPassword.length < 4) {
    res.status(400).json({ error: 'A senha deve possuir ao menos 4 caracteres.' });
    return;
  }

  const existingUser = db.prepare('SELECT id FROM users WHERE lower(username) = ?').get(username);
  if (existingUser) {
    res.status(409).json({ error: `O usuário "${username}" já está em uso. Escolha outro login.` });
    return;
  }

  const planRow = db.prepare('SELECT * FROM plans WHERE id = ?').get(plan_id) as Record<string, unknown> | undefined;
  if (!planRow) {
    res.status(400).json({ error: 'Plano selecionado não encontrado.' });
    return;
  }
  const plan = mapPlanRow(planRow);

  const features: FeatureFlags = req.body?.features
    ? { ...plan.default_features, ...req.body.features }
    : { ...plan.default_features };
  const max_users = req.body?.max_users !== undefined ? Math.max(1, Number(req.body.max_users)) : plan.max_users;
  const max_products =
    req.body?.max_products !== undefined ? Math.max(10, Number(req.body.max_products)) : plan.max_products;

  const initials = trade_name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w: string) => w[0]?.toUpperCase() || '')
    .join('') || 'PD';

  const companyId = `comp_${crypto.randomUUID().slice(0, 10)}`;
  const userId = `usr_${crypto.randomUUID().slice(0, 10)}`;
  const now = new Date().toISOString();
  const { hash, salt } = hashPassword(generatedPassword);

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO companies (
        id, name, trade_name, document, segment, email, phone, address, status, plan_id,
        max_users, max_products, features_json, theme_color, logo_initials,
        payment_methods_json, receipt_footer, sidebar_order_json, niche_settings_json, last_access_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
    ).run(
      companyId,
      name,
      trade_name,
      document,
      segment,
      email,
      phone,
      address,
      plan.id,
      max_users,
      max_products,
      JSON.stringify(features),
      theme_color,
      initials,
      JSON.stringify(['Dinheiro', 'PIX', 'Cartão de Crédito', 'Cartão de Débito']),
      `${trade_name} · Obrigado pela preferência!`,
      JSON.stringify(DEFAULT_SIDEBAR_ORDER),
      JSON.stringify(defaultNicheForSegment(segment)),
      now
    );

    db.prepare(
      `INSERT INTO users (id, company_id, name, username, password_hash, password_salt, role, permissions_json, active, last_login_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'owner', ?, 1, NULL, ?)`
    ).run(userId, companyId, owner_name, username, hash, salt, JSON.stringify(FULL_PERMISSIONS), now);

    const defaultCats = defaultCategoriesForSegment(segment);
    const insertCat = db.prepare('INSERT INTO categories (id, company_id, name, type, color) VALUES (?, ?, ?, ?, ?)');
    for (const cat of defaultCats) {
      insertCat.run(`cat_${crypto.randomUUID().slice(0, 8)}`, companyId, cat.name, cat.type, cat.color);
    }
  });

  tx();

  logAudit(
    companyId,
    req.auth?.email || 'Master',
    'master',
    'Empresa Criada',
    `Empresa "${trade_name}" criada no plano ${plan.name} com usuário @${username}.`
  );

  const createdRow = db
    .prepare(
      `SELECT c.*, p.name as plan_name, 1 as users_count, 0 as products_count, 0 as sales_count, 0 as total_revenue
       FROM companies c LEFT JOIN plans p ON c.plan_id = p.id WHERE c.id = ?`
    )
    .get(companyId) as Record<string, unknown>;

  res.status(201).json({
    company: mapCompanyRow(createdRow),
    credentials: {
      username,
      password: generatedPassword,
      owner_name,
    },
  });
});

masterRouter.patch('/companies/:id', (req: AuthenticatedRequest, res) => {
  const { id } = req.params;
  const existingRow = db.prepare('SELECT * FROM companies WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existingRow) {
    res.status(404).json({ error: 'Empresa não encontrada.' });
    return;
  }

  const current = mapCompanyRow(existingRow);
  const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : current.name;
  const trade_name =
    typeof req.body?.trade_name === 'string' && req.body.trade_name.trim()
      ? req.body.trade_name.trim()
      : current.trade_name;
  const document = typeof req.body?.document === 'string' ? req.body.document.trim() : current.document;
  const segment = (req.body?.segment as BusinessSegment) || current.segment;
  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : current.email;
  const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : current.phone;
  const address = typeof req.body?.address === 'string' ? req.body.address.trim() : current.address;
  const status = req.body?.status || current.status;
  const plan_id = typeof req.body?.plan_id === 'string' ? req.body.plan_id : current.plan_id;
  const max_users = req.body?.max_users !== undefined ? Math.max(1, Number(req.body.max_users)) : current.max_users;
  const max_products =
    req.body?.max_products !== undefined ? Math.max(10, Number(req.body.max_products)) : current.max_products;
  const features = req.body?.features ? { ...current.features, ...req.body.features } : current.features;
  const theme_color = typeof req.body?.theme_color === 'string' ? req.body.theme_color : current.theme_color;

  db.prepare(
    `UPDATE companies
     SET name = ?, trade_name = ?, document = ?, segment = ?, email = ?, phone = ?, address = ?,
         status = ?, plan_id = ?, max_users = ?, max_products = ?, features_json = ?, theme_color = ?
     WHERE id = ?`
  ).run(
    name,
    trade_name,
    document,
    segment,
    email,
    phone,
    address,
    status,
    plan_id,
    max_users,
    max_products,
    JSON.stringify(features),
    theme_color,
    id
  );

  logAudit(
    id,
    req.auth?.email || 'Master',
    'master',
    'Empresa Atualizada',
    `Configurações/status (${status}) atualizados para "${trade_name}".`
  );

  const updatedRow = db
    .prepare(
      `SELECT c.*, p.name as plan_name,
        (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id) as users_count,
        (SELECT COUNT(*) FROM products pr WHERE pr.company_id = c.id) as products_count,
        (SELECT COUNT(*) FROM sales s WHERE s.company_id = c.id AND s.status = 'completed') as sales_count,
        (SELECT COALESCE(SUM(s.total), 0) FROM sales s WHERE s.company_id = c.id AND s.status = 'completed') as total_revenue
       FROM companies c LEFT JOIN plans p ON c.plan_id = p.id WHERE c.id = ?`
    )
    .get(id) as Record<string, unknown>;

  res.json(mapCompanyRow(updatedRow));
});

masterRouter.delete('/companies/:id', (req: AuthenticatedRequest, res) => {
  const { id } = req.params;
  const existing = db.prepare('SELECT trade_name FROM companies WHERE id = ?').get(id) as { trade_name: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Empresa não encontrada.' });
    return;
  }

  db.prepare('DELETE FROM companies WHERE id = ?').run(id);
  logAudit(null, req.auth?.email || 'Master', 'master', 'Empresa Excluída', `Empresa "${existing.trade_name}" removida da plataforma.`);
  res.json({ deleted: true });
});

masterRouter.get('/companies/:id/details', (req, res) => {
  const { id } = req.params;
  const companyRow = db
    .prepare(
      `SELECT c.*, p.name as plan_name,
        (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id) as users_count,
        (SELECT COUNT(*) FROM products pr WHERE pr.company_id = c.id) as products_count,
        (SELECT COUNT(*) FROM sales s WHERE s.company_id = c.id AND s.status = 'completed') as sales_count,
        (SELECT COALESCE(SUM(s.total), 0) FROM sales s WHERE s.company_id = c.id AND s.status = 'completed') as total_revenue
       FROM companies c LEFT JOIN plans p ON c.plan_id = p.id WHERE c.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;

  if (!companyRow) {
    res.status(404).json({ error: 'Empresa não encontrada.' });
    return;
  }

  const users = (
    db.prepare('SELECT * FROM users WHERE company_id = ? ORDER BY created_at ASC').all(id) as Record<string, unknown>[]
  ).map(mapUserRow);

  const recentSales = db
    .prepare(
      `SELECT id, sale_number, user_name, customer_name, total, payment_method, status, created_at
       FROM sales WHERE company_id = ? ORDER BY created_at DESC LIMIT 25`
    )
    .all(id);

  const cashRegisters = db
    .prepare('SELECT * FROM cash_registers WHERE company_id = ? ORDER BY opened_at DESC LIMIT 10')
    .all(id);

  const stockMovements = db
    .prepare(
      `SELECT m.*, p.name as product_name, p.unit as product_unit
       FROM stock_movements m
       LEFT JOIN products p ON m.product_id = p.id
       WHERE m.company_id = ?
       ORDER BY m.created_at DESC
       LIMIT 20`
    )
    .all(id);

  res.json({
    company: mapCompanyRow(companyRow),
    users,
    recentSales,
    cashRegisters,
    stockMovements,
  });
});

masterRouter.post('/companies/:id/impersonate', (req: AuthenticatedRequest, res) => {
  const { id } = req.params;
  const companyRow = db
    .prepare(
      `SELECT c.*, p.name as plan_name
       FROM companies c LEFT JOIN plans p ON c.plan_id = p.id WHERE c.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;

  if (!companyRow) {
    res.status(404).json({ error: 'Empresa não encontrada.' });
    return;
  }

  const ownerRow =
    (db.prepare("SELECT * FROM users WHERE company_id = ? AND role = 'owner' LIMIT 1").get(id) as
      | Record<string, unknown>
      | undefined) ||
    (db.prepare('SELECT * FROM users WHERE company_id = ? LIMIT 1').get(id) as Record<string, unknown> | undefined);

  if (!ownerRow) {
    res.status(400).json({ error: 'Esta empresa ainda não possui um usuário administrador cadastrado.' });
    return;
  }

  const user = mapUserRow(ownerRow);
  const company = mapCompanyRow(companyRow);

  logAudit(
    company.id,
    req.auth?.email || 'Master',
    'master',
    'Acesso Suporte (Impersonation)',
    `Master acessou o painel de "${company.trade_name}" como ${user.name}.`
  );

  const token = signToken({
    sub: user.id,
    mode: 'company',
    companyId: company.id,
    userId: user.id,
    role: user.role,
    impersonating: true,
    email: req.auth?.email,
  });

  setSessionCookie(res, token);
  res.json({
    mode: 'company',
    impersonating: true,
    token,
    user,
    company,
  });
});

masterRouter.get('/users', (req, res) => {
  const companyId = typeof req.query.companyId === 'string' ? req.query.companyId : '';
  let rows: Record<string, unknown>[];
  if (companyId) {
    rows = db
      .prepare(
        `SELECT u.*, c.trade_name as company_name
         FROM users u JOIN companies c ON u.company_id = c.id
         WHERE u.company_id = ? ORDER BY u.created_at DESC`
      )
      .all(companyId) as Record<string, unknown>[];
  } else {
    rows = db
      .prepare(
        `SELECT u.*, c.trade_name as company_name
         FROM users u JOIN companies c ON u.company_id = c.id
         ORDER BY u.created_at DESC`
      )
      .all() as Record<string, unknown>[];
  }
  res.json(rows.map(mapUserRow));
});

masterRouter.post('/users', (req: AuthenticatedRequest, res) => {
  const company_id = typeof req.body?.company_id === 'string' ? req.body.company_id : '';
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
  const role = (req.body?.role as UserRole) || 'cashier';
  const requestedPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
  const generatedPassword = requestedPassword || generateReadablePassword(10);

  if (!company_id || !name || !username) {
    res.status(400).json({ error: 'Empresa, nome e usuário são obrigatórios.' });
    return;
  }

  const company = db.prepare('SELECT id, trade_name, max_users FROM companies WHERE id = ?').get(company_id) as
    | { id: string; trade_name: string; max_users: number }
    | undefined;
  if (!company) {
    res.status(404).json({ error: 'Empresa não encontrada.' });
    return;
  }

  const existingUser = db.prepare('SELECT id FROM users WHERE lower(username) = ?').get(username);
  if (existingUser) {
    res.status(409).json({ error: `O usuário "${username}" já existe.` });
    return;
  }

  const permissions: UserPermissions = req.body?.permissions
    ? { ...FULL_PERMISSIONS, ...req.body.permissions }
    : role === 'owner' || role === 'manager'
      ? { ...FULL_PERMISSIONS }
      : {
          pos: true,
          products: false,
          inventory: false,
          customers: true,
          suppliers: false,
          employees: false,
          cash_register: true,
          reports: false,
          settings: false,
        };

  const id = `usr_${crypto.randomUUID().slice(0, 10)}`;
  const now = new Date().toISOString();
  const { hash, salt } = hashPassword(generatedPassword);

  db.prepare(
    `INSERT INTO users (id, company_id, name, username, password_hash, password_salt, role, permissions_json, active, last_login_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?)`
  ).run(id, company_id, name, username, hash, salt, role, JSON.stringify(permissions), now);

  logAudit(
    company_id,
    req.auth?.email || 'Master',
    'master',
    'Usuário Criado pelo Master',
    `Usuário @${username} criado para ${company.trade_name}.`
  );

  const created = db
    .prepare('SELECT u.*, c.trade_name as company_name FROM users u JOIN companies c ON u.company_id = c.id WHERE u.id = ?')
    .get(id) as Record<string, unknown>;

  res.status(201).json({
    user: mapUserRow(created),
    generatedPassword,
  });
});

masterRouter.patch('/users/:id', (req: AuthenticatedRequest, res) => {
  const { id } = req.params;
  const existingRow = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existingRow) {
    res.status(404).json({ error: 'Usuário não encontrado.' });
    return;
  }

  const current = mapUserRow(existingRow);
  const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : current.name;
  const role = (req.body?.role as UserRole) || current.role;
  const active = req.body?.active !== undefined ? Boolean(req.body.active) : current.active;
  const permissions = req.body?.permissions ? { ...current.permissions, ...req.body.permissions } : current.permissions;

  let newPasswordPlain: string | undefined;
  if (req.body?.resetPassword === true || (typeof req.body?.password === 'string' && req.body.password.trim())) {
    const passwordToHash =
      typeof req.body?.password === 'string' && req.body.password.trim()
        ? req.body.password.trim()
        : generateReadablePassword(10);
    newPasswordPlain = passwordToHash;
    const { hash, salt } = hashPassword(passwordToHash);
    db.prepare(
      `UPDATE users SET name = ?, role = ?, active = ?, permissions_json = ?, password_hash = ?, password_salt = ? WHERE id = ?`
    ).run(name, role, active ? 1 : 0, JSON.stringify(permissions), hash, salt, id);
  } else {
    db.prepare(`UPDATE users SET name = ?, role = ?, active = ?, permissions_json = ? WHERE id = ?`).run(
      name,
      role,
      active ? 1 : 0,
      JSON.stringify(permissions),
      id
    );
  }

  logAudit(
    current.company_id,
    req.auth?.email || 'Master',
    'master',
    'Usuário Atualizado pelo Master',
    `Usuário @${current.username} (${active ? 'ativo' : 'inativo'}) atualizado${newPasswordPlain ? ' com nova senha' : ''}.`
  );

  const updated = db
    .prepare('SELECT u.*, c.trade_name as company_name FROM users u JOIN companies c ON u.company_id = c.id WHERE u.id = ?')
    .get(id) as Record<string, unknown>;

  res.json({
    user: mapUserRow(updated),
    ...(newPasswordPlain ? { generatedPassword: newPasswordPlain } : {}),
  });
});

masterRouter.get('/audit-logs', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT a.*, c.trade_name as company_name
       FROM audit_logs a
       LEFT JOIN companies c ON a.company_id = c.id
       ORDER BY a.created_at DESC
       LIMIT 60`
    )
    .all();
  res.json(rows);
});
