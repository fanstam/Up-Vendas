import crypto from 'crypto';
import { type NextFunction, type Response, Router } from 'express';
import type { BusinessSegment, Company, CompanyUser, UserPermissions, UserRole } from '../../src/types/pos';
import { type AuthenticatedRequest, generateReadablePassword, hashPassword, requireAuth } from '../auth';
import { FULL_PERMISSIONS, db, logAudit, mapCompanyRow, mapUserRow } from '../db';

export const companyRouter = Router();

interface ScopedRequest extends AuthenticatedRequest {
  company?: Company;
  companyUser?: CompanyUser;
}

function requireCompanyScope(req: ScopedRequest, res: Response, next: NextFunction): void {
  if (!req.auth || req.auth.mode !== 'company' || !req.auth.companyId || !req.auth.userId) {
    res.status(403).json({ error: 'Acesso restrito ao ambiente de empresa.' });
    return;
  }

  const companyRow = db
    .prepare(
      `SELECT c.*, p.name as plan_name
       FROM companies c LEFT JOIN plans p ON c.plan_id = p.id WHERE c.id = ?`
    )
    .get(req.auth.companyId) as Record<string, unknown> | undefined;

  const userRow = db
    .prepare('SELECT * FROM users WHERE id = ? AND company_id = ?')
    .get(req.auth.userId, req.auth.companyId) as Record<string, unknown> | undefined;

  if (!companyRow || !userRow) {
    res.status(401).json({ error: 'Empresa ou usuário não localizado.' });
    return;
  }

  if (!req.auth.impersonating) {
    if (companyRow.status !== 'active') {
      res.status(403).json({ error: 'Empresa suspensa ou bloqueada.' });
      return;
    }
    if (!userRow.active) {
      res.status(403).json({ error: 'Usuário desativado.' });
      return;
    }
  }

  req.company = mapCompanyRow(companyRow);
  req.companyUser = mapUserRow(userRow);
  next();
}

function requirePerm(perm: keyof UserPermissions) {
  return (req: ScopedRequest, res: Response, next: NextFunction): void => {
    if (req.auth?.impersonating || req.companyUser?.role === 'owner' || req.companyUser?.permissions[perm]) {
      next();
      return;
    }
    res.status(403).json({ error: 'Você não possui permissão para acessar este módulo.' });
  };
}

companyRouter.use(requireAuth, requireCompanyScope);

companyRouter.get('/dashboard', (req: ScopedRequest, res) => {
  const companyId = req.company!.id;
  const todayPrefix = new Date().toISOString().slice(0, 10);

  const todayStats = db
    .prepare(
      `SELECT COUNT(*) as count, COALESCE(SUM(total), 0) as revenue
       FROM sales WHERE company_id = ? AND status = 'completed' AND substr(created_at, 1, 10) = ?`
    )
    .get(companyId, todayPrefix) as { count: number; revenue: number };

  const totalStats = db
    .prepare(
      `SELECT COUNT(*) as count, COALESCE(SUM(total), 0) as revenue
       FROM sales WHERE company_id = ? AND status = 'completed'`
    )
    .get(companyId) as { count: number; revenue: number };

  const lowStockProducts = db
    .prepare(
      `SELECT id, name, sku, stock_qty, min_stock, unit
       FROM products
       WHERE company_id = ? AND item_type = 'product' AND active = 1 AND stock_qty <= min_stock
       ORDER BY (stock_qty - min_stock) ASC
       LIMIT 8`
    )
    .all(companyId);

  const activeRegister = db
    .prepare("SELECT * FROM cash_registers WHERE company_id = ? AND status = 'open' ORDER BY opened_at DESC LIMIT 1")
    .get(companyId);

  const revenueByDay = db
    .prepare(
      `SELECT substr(created_at, 1, 10) as date, COUNT(*) as sales_count, COALESCE(SUM(total), 0) as revenue
       FROM sales
       WHERE company_id = ? AND status = 'completed'
       GROUP BY substr(created_at, 1, 10)
       ORDER BY date DESC
       LIMIT 14`
    )
    .all(companyId) as Array<{ date: string; sales_count: number; revenue: number }>;

  const paymentBreakdown = db
    .prepare(
      `SELECT payment_method, COUNT(*) as count, COALESCE(SUM(total), 0) as total
       FROM sales
       WHERE company_id = ? AND status = 'completed'
       GROUP BY payment_method
       ORDER BY total DESC`
    )
    .all(companyId);

  const topProducts = db
    .prepare(
      `SELECT si.product_name, SUM(si.quantity) as qty_sold, SUM(si.total_price) as revenue
       FROM sale_items si
       JOIN sales s ON si.sale_id = s.id
       WHERE si.company_id = ? AND s.status = 'completed'
       GROUP BY si.product_name
       ORDER BY revenue DESC
       LIMIT 6`
    )
    .all(companyId);

  const recentSales = db
    .prepare(
      `SELECT id, sale_number, user_name, customer_name, total, payment_method, status, created_at
       FROM sales WHERE company_id = ? ORDER BY created_at DESC LIMIT 8`
    )
    .all(companyId);

  const counts = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM products WHERE company_id = ? AND active = 1) as products_count,
        (SELECT COUNT(*) FROM customers WHERE company_id = ?) as customers_count`
    )
    .get(companyId, companyId) as { products_count: number; customers_count: number };

  const avgTicket = totalStats.count > 0 ? totalStats.revenue / totalStats.count : 0;

  res.json({
    kpis: {
      todayRevenue: Number(todayStats.revenue || 0),
      todaySalesCount: Number(todayStats.count || 0),
      totalRevenue: Number(totalStats.revenue || 0),
      totalSalesCount: Number(totalStats.count || 0),
      avgTicket: Number(avgTicket.toFixed(2)),
      lowStockCount: lowStockProducts.length,
      productsCount: Number(counts.products_count || 0),
      customersCount: Number(counts.customers_count || 0),
    },
    activeRegister: activeRegister || null,
    lowStockProducts,
    revenueByDay: revenueByDay.reverse(),
    paymentBreakdown,
    topProducts,
    recentSales,
  });
});

// Categories
companyRouter.get('/categories', (req: ScopedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM categories WHERE company_id = ? ORDER BY name ASC')
    .all(req.company!.id);
  res.json(rows);
});

companyRouter.post('/categories', requirePerm('products'), (req: ScopedRequest, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const type = req.body?.type === 'service' ? 'service' : 'product';
  const color = typeof req.body?.color === 'string' ? req.body.color : '#0f766e';
  if (!name) {
    res.status(400).json({ error: 'Informe o nome da categoria.' });
    return;
  }
  const id = `cat_${crypto.randomUUID().slice(0, 10)}`;
  db.prepare('INSERT INTO categories (id, company_id, name, type, color) VALUES (?, ?, ?, ?, ?)').run(
    id,
    req.company!.id,
    name,
    type,
    color
  );
  res.status(201).json({ id, company_id: req.company!.id, name, type, color });
});

companyRouter.delete('/categories/:id', requirePerm('products'), (req: ScopedRequest, res) => {
  db.prepare('DELETE FROM categories WHERE id = ? AND company_id = ?').run(req.params.id, req.company!.id);
  res.json({ deleted: true });
});

// Products & Services
companyRouter.get('/products', (req: ScopedRequest, res) => {
  const rows = db
    .prepare(
      `SELECT p.*, c.name as category_name
       FROM products p
       LEFT JOIN categories c ON p.category_id = c.id
       WHERE p.company_id = ?
       ORDER BY p.name ASC`
    )
    .all(req.company!.id) as Record<string, unknown>[];

  res.json(
    rows.map((r) => {
      let attributes = {};
      try {
        attributes = JSON.parse(String(r.attributes_json || '{}'));
      } catch {}
      return {
        ...r,
        active: Boolean(r.active),
        attributes,
      };
    })
  );
});

companyRouter.post('/products', requirePerm('products'), (req: ScopedRequest, res) => {
  const company = req.company!;
  const countRow = db.prepare('SELECT COUNT(*) as c FROM products WHERE company_id = ?').get(company.id) as { c: number };
  if (countRow.c >= company.max_products) {
    res.status(403).json({
      error: `Limite do plano atingido (${company.max_products} produtos/serviços). Solicite upgrade ao Administrador Master.`,
    });
    return;
  }

  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name) {
    res.status(400).json({ error: 'Informe o nome do produto ou serviço.' });
    return;
  }

  const id = `prd_${crypto.randomUUID().slice(0, 10)}`;
  const category_id = typeof req.body?.category_id === 'string' && req.body.category_id ? req.body.category_id : null;
  const sku = typeof req.body?.sku === 'string' ? req.body.sku.trim() : `SKU-${Date.now().toString().slice(-5)}`;
  const barcode = typeof req.body?.barcode === 'string' ? req.body.barcode.trim() : '';
  const item_type = req.body?.item_type === 'service' ? 'service' : 'product';
  const unit = typeof req.body?.unit === 'string' && req.body.unit.trim() ? req.body.unit.trim().toUpperCase() : item_type === 'service' ? 'SRV' : 'UN';
  const cost_price = Math.max(0, Number(req.body?.cost_price || 0));
  const sale_price = Math.max(0, Number(req.body?.sale_price || 0));
  const stock_qty = item_type === 'service' ? 0 : Math.max(0, Number(req.body?.stock_qty || 0));
  const min_stock = item_type === 'service' ? 0 : Math.max(0, Number(req.body?.min_stock || 5));
  const attributes = req.body?.attributes && typeof req.body.attributes === 'object' ? req.body.attributes : {};
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO products (id, company_id, category_id, sku, barcode, name, item_type, unit, cost_price, sale_price, stock_qty, min_stock, attributes_json, active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
  ).run(
    id,
    company.id,
    category_id,
    sku,
    barcode,
    name,
    item_type,
    unit,
    cost_price,
    sale_price,
    stock_qty,
    min_stock,
    JSON.stringify(attributes),
    now
  );

  if (item_type === 'product' && stock_qty > 0) {
    db.prepare(
      `INSERT INTO stock_movements (id, company_id, product_id, user_id, user_name, type, quantity, previous_qty, new_qty, reason, created_at)
       VALUES (?, ?, ?, ?, ?, 'entry', ?, 0, ?, 'Estoque inicial no cadastro', ?)`
    ).run(`mov_${crypto.randomUUID().slice(0, 10)}`, company.id, id, req.companyUser!.id, req.companyUser!.name, stock_qty, stock_qty, now);
  }

  const row = db
    .prepare('SELECT p.*, c.name as category_name FROM products p LEFT JOIN categories c ON p.category_id = c.id WHERE p.id = ?')
    .get(id) as Record<string, unknown>;
  res.status(201).json({ ...row, active: Boolean(row.active), attributes });
});

companyRouter.patch('/products/:id', requirePerm('products'), (req: ScopedRequest, res) => {
  const companyId = req.company!.id;
  const existing = db.prepare('SELECT * FROM products WHERE id = ? AND company_id = ?').get(req.params.id, companyId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Item não encontrado.' });
    return;
  }

  let currentAttrs = {};
  try {
    currentAttrs = JSON.parse(String(existing.attributes_json || '{}'));
  } catch {}

  const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : String(existing.name);
  const category_id = req.body?.category_id !== undefined ? req.body.category_id || null : existing.category_id;
  const sku = typeof req.body?.sku === 'string' ? req.body.sku.trim() : String(existing.sku);
  const barcode = typeof req.body?.barcode === 'string' ? req.body.barcode.trim() : String(existing.barcode);
  const item_type = req.body?.item_type === 'service' || req.body?.item_type === 'product' ? req.body.item_type : String(existing.item_type);
  const unit = typeof req.body?.unit === 'string' && req.body.unit.trim() ? req.body.unit.trim().toUpperCase() : String(existing.unit);
  const cost_price = req.body?.cost_price !== undefined ? Math.max(0, Number(req.body.cost_price)) : Number(existing.cost_price);
  const sale_price = req.body?.sale_price !== undefined ? Math.max(0, Number(req.body.sale_price)) : Number(existing.sale_price);
  const min_stock = req.body?.min_stock !== undefined ? Math.max(0, Number(req.body.min_stock)) : Number(existing.min_stock);
  const active = req.body?.active !== undefined ? (req.body.active ? 1 : 0) : Number(existing.active);
  const attributes = req.body?.attributes ? { ...currentAttrs, ...req.body.attributes } : currentAttrs;

  db.prepare(
    `UPDATE products
     SET name = ?, category_id = ?, sku = ?, barcode = ?, item_type = ?, unit = ?, cost_price = ?, sale_price = ?, min_stock = ?, active = ?, attributes_json = ?
     WHERE id = ? AND company_id = ?`
  ).run(
    name,
    category_id,
    sku,
    barcode,
    item_type,
    unit,
    cost_price,
    sale_price,
    min_stock,
    active,
    JSON.stringify(attributes),
    req.params.id,
    companyId
  );

  const row = db
    .prepare('SELECT p.*, c.name as category_name FROM products p LEFT JOIN categories c ON p.category_id = c.id WHERE p.id = ?')
    .get(req.params.id) as Record<string, unknown>;
  res.json({ ...row, active: Boolean(row.active), attributes });
});

companyRouter.delete('/products/:id', requirePerm('products'), (req: ScopedRequest, res) => {
  db.prepare('DELETE FROM products WHERE id = ? AND company_id = ?').run(req.params.id, req.company!.id);
  res.json({ deleted: true });
});

// Inventory Movements
companyRouter.get('/inventory/movements', requirePerm('inventory'), (req: ScopedRequest, res) => {
  const rows = db
    .prepare(
      `SELECT m.*, p.name as product_name, p.unit as product_unit
       FROM stock_movements m
       LEFT JOIN products p ON m.product_id = p.id
       WHERE m.company_id = ?
       ORDER BY m.created_at DESC
       LIMIT 100`
    )
    .all(req.company!.id);
  res.json(rows);
});

companyRouter.post('/inventory/movements', requirePerm('inventory'), (req: ScopedRequest, res) => {
  const companyId = req.company!.id;
  const product_id = typeof req.body?.product_id === 'string' ? req.body.product_id : '';
  const type = req.body?.type as 'entry' | 'exit' | 'adjustment';
  const quantity = Number(req.body?.quantity || 0);
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';

  if (!product_id || !['entry', 'exit', 'adjustment'].includes(type) || Number.isNaN(quantity) || quantity < 0) {
    res.status(400).json({ error: 'Informe produto, tipo de movimentação e quantidade válida.' });
    return;
  }

  const product = db
    .prepare('SELECT id, name, stock_qty, item_type FROM products WHERE id = ? AND company_id = ?')
    .get(product_id, companyId) as { id: string; name: string; stock_qty: number; item_type: string } | undefined;

  if (!product) {
    res.status(404).json({ error: 'Produto não encontrado nesta empresa.' });
    return;
  }
  if (product.item_type === 'service') {
    res.status(400).json({ error: 'Serviços não possuem controle de estoque físico.' });
    return;
  }

  const previous_qty = Number(product.stock_qty);
  let new_qty = previous_qty;
  if (type === 'entry') {
    new_qty = Number((previous_qty + quantity).toFixed(3));
  } else if (type === 'exit') {
    new_qty = Math.max(0, Number((previous_qty - quantity).toFixed(3)));
  } else {
    new_qty = Number(quantity.toFixed(3));
  }

  const movId = `mov_${crypto.randomUUID().slice(0, 10)}`;
  const now = new Date().toISOString();

  const tx = db.transaction(() => {
    db.prepare('UPDATE products SET stock_qty = ? WHERE id = ? AND company_id = ?').run(new_qty, product.id, companyId);
    db.prepare(
      `INSERT INTO stock_movements (id, company_id, product_id, user_id, user_name, type, quantity, previous_qty, new_qty, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      movId,
      companyId,
      product.id,
      req.companyUser!.id,
      req.companyUser!.name,
      type,
      quantity,
      previous_qty,
      new_qty,
      reason || (type === 'entry' ? 'Entrada manual' : type === 'exit' ? 'Baixa manual' : 'Ajuste de inventário'),
      now
    );
  });

  tx();

  const created = db
    .prepare(
      `SELECT m.*, p.name as product_name, p.unit as product_unit
       FROM stock_movements m LEFT JOIN products p ON m.product_id = p.id WHERE m.id = ?`
    )
    .get(movId);
  res.status(201).json(created);
});

// Customers
companyRouter.get('/customers', (req: ScopedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM customers WHERE company_id = ? ORDER BY name ASC')
    .all(req.company!.id);
  res.json(rows);
});

companyRouter.post('/customers', requirePerm('customers'), (req: ScopedRequest, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name) {
    res.status(400).json({ error: 'Informe o nome do cliente.' });
    return;
  }
  const id = `cst_${crypto.randomUUID().slice(0, 10)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO customers (id, company_id, name, document, phone, email, address, notes, total_spent, visits_count, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`
  ).run(
    id,
    req.company!.id,
    name,
    String(req.body?.document || '').trim(),
    String(req.body?.phone || '').trim(),
    String(req.body?.email || '').trim(),
    String(req.body?.address || '').trim(),
    String(req.body?.notes || '').trim(),
    now
  );
  res.status(201).json(db.prepare('SELECT * FROM customers WHERE id = ?').get(id));
});

companyRouter.patch('/customers/:id', requirePerm('customers'), (req: ScopedRequest, res) => {
  const existing = db
    .prepare('SELECT * FROM customers WHERE id = ? AND company_id = ?')
    .get(req.params.id, req.company!.id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Cliente não encontrado.' });
    return;
  }
  db.prepare(
    `UPDATE customers SET name = ?, document = ?, phone = ?, email = ?, address = ?, notes = ? WHERE id = ? AND company_id = ?`
  ).run(
    typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : String(existing.name),
    req.body?.document !== undefined ? String(req.body.document).trim() : String(existing.document),
    req.body?.phone !== undefined ? String(req.body.phone).trim() : String(existing.phone),
    req.body?.email !== undefined ? String(req.body.email).trim() : String(existing.email),
    req.body?.address !== undefined ? String(req.body.address).trim() : String(existing.address),
    req.body?.notes !== undefined ? String(req.body.notes).trim() : String(existing.notes),
    req.params.id,
    req.company!.id
  );
  res.json(db.prepare('SELECT * FROM customers WHERE id = ?').get(req.params.id));
});

companyRouter.delete('/customers/:id', requirePerm('customers'), (req: ScopedRequest, res) => {
  db.prepare('DELETE FROM customers WHERE id = ? AND company_id = ?').run(req.params.id, req.company!.id);
  res.json({ deleted: true });
});

// Suppliers
companyRouter.get('/suppliers', requirePerm('suppliers'), (req: ScopedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM suppliers WHERE company_id = ? ORDER BY name ASC')
    .all(req.company!.id);
  res.json(rows);
});

companyRouter.post('/suppliers', requirePerm('suppliers'), (req: ScopedRequest, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name) {
    res.status(400).json({ error: 'Informe a razão social ou nome do fornecedor.' });
    return;
  }
  const id = `sup_${crypto.randomUUID().slice(0, 10)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO suppliers (id, company_id, name, document, contact_name, phone, email, category, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    req.company!.id,
    name,
    String(req.body?.document || '').trim(),
    String(req.body?.contact_name || '').trim(),
    String(req.body?.phone || '').trim(),
    String(req.body?.email || '').trim(),
    String(req.body?.category || '').trim(),
    String(req.body?.notes || '').trim(),
    now
  );
  res.status(201).json(db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id));
});

companyRouter.patch('/suppliers/:id', requirePerm('suppliers'), (req: ScopedRequest, res) => {
  const existing = db
    .prepare('SELECT * FROM suppliers WHERE id = ? AND company_id = ?')
    .get(req.params.id, req.company!.id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Fornecedor não encontrado.' });
    return;
  }
  db.prepare(
    `UPDATE suppliers SET name = ?, document = ?, contact_name = ?, phone = ?, email = ?, category = ?, notes = ? WHERE id = ? AND company_id = ?`
  ).run(
    typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : String(existing.name),
    req.body?.document !== undefined ? String(req.body.document).trim() : String(existing.document),
    req.body?.contact_name !== undefined ? String(req.body.contact_name).trim() : String(existing.contact_name),
    req.body?.phone !== undefined ? String(req.body.phone).trim() : String(existing.phone),
    req.body?.email !== undefined ? String(req.body.email).trim() : String(existing.email),
    req.body?.category !== undefined ? String(req.body.category).trim() : String(existing.category),
    req.body?.notes !== undefined ? String(req.body.notes).trim() : String(existing.notes),
    req.params.id,
    req.company!.id
  );
  res.json(db.prepare('SELECT * FROM suppliers WHERE id = ?').get(req.params.id));
});

companyRouter.delete('/suppliers/:id', requirePerm('suppliers'), (req: ScopedRequest, res) => {
  db.prepare('DELETE FROM suppliers WHERE id = ? AND company_id = ?').run(req.params.id, req.company!.id);
  res.json({ deleted: true });
});

// Employees
companyRouter.get('/employees', requirePerm('employees'), (req: ScopedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM users WHERE company_id = ? ORDER BY created_at ASC')
    .all(req.company!.id) as Record<string, unknown>[];
  res.json(rows.map(mapUserRow));
});

companyRouter.post('/employees', requirePerm('employees'), (req: ScopedRequest, res) => {
  const company = req.company!;
  const countRow = db.prepare('SELECT COUNT(*) as c FROM users WHERE company_id = ?').get(company.id) as { c: number };
  if (countRow.c >= company.max_users) {
    res.status(403).json({
      error: `Limite de usuários do plano atingido (${company.max_users} usuários). Contate o Administrador Master.`,
    });
    return;
  }

  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
  const requestedRole = typeof req.body?.role === 'string' ? req.body.role.trim() : 'cashier';
  const canAssignOwner = Boolean(req.auth?.impersonating) || req.companyUser?.role === 'owner';
  const allowedRoles: UserRole[] = canAssignOwner
    ? ['owner', 'manager', 'cashier', 'stockist']
    : ['manager', 'cashier', 'stockist'];
  const role: UserRole = allowedRoles.includes(requestedRole as UserRole)
    ? (requestedRole as UserRole)
    : 'cashier';
  const requestedPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
  const generatedPassword = requestedPassword || generateReadablePassword(10);

  if (!name || !username) {
    res.status(400).json({ error: 'Nome e usuário de acesso são obrigatórios.' });
    return;
  }

  if (db.prepare('SELECT id FROM users WHERE lower(username) = ?').get(username)) {
    res.status(409).json({ error: `O usuário "${username}" já está em uso.` });
    return;
  }

  const permissions: UserPermissions = req.body?.permissions
    ? { ...FULL_PERMISSIONS, ...req.body.permissions }
    : role === 'manager' || role === 'owner'
      ? { ...FULL_PERMISSIONS }
      : {
          pos: true,
          products: role === 'stockist',
          inventory: role === 'stockist',
          customers: true,
          suppliers: role === 'stockist',
          employees: false,
          cash_register: role === 'cashier',
          reports: false,
          settings: false,
        };

  const id = `usr_${crypto.randomUUID().slice(0, 10)}`;
  const now = new Date().toISOString();
  const { hash, salt } = hashPassword(generatedPassword);

  db.prepare(
    `INSERT INTO users (id, company_id, name, username, password_hash, password_salt, role, permissions_json, active, last_login_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?)`
  ).run(id, company.id, name, username, hash, salt, role, JSON.stringify(permissions), now);

  logAudit(company.id, req.companyUser!.name, req.companyUser!.role, 'Funcionário Adicionado', `Funcionário @${username} (${role}) cadastrado.`);

  const created = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>;
  res.status(201).json({
    user: mapUserRow(created),
    generatedPassword,
  });
});

companyRouter.patch('/employees/:id', requirePerm('employees'), (req: ScopedRequest, res) => {
  const companyId = req.company!.id;
  const existingRow = db.prepare('SELECT * FROM users WHERE id = ? AND company_id = ?').get(req.params.id, companyId) as
    | Record<string, unknown>
    | undefined;
  if (!existingRow) {
    res.status(404).json({ error: 'Funcionário não encontrado.' });
    return;
  }

  const current = mapUserRow(existingRow);
  const actorIsOwner = Boolean(req.auth?.impersonating) || req.companyUser?.role === 'owner';
  if (current.role === 'owner' && !actorIsOwner) {
    res.status(403).json({ error: 'Apenas o proprietário da empresa pode alterar o usuário proprietário.' });
    return;
  }

  const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : current.name;
  const requestedRole = typeof req.body?.role === 'string' ? req.body.role.trim() : current.role;
  const allowedRoles: UserRole[] = actorIsOwner
    ? ['owner', 'manager', 'cashier', 'stockist']
    : ['manager', 'cashier', 'stockist'];
  if (req.body?.role !== undefined && !allowedRoles.includes(requestedRole as UserRole)) {
    res.status(403).json({ error: 'Você não possui permissão para atribuir este perfil.' });
    return;
  }
  const role: UserRole = allowedRoles.includes(requestedRole as UserRole)
    ? (requestedRole as UserRole)
    : current.role;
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
      `UPDATE users SET name = ?, role = ?, active = ?, permissions_json = ?, password_hash = ?, password_salt = ? WHERE id = ? AND company_id = ?`
    ).run(name, role, active ? 1 : 0, JSON.stringify(permissions), hash, salt, req.params.id, companyId);
  } else {
    db.prepare(`UPDATE users SET name = ?, role = ?, active = ?, permissions_json = ? WHERE id = ? AND company_id = ?`).run(
      name,
      role,
      active ? 1 : 0,
      JSON.stringify(permissions),
      req.params.id,
      companyId
    );
  }

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id) as Record<string, unknown>;
  res.json({
    user: mapUserRow(updated),
    ...(newPasswordPlain ? { generatedPassword: newPasswordPlain } : {}),
  });
});

companyRouter.delete('/employees/:id', requirePerm('employees'), (req: ScopedRequest, res) => {
  if (req.params.id === req.companyUser!.id) {
    res.status(400).json({ error: 'Não é possível excluir o usuário logado no momento.' });
    return;
  }
  const targetRow = db
    .prepare('SELECT role FROM users WHERE id = ? AND company_id = ?')
    .get(req.params.id, req.company!.id) as { role?: string } | undefined;
  if (targetRow?.role === 'owner' && !req.auth?.impersonating && req.companyUser?.role !== 'owner') {
    res.status(403).json({ error: 'Não é permitido excluir o usuário proprietário.' });
    return;
  }
  db.prepare('DELETE FROM users WHERE id = ? AND company_id = ?').run(req.params.id, req.company!.id);
  res.json({ deleted: true });
});

// Cash Register
companyRouter.get('/cash-register/current', (req: ScopedRequest, res) => {
  const companyId = req.company!.id;
  const openRegister = db
    .prepare("SELECT * FROM cash_registers WHERE company_id = ? AND status = 'open' ORDER BY opened_at DESC LIMIT 1")
    .get(companyId) as Record<string, unknown> | undefined;

  if (!openRegister) {
    res.json({ register: null, movements: [] });
    return;
  }

  const movements = db
    .prepare('SELECT * FROM cash_movements WHERE register_id = ? AND company_id = ? ORDER BY created_at DESC')
    .all(String(openRegister.id), companyId);

  res.json({ register: openRegister, movements });
});

companyRouter.get('/cash-register/history', requirePerm('cash_register'), (req: ScopedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM cash_registers WHERE company_id = ? ORDER BY opened_at DESC LIMIT 30')
    .all(req.company!.id);
  res.json(rows);
});

companyRouter.post('/cash-register/open', requirePerm('cash_register'), (req: ScopedRequest, res) => {
  const companyId = req.company!.id;
  const existingOpen = db
    .prepare("SELECT id FROM cash_registers WHERE company_id = ? AND status = 'open'")
    .get(companyId);
  if (existingOpen) {
    res.status(409).json({ error: 'Já existe um caixa aberto para esta empresa.' });
    return;
  }

  const opening_amount = Math.max(0, Number(req.body?.opening_amount || 0));
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
  const id = `reg_${crypto.randomUUID().slice(0, 10)}`;
  const now = new Date().toISOString();

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO cash_registers (id, company_id, user_id, user_name, status, opening_amount, closing_amount, expected_amount, total_sales_cash, total_sales_card, total_sales_pix, total_bleeds, total_supplies, notes, opened_at, closed_at)
       VALUES (?, ?, ?, ?, 'open', ?, NULL, ?, 0, 0, 0, 0, 0, ?, ?, NULL)`
    ).run(id, companyId, req.companyUser!.id, req.companyUser!.name, opening_amount, opening_amount, notes, now);

    db.prepare(
      `INSERT INTO cash_movements (id, company_id, register_id, user_id, user_name, type, amount, description, created_at)
       VALUES (?, ?, ?, ?, ?, 'opening', ?, ?, ?)`
    ).run(
      `cmv_${crypto.randomUUID().slice(0, 10)}`,
      companyId,
      id,
      req.companyUser!.id,
      req.companyUser!.name,
      opening_amount,
      'Abertura de caixa (Fundo de troco)',
      now
    );
  });

  tx();
  logAudit(companyId, req.companyUser!.name, req.companyUser!.role, 'Abertura de Caixa', `Caixa aberto com fundo de R$ ${opening_amount.toFixed(2)}.`);

  const register = db.prepare('SELECT * FROM cash_registers WHERE id = ?').get(id);
  const movements = db.prepare('SELECT * FROM cash_movements WHERE register_id = ? ORDER BY created_at DESC').all(id);
  res.status(201).json({ register, movements });
});

companyRouter.post('/cash-register/movement', requirePerm('cash_register'), (req: ScopedRequest, res) => {
  const companyId = req.company!.id;
  const openRegister = db
    .prepare("SELECT * FROM cash_registers WHERE company_id = ? AND status = 'open' ORDER BY opened_at DESC LIMIT 1")
    .get(companyId) as Record<string, unknown> | undefined;

  if (!openRegister) {
    res.status(400).json({ error: 'Abra um caixa antes de registrar sangria ou suprimento.' });
    return;
  }

  const type = req.body?.type === 'supply' ? 'supply' : req.body?.type === 'bleed' ? 'bleed' : null;
  const amount = Number(req.body?.amount || 0);
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';

  if (!type || Number.isNaN(amount) || amount <= 0) {
    res.status(400).json({ error: 'Informe o tipo (sangria/suprimento) e um valor positivo.' });
    return;
  }

  const regId = String(openRegister.id);
  const newExpected =
    type === 'supply'
      ? Number(openRegister.expected_amount) + amount
      : Math.max(0, Number(openRegister.expected_amount) - amount);
  const now = new Date().toISOString();

  const tx = db.transaction(() => {
    if (type === 'supply') {
      db.prepare('UPDATE cash_registers SET total_supplies = total_supplies + ?, expected_amount = ? WHERE id = ?').run(
        amount,
        newExpected,
        regId
      );
    } else {
      db.prepare('UPDATE cash_registers SET total_bleeds = total_bleeds + ?, expected_amount = ? WHERE id = ?').run(
        amount,
        newExpected,
        regId
      );
    }

    db.prepare(
      `INSERT INTO cash_movements (id, company_id, register_id, user_id, user_name, type, amount, description, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `cmv_${crypto.randomUUID().slice(0, 10)}`,
      companyId,
      regId,
      req.companyUser!.id,
      req.companyUser!.name,
      type,
      amount,
      description || (type === 'supply' ? 'Suprimento de caixa' : 'Sangria / Retirada'),
      now
    );
  });

  tx();
  logAudit(
    companyId,
    req.companyUser!.name,
    req.companyUser!.role,
    type === 'supply' ? 'Suprimento de Caixa' : 'Sangria de Caixa',
    `${type === 'supply' ? '+' : '-'} R$ ${amount.toFixed(2)} · ${description || 'Sem observação'}`
  );

  const register = db.prepare('SELECT * FROM cash_registers WHERE id = ?').get(regId);
  const movements = db.prepare('SELECT * FROM cash_movements WHERE register_id = ? ORDER BY created_at DESC').all(regId);
  res.json({ register, movements });
});

companyRouter.post('/cash-register/close', requirePerm('cash_register'), (req: ScopedRequest, res) => {
  const companyId = req.company!.id;
  const openRegister = db
    .prepare("SELECT * FROM cash_registers WHERE company_id = ? AND status = 'open' ORDER BY opened_at DESC LIMIT 1")
    .get(companyId) as Record<string, unknown> | undefined;

  if (!openRegister) {
    res.status(400).json({ error: 'Não há caixa aberto no momento.' });
    return;
  }

  const closing_amount = Math.max(0, Number(req.body?.closing_amount ?? openRegister.expected_amount));
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
  const now = new Date().toISOString();
  const regId = String(openRegister.id);

  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE cash_registers SET status = 'closed', closing_amount = ?, notes = ?, closed_at = ? WHERE id = ? AND company_id = ?`
    ).run(closing_amount, notes || String(openRegister.notes || ''), now, regId, companyId);

    db.prepare(
      `INSERT INTO cash_movements (id, company_id, register_id, user_id, user_name, type, amount, description, created_at)
       VALUES (?, ?, ?, ?, ?, 'closing', ?, ?, ?)`
    ).run(
      `cmv_${crypto.randomUUID().slice(0, 10)}`,
      companyId,
      regId,
      req.companyUser!.id,
      req.companyUser!.name,
      closing_amount,
      `Fechamento de caixa · Conferido R$ ${closing_amount.toFixed(2)}`,
      now
    );
  });

  tx();
  logAudit(
    companyId,
    req.companyUser!.name,
    req.companyUser!.role,
    'Fechamento de Caixa',
    `Caixa fechado. Esperado R$ ${Number(openRegister.expected_amount).toFixed(2)} / Informado R$ ${closing_amount.toFixed(2)}.`
  );

  const register = db.prepare('SELECT * FROM cash_registers WHERE id = ? AND company_id = ?').get(regId, companyId);
  const movements = db
    .prepare('SELECT * FROM cash_movements WHERE register_id = ? AND company_id = ? ORDER BY created_at ASC')
    .all(regId, companyId);
  const salesStats = db
    .prepare(
      `SELECT
         COUNT(CASE WHEN status = 'completed' THEN 1 END) as completed_count,
         COALESCE(SUM(CASE WHEN status = 'completed' THEN total ELSE 0 END), 0) as completed_total,
         COUNT(CASE WHEN status = 'cancelled' THEN 1 END) as cancelled_count
       FROM sales WHERE register_id = ? AND company_id = ?`
    )
    .get(regId, companyId) as { completed_count: number; completed_total: number; cancelled_count: number };

  res.json({
    closed: true,
    register,
    movements,
    salesSummary: {
      count: Number(salesStats?.completed_count || 0),
      total_amount: Number(salesStats?.completed_total || 0),
      cancelled_count: Number(salesStats?.cancelled_count || 0),
    },
  });
});

companyRouter.get('/cash-register/:id/report', requirePerm('cash_register'), (req: ScopedRequest, res) => {
  const companyId = req.company!.id;
  const regId = String(req.params.id);
  const register = db
    .prepare('SELECT * FROM cash_registers WHERE id = ? AND company_id = ?')
    .get(regId, companyId);

  if (!register) {
    res.status(404).json({ error: 'Turno de caixa não encontrado.' });
    return;
  }

  const movements = db
    .prepare('SELECT * FROM cash_movements WHERE register_id = ? AND company_id = ? ORDER BY created_at ASC')
    .all(regId, companyId);

  const salesStats = db
    .prepare(
      `SELECT
         COUNT(CASE WHEN status = 'completed' THEN 1 END) as completed_count,
         COALESCE(SUM(CASE WHEN status = 'completed' THEN total ELSE 0 END), 0) as completed_total,
         COUNT(CASE WHEN status = 'cancelled' THEN 1 END) as cancelled_count
       FROM sales WHERE register_id = ? AND company_id = ?`
    )
    .get(regId, companyId) as { completed_count: number; completed_total: number; cancelled_count: number };

  res.json({
    register,
    movements,
    salesSummary: {
      count: Number(salesStats?.completed_count || 0),
      total_amount: Number(salesStats?.completed_total || 0),
      cancelled_count: Number(salesStats?.cancelled_count || 0),
    },
  });
});

// Sales & POS
companyRouter.get('/sales', (req: ScopedRequest, res) => {
  const companyId = req.company!.id;
  const sales = db
    .prepare('SELECT * FROM sales WHERE company_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(companyId) as Record<string, unknown>[];

  const getItems = db.prepare('SELECT * FROM sale_items WHERE sale_id = ? AND company_id = ?');

  res.json(
    sales.map((s) => {
      let payment_details = {};
      try {
        payment_details = JSON.parse(String(s.payment_details_json || '{}'));
      } catch {}
      return {
        ...s,
        payment_details,
        items: getItems.all(String(s.id), companyId),
      };
    })
  );
});

companyRouter.post('/sales', requirePerm('pos'), (req: ScopedRequest, res) => {
  const company = req.company!;
  const itemsInput = Array.isArray(req.body?.items) ? req.body.items : [];
  const payment_method = typeof req.body?.payment_method === 'string' && req.body.payment_method.trim()
    ? req.body.payment_method.trim()
    : 'Dinheiro';
  const rawDiscount = Number(req.body?.discount ?? 0);
  const discount = Number.isFinite(rawDiscount) && rawDiscount > 0 ? rawDiscount : 0;
  const customer_id = typeof req.body?.customer_id === 'string' && req.body.customer_id ? req.body.customer_id : null;
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
  const payment_details = req.body?.payment_details && typeof req.body.payment_details === 'object' ? req.body.payment_details : {};

  if (itemsInput.length === 0) {
    res.status(400).json({ error: 'Adicione ao menos um item ao carrinho para finalizar a venda.' });
    return;
  }

  const openRegister = db
    .prepare("SELECT * FROM cash_registers WHERE company_id = ? AND status = 'open' ORDER BY opened_at DESC LIMIT 1")
    .get(company.id) as Record<string, unknown> | undefined;

  if (company.niche_settings.require_open_register && !openRegister) {
    res.status(400).json({ error: 'É necessário abrir o caixa financeiro antes de registrar vendas.' });
    return;
  }

  let customerName: string | null = null;
  if (customer_id) {
    const cust = db
      .prepare('SELECT name FROM customers WHERE id = ? AND company_id = ?')
      .get(customer_id, company.id) as { name: string } | undefined;
    customerName = cust?.name || null;
  }

  const saleId = `sal_${crypto.randomUUID().slice(0, 10)}`;
  const now = new Date().toISOString();

  const maxNumRow = db
    .prepare('SELECT COALESCE(MAX(sale_number), 100) as max_num FROM sales WHERE company_id = ?')
    .get(company.id) as { max_num: number };
  const sale_number = Number(maxNumRow.max_num) + 1;

  let subtotal = 0;
  const resolvedItems: Array<{
    product_id: string | null;
    product_name: string;
    unit: string;
    quantity: number;
    unit_price: number;
    total_price: number;
    is_product: boolean;
    previous_qty: number;
  }> = [];

  for (const rawItem of itemsInput) {
    const qty = Number(rawItem?.quantity || 0);
    if (!Number.isFinite(qty) || qty <= 0) {
      res.status(400).json({ error: 'Quantidade inválida em um dos itens do carrinho.' });
      return;
    }

    if (rawItem?.product_id) {
      const prod = db
        .prepare('SELECT * FROM products WHERE id = ? AND company_id = ? AND active = 1')
        .get(String(rawItem.product_id), company.id) as Record<string, unknown> | undefined;
      if (!prod) {
        res.status(404).json({ error: 'Produto do carrinho não encontrado ou inativo.' });
        return;
      }
      // Authoritative catalog price from database (prevents client-side price tampering)
      const unitPrice = Math.max(0, Number(prod.sale_price || 0));
      const totalPrice = Number((unitPrice * qty).toFixed(2));
      subtotal += totalPrice;
      resolvedItems.push({
        product_id: String(prod.id),
        product_name: String(prod.name),
        unit: String(prod.unit),
        quantity: qty,
        unit_price: unitPrice,
        total_price: totalPrice,
        is_product: prod.item_type === 'product',
        previous_qty: Number(prod.stock_qty),
      });
    } else {
      const rawAvulsoPrice = Number(rawItem?.unit_price || 0);
      if (!Number.isFinite(rawAvulsoPrice) || rawAvulsoPrice < 0) {
        res.status(400).json({ error: 'Preço inválido em item avulso.' });
        return;
      }
      const unitPrice = Number(rawAvulsoPrice.toFixed(2));
      const productName = String(rawItem?.product_name || 'Item avulso').trim();
      const totalPrice = Number((unitPrice * qty).toFixed(2));
      subtotal += totalPrice;
      resolvedItems.push({
        product_id: null,
        product_name: productName,
        unit: String(rawItem?.unit || 'UN'),
        quantity: qty,
        unit_price: unitPrice,
        total_price: totalPrice,
        is_product: false,
        previous_qty: 0,
      });
    }
  }

  subtotal = Number(subtotal.toFixed(2));
  const finalDiscount = Math.min(subtotal, Number(discount.toFixed(2)));
  const total = Number((subtotal - finalDiscount).toFixed(2));

  let normalizedMixed: Array<{ method: string; amount: number }> = [];
  if (payment_method.toLowerCase() === 'valor misto') {
    const rawMixed = Array.isArray(payment_details?.mixed_payments) ? payment_details.mixed_payments : [];
    normalizedMixed = rawMixed
      .map((entry: { method?: unknown; amount?: unknown }) => ({
        method: typeof entry?.method === 'string' && entry.method.trim() ? entry.method.trim() : 'Dinheiro',
        amount: Number(Number(entry?.amount || 0).toFixed(2)),
      }))
      .filter((entry: { method: string; amount: number }) => !Number.isNaN(entry.amount) && entry.amount > 0);

    if (normalizedMixed.length === 0) {
      res.status(400).json({ error: 'Informe ao menos uma forma e valor para pagamento em Valor Misto.' });
      return;
    }

    const mixedSum = Number(normalizedMixed.reduce((acc, p) => acc + p.amount, 0).toFixed(2));
    if (Math.abs(mixedSum - total) > 0.02) {
      res.status(400).json({
        error: `A soma do Valor Misto (R$ ${mixedSum.toFixed(2)}) deve ser igual ao total da venda (R$ ${total.toFixed(2)}).`,
      });
      return;
    }
    payment_details.mixed_payments = normalizedMixed;
  }

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO sales (id, company_id, register_id, user_id, user_name, customer_id, customer_name, sale_number, subtotal, discount, total, payment_method, payment_details_json, status, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)`
    ).run(
      saleId,
      company.id,
      openRegister ? String(openRegister.id) : null,
      req.companyUser!.id,
      req.companyUser!.name,
      customer_id,
      customerName,
      sale_number,
      subtotal,
      finalDiscount,
      total,
      payment_method,
      JSON.stringify(payment_details),
      notes,
      now
    );

    const insertItem = db.prepare(
      `INSERT INTO sale_items (id, company_id, sale_id, product_id, product_name, unit, quantity, unit_price, total_price)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const item of resolvedItems) {
      insertItem.run(
        `si_${crypto.randomUUID().slice(0, 10)}`,
        company.id,
        saleId,
        item.product_id,
        item.product_name,
        item.unit,
        item.quantity,
        item.unit_price,
        item.total_price
      );

      if (item.product_id && item.is_product) {
        const newQty = Math.max(0, Number((item.previous_qty - item.quantity).toFixed(3)));
        db.prepare('UPDATE products SET stock_qty = ? WHERE id = ? AND company_id = ?').run(
          newQty,
          item.product_id,
          company.id
        );
        db.prepare(
          `INSERT INTO stock_movements (id, company_id, product_id, user_id, user_name, type, quantity, previous_qty, new_qty, reason, created_at)
           VALUES (?, ?, ?, ?, ?, 'sale', ?, ?, ?, ?, ?)`
        ).run(
          `mov_${crypto.randomUUID().slice(0, 10)}`,
          company.id,
          item.product_id,
          req.companyUser!.id,
          req.companyUser!.name,
          item.quantity,
          item.previous_qty,
          newQty,
          `Venda PDV #${sale_number}`,
          now
        );
      }
    }

    if (customer_id) {
      db.prepare('UPDATE customers SET total_spent = total_spent + ?, visits_count = visits_count + 1 WHERE id = ? AND company_id = ?').run(
        total,
        customer_id,
        company.id
      );
    }

    if (openRegister) {
      const regId = String(openRegister.id);
      const applyRegisterPart = (methodName: string, amountVal: number) => {
        const pmLower = methodName.toLowerCase();
        if (pmLower.includes('dinheiro')) {
          db.prepare(
            'UPDATE cash_registers SET total_sales_cash = total_sales_cash + ?, expected_amount = expected_amount + ? WHERE id = ?'
          ).run(amountVal, amountVal, regId);
        } else if (pmLower.includes('pix')) {
          db.prepare('UPDATE cash_registers SET total_sales_pix = total_sales_pix + ? WHERE id = ?').run(
            amountVal,
            regId
          );
        } else {
          db.prepare('UPDATE cash_registers SET total_sales_card = total_sales_card + ? WHERE id = ?').run(
            amountVal,
            regId
          );
        }
      };

      if (normalizedMixed.length > 0) {
        for (const part of normalizedMixed) {
          applyRegisterPart(part.method, part.amount);
        }
      } else {
        applyRegisterPart(payment_method, total);
      }

      const movementLabel =
        normalizedMixed.length > 0
          ? `Venda #${sale_number} (Valor Misto: ${normalizedMixed
              .map((p) => `${p.method} R$ ${p.amount.toFixed(2)}`)
              .join(' + ')})`
          : `Venda #${sale_number} (${payment_method})`;

      db.prepare(
        `INSERT INTO cash_movements (id, company_id, register_id, user_id, user_name, type, amount, description, created_at)
         VALUES (?, ?, ?, ?, ?, 'sale', ?, ?, ?)`
      ).run(
        `cmv_${crypto.randomUUID().slice(0, 10)}`,
        company.id,
        regId,
        req.companyUser!.id,
        req.companyUser!.name,
        total,
        movementLabel,
        now
      );
    }
  });

  tx();
  logAudit(
    company.id,
    req.companyUser!.name,
    req.companyUser!.role,
    'Venda Realizada',
    `Venda #${sale_number} finalizada em ${payment_method} · Total R$ ${total.toFixed(2)}.`
  );

  const createdSale = db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId) as Record<string, unknown>;
  const createdItems = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(saleId);
  res.status(201).json({ ...createdSale, payment_details, items: createdItems });
});

companyRouter.post('/sales/:id/cancel', requirePerm('reports'), (req: ScopedRequest, res) => {
  const companyId = req.company!.id;
  const sale = db.prepare('SELECT * FROM sales WHERE id = ? AND company_id = ?').get(req.params.id, companyId) as
    | Record<string, unknown>
    | undefined;
  if (!sale) {
    res.status(404).json({ error: 'Venda não encontrada.' });
    return;
  }
  if (sale.status === 'cancelled') {
    res.status(400).json({ error: 'Esta venda já está cancelada.' });
    return;
  }

  const items = db
    .prepare('SELECT * FROM sale_items WHERE sale_id = ? AND company_id = ?')
    .all(req.params.id, companyId) as Array<{ product_id: string | null; quantity: number }>;
  const now = new Date().toISOString();

  const tx = db.transaction(() => {
    db.prepare("UPDATE sales SET status = 'cancelled' WHERE id = ? AND company_id = ?").run(req.params.id, companyId);
    for (const item of items) {
      if (item.product_id) {
        const prod = db
          .prepare('SELECT stock_qty, item_type FROM products WHERE id = ? AND company_id = ?')
          .get(item.product_id, companyId) as { stock_qty: number; item_type: string } | undefined;
        if (prod && prod.item_type === 'product') {
          const prev = Number(prod.stock_qty);
          const nextQty = Number((prev + item.quantity).toFixed(3));
          db.prepare('UPDATE products SET stock_qty = ? WHERE id = ? AND company_id = ?').run(
            nextQty,
            item.product_id,
            companyId
          );
          db.prepare(
            `INSERT INTO stock_movements (id, company_id, product_id, user_id, user_name, type, quantity, previous_qty, new_qty, reason, created_at)
             VALUES (?, ?, ?, ?, ?, 'entry', ?, ?, ?, ?, ?)`
          ).run(
            `mov_${crypto.randomUUID().slice(0, 10)}`,
            companyId,
            item.product_id,
            req.companyUser!.id,
            req.companyUser!.name,
            item.quantity,
            prev,
            nextQty,
            `Estorno venda #${sale.sale_number}`,
            now
          );
        }
      }
    }
  });

  tx();
  logAudit(
    companyId,
    req.companyUser!.name,
    req.companyUser!.role,
    'Venda Cancelada',
    `Venda #${sale.sale_number} cancelada com estorno de estoque.`
  );
  res.json({ cancelled: true });
});

// Reports
companyRouter.get('/reports', requirePerm('reports'), (req: ScopedRequest, res) => {
  const companyId = req.company!.id;
  const days = Math.min(365, Math.max(1, Number(req.query.days || 30)));
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  const cutoffIso = cutoff.toISOString();

  const summary = db
    .prepare(
      `SELECT COUNT(*) as total_sales,
        COALESCE(SUM(total), 0) as total_revenue,
        COALESCE(SUM(discount), 0) as total_discounts,
        COALESCE(AVG(total), 0) as avg_ticket
       FROM sales
       WHERE company_id = ? AND status = 'completed' AND created_at >= ?`
    )
    .get(companyId, cutoffIso);

  const byPayment = db
    .prepare(
      `SELECT payment_method, COUNT(*) as count, COALESCE(SUM(total), 0) as total
       FROM sales
       WHERE company_id = ? AND status = 'completed' AND created_at >= ?
       GROUP BY payment_method
       ORDER BY total DESC`
    )
    .all(companyId, cutoffIso);

  const byEmployee = db
    .prepare(
      `SELECT user_name, COUNT(*) as sales_count, COALESCE(SUM(total), 0) as revenue
       FROM sales
       WHERE company_id = ? AND status = 'completed' AND created_at >= ?
       GROUP BY user_name
       ORDER BY revenue DESC`
    )
    .all(companyId, cutoffIso);

  const byCategory = db
    .prepare(
      `SELECT COALESCE(c.name, 'Sem categoria') as category_name,
        SUM(si.quantity) as items_sold,
        COALESCE(SUM(si.total_price), 0) as revenue
       FROM sale_items si
       JOIN sales s ON si.sale_id = s.id
       LEFT JOIN products p ON si.product_id = p.id
       LEFT JOIN categories c ON p.category_id = c.id
       WHERE si.company_id = ? AND s.status = 'completed' AND s.created_at >= ?
       GROUP BY category_name
       ORDER BY revenue DESC`
    )
    .all(companyId, cutoffIso);

  const dailySeries = db
    .prepare(
      `SELECT substr(created_at, 1, 10) as date, COUNT(*) as count, COALESCE(SUM(total), 0) as revenue
       FROM sales
       WHERE company_id = ? AND status = 'completed' AND created_at >= ?
       GROUP BY substr(created_at, 1, 10)
       ORDER BY date ASC`
    )
    .all(companyId, cutoffIso);

  res.json({
    days,
    summary,
    byPayment,
    byEmployee,
    byCategory,
    dailySeries,
  });
});

// Company Settings & Branding
companyRouter.patch('/settings', requirePerm('settings'), (req: ScopedRequest, res) => {
  const current = req.company!;

  const trade_name =
    typeof req.body?.trade_name === 'string' && req.body.trade_name.trim()
      ? req.body.trade_name.trim()
      : current.trade_name;
  const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : current.name;
  const document = typeof req.body?.document === 'string' ? req.body.document.trim() : current.document;
  const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : current.phone;
  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : current.email;
  const address = typeof req.body?.address === 'string' ? req.body.address.trim() : current.address;
  const segment = (req.body?.segment as BusinessSegment) || current.segment;
  const theme_color = typeof req.body?.theme_color === 'string' ? req.body.theme_color : current.theme_color;
  const logo_initials =
    typeof req.body?.logo_initials === 'string' && req.body.logo_initials.trim()
      ? req.body.logo_initials.trim().slice(0, 3).toUpperCase()
      : current.logo_initials;
  const receipt_footer =
    typeof req.body?.receipt_footer === 'string' ? req.body.receipt_footer.trim() : current.receipt_footer;
  const payment_methods = Array.isArray(req.body?.payment_methods)
    ? req.body.payment_methods.filter((x: unknown) => typeof x === 'string' && x.trim())
    : current.payment_methods;
  const sidebar_order = Array.isArray(req.body?.sidebar_order) ? req.body.sidebar_order : current.sidebar_order;
  const niche_settings = req.body?.niche_settings
    ? { ...current.niche_settings, ...req.body.niche_settings }
    : current.niche_settings;

  db.prepare(
    `UPDATE companies
     SET name = ?, trade_name = ?, document = ?, phone = ?, email = ?, address = ?, segment = ?,
         theme_color = ?, logo_initials = ?, receipt_footer = ?, payment_methods_json = ?, sidebar_order_json = ?, niche_settings_json = ?
     WHERE id = ?`
  ).run(
    name,
    trade_name,
    document,
    phone,
    email,
    address,
    segment,
    theme_color,
    logo_initials,
    receipt_footer,
    JSON.stringify(payment_methods),
    JSON.stringify(sidebar_order),
    JSON.stringify(niche_settings),
    current.id
  );

  logAudit(current.id, req.companyUser!.name, req.companyUser!.role, 'Configurações Salvas', 'Personalização e parâmetros de nicho atualizados.');

  const updatedRow = db
    .prepare('SELECT c.*, p.name as plan_name FROM companies c LEFT JOIN plans p ON c.plan_id = p.id WHERE c.id = ?')
    .get(current.id) as Record<string, unknown>;

  res.json(mapCompanyRow(updatedRow));
});
