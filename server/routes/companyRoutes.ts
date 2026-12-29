import crypto from 'crypto';
import { type NextFunction, type Response, Router } from 'express';
import { type BusinessSegment, type Company, type CompanyUser, SEGMENT_LABELS, type UserPermissions, type UserRole } from '../../src/types/pos.js';
import { isUnlimitedLimit } from '../../src/lib/planLimits.js';
import {
  type AuthenticatedRequest,
  clearSessionCookie,
  generateReadablePassword,
  hashPassword,
  requireAuth,
  verifyPassword,
} from '../auth.js';
import {
  FULL_PERMISSIONS,
  db,
  ensureCompanyLogoColumn,
  ensureCompanyPlanOrdersSchema,
  logAudit,
  mapCompanyPlanOrderRow,
  mapCompanyRow,
  mapPlanRow,
  mapUserRow,
} from '../db.js';
import { createRateLimiter } from '../middleware/security.js';
import { getCompanySubscriptionSnapshot, settleCompanyPlanPayment } from '../services/companyPlanOrders.js';
import { MercadoPagoError, createCompanyPlanPixPayment } from '../services/mercadoPagoService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sanitizeCompanyLogoInput } from '../utils/companyLogo.js';
import { isValidEntityId, safeLogError, safeLogWarn } from '../utils/safeLog.js';

const planPixCheckoutLimiter = createRateLimiter({
  name: 'company_plan_pix_checkout',
  windowMs: 60_000,
  maxRequests: 20,
});

export const companyRouter = Router();

const VALID_SEGMENTS = new Set<BusinessSegment>(Object.keys(SEGMENT_LABELS) as BusinessSegment[]);

const BRL_FORMATTER = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
function formatBRLServer(value: number): string {
  return BRL_FORMATTER.format(Number(value || 0));
}

interface ScopedRequest extends AuthenticatedRequest {
  company?: Company;
  companyUser?: CompanyUser;
}

const requireCompanyScope = asyncHandler<ScopedRequest>(async (req, res, next) => {
  if (!req.auth || req.auth.mode !== 'company' || !req.auth.companyId || !req.auth.userId) {
    res.status(403).json({ error: 'Acesso restrito ao ambiente de empresa.' });
    return;
  }

  const [companyRow, userRow] = await Promise.all([
    db.get<Record<string, unknown>>(
      `SELECT c.*, p.name as plan_name, p.max_monthly_sales as max_monthly_sales
       FROM companies c LEFT JOIN plans p ON c.plan_id = p.id WHERE c.id = ?`,
      req.auth.companyId
    ),
    db.get<Record<string, unknown>>(
      'SELECT * FROM users WHERE id = ? AND company_id = ?',
      req.auth.userId,
      req.auth.companyId
    ),
  ]);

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
});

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

function mapCashRegisterRow(row: Record<string, unknown> | undefined) {
  if (!row) return null;
  let closing_breakdown = null;
  try {
    const parsed = JSON.parse(String(row.closing_breakdown_json || '{}'));
    if (parsed && typeof parsed === 'object' && parsed.cash) {
      closing_breakdown = parsed;
    }
  } catch {}
  const totalCard = Number(row.total_sales_card || 0);
  const totalDebit = Number(row.total_sales_debit || 0);
  const rawCredit = Number(row.total_sales_credit || 0);
  const totalCredit = rawCredit === 0 && totalDebit === 0 && totalCard > 0 ? totalCard : rawCredit;

  return {
    ...row,
    total_sales_debit: totalDebit,
    total_sales_credit: totalCredit,
    total_sales_crediario: Number(row.total_sales_crediario || 0),
    closing_breakdown,
  };
}

function isCrediarioMethod(methodName: string): boolean {
  const lower = methodName.toLowerCase();
  return lower.includes('crediário') || lower.includes('crediario') || lower.includes('fiado');
}

companyRouter.get(
  '/plan-usage',
  asyncHandler<ScopedRequest>(async (req, res) => {
    const company = req.company!;
    const currentMonthPrefix = new Date().toISOString().slice(0, 7);

    const [usageCounts, planRows] = await Promise.all([
      db.get<{ users_used: number; products_used: number; monthly_sales_used: number }>(
        `SELECT
          (SELECT COUNT(*) FROM users WHERE company_id = ?) as users_used,
          (SELECT COUNT(*) FROM products WHERE company_id = ?) as products_used,
          (SELECT COUNT(*) FROM sales WHERE company_id = ? AND status = 'completed' AND substr(created_at, 1, 7) = ?) as monthly_sales_used`,
        company.id,
        company.id,
        company.id,
        currentMonthPrefix
      ),
      db.all<Record<string, unknown>>('SELECT * FROM plans ORDER BY price_monthly ASC'),
    ]);

    const plans = planRows.map(mapPlanRow);
    const currentPlan = plans.find((p) => p.id === company.plan_id);

    res.json({
      usage: {
        plan_id: company.plan_id,
        plan_name: currentPlan?.name || company.plan_name || company.plan_id,
        users_used: Number(usageCounts?.users_used || 0),
        max_users: company.max_users,
        products_used: Number(usageCounts?.products_used || 0),
        max_products: company.max_products,
        monthly_sales_used: Number(usageCounts?.monthly_sales_used || 0),
        max_monthly_sales: Number(currentPlan?.max_monthly_sales ?? company.max_monthly_sales ?? 2500),
      },
      plans,
    });
  })
);

companyRouter.get(
  '/dashboard',
  asyncHandler<ScopedRequest>(async (req, res) => {
    const companyId = req.company!.id;
    const todayPrefix = new Date().toISOString().slice(0, 10);

    const [
      todayStats,
      totalStats,
      lowStockProducts,
      activeRegister,
      revenueByDay,
      paymentBreakdown,
      topProducts,
      recentSales,
      counts,
    ] = await Promise.all([
      db.get<{ count: number; revenue: number }>(
        `SELECT COUNT(*) as count, COALESCE(SUM(total), 0) as revenue
         FROM sales WHERE company_id = ? AND status = 'completed' AND substr(created_at, 1, 10) = ?`,
        companyId,
        todayPrefix
      ),
      db.get<{ count: number; revenue: number }>(
        `SELECT COUNT(*) as count, COALESCE(SUM(total), 0) as revenue
         FROM sales WHERE company_id = ? AND status = 'completed'`,
        companyId
      ),
      db.all<Record<string, unknown>>(
        `SELECT id, name, sku, stock_qty, min_stock, unit
         FROM products
         WHERE company_id = ? AND item_type = 'product' AND active = 1 AND stock_qty <= min_stock
         ORDER BY (CASE WHEN stock_qty <= 0 THEN 0 ELSE 1 END) ASC, (stock_qty - min_stock) ASC
         LIMIT 12`,
        companyId
      ),
      db.get<Record<string, unknown>>(
        "SELECT * FROM cash_registers WHERE company_id = ? AND status = 'open' ORDER BY opened_at DESC LIMIT 1",
        companyId
      ),
      db.all<{ date: string; sales_count: number; revenue: number }>(
        `SELECT substr(created_at, 1, 10) as date, COUNT(*) as sales_count, COALESCE(SUM(total), 0) as revenue
         FROM sales
         WHERE company_id = ? AND status = 'completed'
         GROUP BY substr(created_at, 1, 10)
         ORDER BY date DESC
         LIMIT 14`,
        companyId
      ),
      db.all<Record<string, unknown>>(
        `SELECT payment_method, COUNT(*) as count, COALESCE(SUM(total), 0) as total
         FROM sales
         WHERE company_id = ? AND status = 'completed'
         GROUP BY payment_method
         ORDER BY total DESC`,
        companyId
      ),
      db.all<Record<string, unknown>>(
        `SELECT si.product_name, MAX(si.unit) as unit, SUM(si.quantity) as qty_sold, SUM(si.total_price) as revenue
         FROM sale_items si
         JOIN sales s ON si.sale_id = s.id
         WHERE si.company_id = ? AND s.status = 'completed'
         GROUP BY si.product_name
         ORDER BY qty_sold DESC, revenue DESC
         LIMIT 8`,
        companyId
      ),
      db.all<Record<string, unknown>>(
        `SELECT id, sale_number, user_name, customer_name, total, payment_method, status, created_at
         FROM sales WHERE company_id = ? ORDER BY created_at DESC LIMIT 8`,
        companyId
      ),
      db.get<{
        products_count: number;
        customers_count: number;
        total_receivable: number;
        debtors_count: number;
      }>(
        `SELECT
          (SELECT COUNT(*) FROM products WHERE company_id = ? AND active = 1) as products_count,
          (SELECT COUNT(*) FROM customers WHERE company_id = ?) as customers_count,
          (SELECT COALESCE(SUM(credit_balance), 0) FROM customers WHERE company_id = ?) as total_receivable,
          (SELECT COUNT(*) FROM customers WHERE company_id = ? AND credit_balance > 0) as debtors_count`,
        companyId,
        companyId,
        companyId,
        companyId
      ),
    ]);

    const totalCount = Number(totalStats?.count || 0);
    const totalRev = Number(totalStats?.revenue || 0);
    const avgTicket = totalCount > 0 ? totalRev / totalCount : 0;

    res.json({
      kpis: {
        todayRevenue: Number(todayStats?.revenue || 0),
        todaySalesCount: Number(todayStats?.count || 0),
        totalRevenue: totalRev,
        totalSalesCount: totalCount,
        avgTicket: Number(avgTicket.toFixed(2)),
        lowStockCount: lowStockProducts.length,
        productsCount: Number(counts?.products_count || 0),
        customersCount: Number(counts?.customers_count || 0),
        totalReceivable: Number(counts?.total_receivable || 0),
        debtorsCount: Number(counts?.debtors_count || 0),
      },
      activeRegister: mapCashRegisterRow(activeRegister),
      lowStockProducts,
      revenueByDay: revenueByDay.reverse(),
      paymentBreakdown,
      topProducts,
      recentSales,
    });
  })
);

// Categories
companyRouter.get(
  '/categories',
  asyncHandler<ScopedRequest>(async (req, res) => {
    const rows = await db.all<Record<string, unknown>>(
      'SELECT * FROM categories WHERE company_id = ? ORDER BY name ASC',
      req.company!.id
    );
    res.json(rows);
  })
);

companyRouter.post(
  '/categories',
  requirePerm('products'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const type = req.body?.type === 'service' ? 'service' : 'product';
    const color = typeof req.body?.color === 'string' ? req.body.color : '#0f766e';
    if (!name) {
      res.status(400).json({ error: 'Informe o nome da categoria.' });
      return;
    }
    const id = `cat_${crypto.randomUUID().slice(0, 10)}`;
    await db.run(
      'INSERT INTO categories (id, company_id, name, type, color) VALUES (?, ?, ?, ?, ?)',
      id,
      req.company!.id,
      name,
      type,
      color
    );
    res.status(201).json({ id, company_id: req.company!.id, name, type, color });
  })
);

companyRouter.delete(
  '/categories/:id',
  requirePerm('products'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    await db.run('DELETE FROM categories WHERE id = ? AND company_id = ?', req.params.id, req.company!.id);
    res.json({ deleted: true });
  })
);

// Products & Services
companyRouter.get(
  '/products',
  asyncHandler<ScopedRequest>(async (req, res) => {
    const rows = await db.all<Record<string, unknown>>(
      `SELECT p.*, c.name as category_name
       FROM products p
       LEFT JOIN categories c ON p.category_id = c.id
       WHERE p.company_id = ?
       ORDER BY p.name ASC`,
      req.company!.id
    );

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
  })
);

companyRouter.post(
  '/products',
  requirePerm('products'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const company = req.company!;
    const countRow = await db.get<{ c: number }>('SELECT COUNT(*) as c FROM products WHERE company_id = ?', company.id);
    const productsCount = Number(countRow?.c || 0);
    if (!isUnlimitedLimit(company.max_products) && productsCount >= company.max_products) {
      res.status(403).json({
        error: `Limite do plano atingido (${company.max_products.toLocaleString('pt-BR')} produtos/serviços). Faça upgrade em Assinatura & Planos para continuar cadastrando.`,
        code: 'PLAN_LIMIT_REACHED',
        limitType: 'products',
        currentUsage: productsCount,
        maxLimit: company.max_products,
        planId: company.plan_id,
        planName: company.plan_name || company.plan_id,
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
    const sku =
      typeof req.body?.sku === 'string' && req.body.sku.trim()
        ? req.body.sku.trim()
        : `SKU-${Date.now().toString().slice(-5)}`;
    const barcode = typeof req.body?.barcode === 'string' ? req.body.barcode.trim() : '';

    if (barcode) {
      const duplicate = await db.get<{
        id: string;
        name: string;
        barcode: string;
        stock_qty: number;
        unit: string;
        sale_price: number;
      }>(
        'SELECT id, name, barcode, stock_qty, unit, sale_price FROM products WHERE company_id = ? AND LOWER(TRIM(barcode)) = LOWER(?) LIMIT 1',
        company.id,
        barcode
      );
      if (duplicate) {
        res.status(409).json({
          error: `Já existe um produto com o código de barras ${duplicate.barcode}: "${duplicate.name}".`,
          existingProduct: duplicate,
        });
        return;
      }
    }

    const item_type = req.body?.item_type === 'service' ? 'service' : 'product';
    const unit =
      typeof req.body?.unit === 'string' && req.body.unit.trim()
        ? req.body.unit.trim().toUpperCase()
        : item_type === 'service'
          ? 'SRV'
          : 'UN';
    const cost_price = Math.max(0, Number(req.body?.cost_price || 0));
    const sale_price = Math.max(0, Number(req.body?.sale_price || 0));
    const stock_qty = item_type === 'service' ? 0 : Math.max(0, Number(req.body?.stock_qty || 0));
    const min_stock = item_type === 'service' ? 0 : Math.max(0, Number(req.body?.min_stock || 5));
    const rawAttrs = req.body?.attributes && typeof req.body.attributes === 'object' ? { ...req.body.attributes } : {};
    if ('allow_variable_price' in rawAttrs) {
      rawAttrs.allow_variable_price = Boolean(rawAttrs.allow_variable_price);
    }
    const attributes = rawAttrs;
    const now = new Date().toISOString();

    await db.run(
      `INSERT INTO products (id, company_id, category_id, sku, barcode, name, item_type, unit, cost_price, sale_price, stock_qty, min_stock, attributes_json, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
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
      await db.run(
        `INSERT INTO stock_movements (id, company_id, product_id, user_id, user_name, type, quantity, previous_qty, new_qty, reason, created_at)
         VALUES (?, ?, ?, ?, ?, 'entry', ?, 0, ?, 'Estoque inicial no cadastro', ?)`,
        `mov_${crypto.randomUUID().slice(0, 10)}`,
        company.id,
        id,
        req.companyUser!.id,
        req.companyUser!.name,
        stock_qty,
        stock_qty,
        now
      );
    }

    const row = await db.get<Record<string, unknown>>(
      'SELECT p.*, c.name as category_name FROM products p LEFT JOIN categories c ON p.category_id = c.id WHERE p.id = ?',
      id
    );
    res.status(201).json({ ...row, active: Boolean(row?.active), attributes });
  })
);

companyRouter.post(
  '/products/import',
  requirePerm('products'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const company = req.company!;
    const rawRows = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 500) : [];
    if (rawRows.length === 0) {
      res.status(400).json({ error: 'Nenhuma linha recebida para importação.' });
      return;
    }

    const [existingProducts, existingCategories, countRow] = await Promise.all([
      db.all<{ barcode: string }>(
        'SELECT barcode FROM products WHERE company_id = ? AND barcode IS NOT NULL AND TRIM(barcode) != ?',
        company.id,
        ''
      ),
      db.all<{ id: string; name: string }>(
        'SELECT id, name FROM categories WHERE company_id = ?',
        company.id
      ),
      db.get<{ c: number }>('SELECT COUNT(*) as c FROM products WHERE company_id = ?', company.id),
    ]);

    let currentCount = Number(countRow?.c || 0);
    const maxProducts = Number(company.max_products || 0);
    const barcodeSet = new Set(
      existingProducts.map((p) => String(p.barcode || '').trim().toLowerCase()).filter(Boolean)
    );
    const categoryMap = new Map<string, string>();
    for (const c of existingCategories) {
      categoryMap.set(String(c.name || '').trim().toLowerCase(), String(c.id));
    }

    let importedCount = 0;
    const skipped: Array<{ row: number; name: string; reason: string }> = [];
    const now = new Date().toISOString();

    for (let i = 0; i < rawRows.length; i++) {
      const raw = rawRows[i] || {};
      const rowNum = Number(raw.row) || i + 2;
      const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 140) : '';
      if (!name) {
        skipped.push({ row: rowNum, name: '', reason: 'Nome obrigatório.' });
        continue;
      }

      if (!isUnlimitedLimit(maxProducts) && maxProducts > 0 && currentCount >= maxProducts) {
        skipped.push({
          row: rowNum,
          name,
          reason: `Limite do plano atingido (${maxProducts.toLocaleString('pt-BR')} produtos/serviços).`,
        });
        continue;
      }

      const barcode = typeof raw.barcode === 'string' ? raw.barcode.trim().slice(0, 80) : '';
      const normBarcode = barcode.toLowerCase();
      if (normBarcode && barcodeSet.has(normBarcode)) {
        skipped.push({
          row: rowNum,
          name,
          reason: `Código de barras "${barcode}" já cadastrado.`,
        });
        continue;
      }

      const item_type: 'product' | 'service' = raw.item_type === 'service' ? 'service' : 'product';
      const unit =
        typeof raw.unit === 'string' && raw.unit.trim()
          ? raw.unit.trim().toUpperCase().slice(0, 10)
          : item_type === 'service'
            ? 'SRV'
            : 'UN';
      const sku =
        typeof raw.sku === 'string' && raw.sku.trim()
          ? raw.sku.trim().slice(0, 60)
          : `IMP-${Date.now().toString().slice(-5)}-${i + 1}`;
      const rawCost = Number(raw.cost_price ?? 0);
      const rawSale = Number(raw.sale_price ?? 0);
      const rawStock = Number(raw.stock_qty ?? 0);
      const rawMinStock = Number(raw.min_stock ?? 5);
      const cost_price = Number.isFinite(rawCost) && rawCost >= 0 ? Number(rawCost.toFixed(2)) : 0;
      const sale_price = Number.isFinite(rawSale) && rawSale >= 0 ? Number(rawSale.toFixed(2)) : 0;
      const stock_qty =
        item_type === 'service' ? 0 : Number.isFinite(rawStock) && rawStock >= 0 ? rawStock : 0;
      const min_stock =
        item_type === 'service' ? 0 : Number.isFinite(rawMinStock) && rawMinStock >= 0 ? rawMinStock : 5;

      let category_id: string | null = null;
      const categoryName = typeof raw.category_name === 'string' ? raw.category_name.trim().slice(0, 80) : '';
      if (categoryName) {
        const key = categoryName.toLowerCase();
        const existingCatId = categoryMap.get(key);
        if (existingCatId) {
          category_id = existingCatId;
        } else {
          const newCatId = `cat_${crypto.randomUUID().slice(0, 10)}`;
          await db.run(
            'INSERT INTO categories (id, company_id, name, type, color) VALUES (?, ?, ?, ?, ?)',
            newCatId,
            company.id,
            categoryName,
            item_type,
            item_type === 'service' ? '#0d9488' : '#2563eb'
          );
          categoryMap.set(key, newCatId);
          category_id = newCatId;
        }
      }

      const id = `prd_${crypto.randomUUID().slice(0, 10)}`;
      await db.run(
        `INSERT INTO products (id, company_id, category_id, sku, barcode, name, item_type, unit, cost_price, sale_price, stock_qty, min_stock, attributes_json, active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', 1, ?)`,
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
        now
      );

      if (item_type === 'product' && stock_qty > 0) {
        await db.run(
          `INSERT INTO stock_movements (id, company_id, product_id, user_id, user_name, type, quantity, previous_qty, new_qty, reason, created_at)
           VALUES (?, ?, ?, ?, ?, 'entry', ?, 0, ?, 'Estoque inicial (importação CSV)', ?)`,
          `mov_${crypto.randomUUID().slice(0, 10)}`,
          company.id,
          id,
          req.companyUser!.id,
          req.companyUser!.name,
          stock_qty,
          stock_qty,
          now
        );
      }

      if (normBarcode) barcodeSet.add(normBarcode);
      currentCount++;
      importedCount++;
    }

    res.status(200).json({ importedCount, skipped });
  })
);

companyRouter.get(
  '/products/by-barcode',
  requirePerm('products'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const code = typeof req.query?.code === 'string' ? req.query.code.trim().slice(0, 64) : '';
    if (!code) {
      res.status(400).json({ error: 'Informe o código de barras.' });
      return;
    }

    const row = await db.get<Record<string, unknown>>(
      `SELECT p.*, c.name as category_name
       FROM products p
       LEFT JOIN categories c ON p.category_id = c.id
       WHERE p.company_id = ? AND LOWER(TRIM(p.barcode)) = LOWER(?)
       LIMIT 1`,
      req.company!.id,
      code
    );

    if (!row) {
      res.json({ found: false, product: null });
      return;
    }

    let attributes = {};
    try {
      attributes = JSON.parse(String(row.attributes_json || '{}'));
    } catch {}
    res.json({ found: true, product: { ...row, active: Boolean(row.active), attributes } });
  })
);

companyRouter.patch(
  '/products/:id',
  requirePerm('products'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const companyId = req.company!.id;
    const existing = await db.get<Record<string, unknown>>(
      'SELECT * FROM products WHERE id = ? AND company_id = ?',
      req.params.id,
      companyId
    );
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
    const sku = typeof req.body?.sku === 'string' && req.body.sku.trim() ? req.body.sku.trim() : String(existing.sku);
    const barcode = typeof req.body?.barcode === 'string' ? req.body.barcode.trim() : String(existing.barcode);
    const item_type =
      req.body?.item_type === 'service' || req.body?.item_type === 'product'
        ? req.body.item_type
        : String(existing.item_type);
    const unit =
      typeof req.body?.unit === 'string' && req.body.unit.trim()
        ? req.body.unit.trim().toUpperCase()
        : String(existing.unit);
    const cost_price =
      req.body?.cost_price !== undefined ? Math.max(0, Number(req.body.cost_price)) : Number(existing.cost_price);
    const sale_price =
      req.body?.sale_price !== undefined ? Math.max(0, Number(req.body.sale_price)) : Number(existing.sale_price);
    const min_stock =
      req.body?.min_stock !== undefined ? Math.max(0, Number(req.body.min_stock)) : Number(existing.min_stock);
    const active = req.body?.active !== undefined ? (req.body.active ? 1 : 0) : Number(existing.active);
    const attributes = req.body?.attributes ? { ...currentAttrs, ...req.body.attributes } : { ...currentAttrs };
    if ('allow_variable_price' in attributes) {
      attributes.allow_variable_price = Boolean((attributes as Record<string, unknown>).allow_variable_price);
    }
    const rawRestock = req.body?.restock_qty !== undefined ? Number(req.body.restock_qty) : 0;
    const restockQty =
      item_type === 'product' && Number.isFinite(rawRestock) && rawRestock > 0
        ? Number(rawRestock.toFixed(3))
        : 0;

    if (barcode) {
      const duplicate = await db.get<{ id: string; name: string; barcode: string }>(
        'SELECT id, name, barcode FROM products WHERE company_id = ? AND id != ? AND LOWER(TRIM(barcode)) = LOWER(?) LIMIT 1',
        companyId,
        req.params.id,
        barcode
      );
      if (duplicate) {
        res.status(409).json({
          error: `O código de barras ${duplicate.barcode} já está vinculado ao item "${duplicate.name}".`,
        });
        return;
      }
    }

    const prevStock = Number(existing.stock_qty || 0);
    const nextStock = restockQty > 0 ? Number((prevStock + restockQty).toFixed(3)) : prevStock;
    const now = new Date().toISOString();

    await db.transaction(async (tx) => {
      await tx.run(
        `UPDATE products
         SET name = ?, category_id = ?, sku = ?, barcode = ?, item_type = ?, unit = ?, cost_price = ?, sale_price = ?, stock_qty = ?, min_stock = ?, active = ?, attributes_json = ?
         WHERE id = ? AND company_id = ?`,
        name,
        category_id,
        sku,
        barcode,
        item_type,
        unit,
        cost_price,
        sale_price,
        nextStock,
        min_stock,
        active,
        JSON.stringify(attributes),
        req.params.id,
        companyId
      );

      if (restockQty > 0) {
        await tx.run(
          `INSERT INTO stock_movements (id, company_id, product_id, user_id, user_name, type, quantity, previous_qty, new_qty, reason, created_at)
           VALUES (?, ?, ?, ?, ?, 'entry', ?, ?, ?, 'Reposição rápida no cadastro', ?)`,
          `mov_${crypto.randomUUID().slice(0, 10)}`,
          companyId,
          req.params.id,
          req.companyUser!.id,
          req.companyUser!.name,
          restockQty,
          prevStock,
          nextStock,
          now
        );
      }
    });

    const row = await db.get<Record<string, unknown>>(
      'SELECT p.*, c.name as category_name FROM products p LEFT JOIN categories c ON p.category_id = c.id WHERE p.id = ?',
      req.params.id
    );
    res.json({ ...row, active: Boolean(row?.active), attributes });
  })
);

companyRouter.delete(
  '/products/:id',
  requirePerm('products'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    await db.run('DELETE FROM products WHERE id = ? AND company_id = ?', req.params.id, req.company!.id);
    res.json({ deleted: true });
  })
);

// Inventory Movements
companyRouter.get(
  '/inventory/movements',
  requirePerm('inventory'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const rows = await db.all<Record<string, unknown>>(
      `SELECT m.*, p.name as product_name, p.unit as product_unit
       FROM stock_movements m
       LEFT JOIN products p ON m.product_id = p.id
       WHERE m.company_id = ?
       ORDER BY m.created_at DESC
       LIMIT 100`,
      req.company!.id
    );
    res.json(rows);
  })
);

companyRouter.post(
  '/inventory/movements',
  requirePerm('inventory'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const companyId = req.company!.id;
    const product_id = typeof req.body?.product_id === 'string' ? req.body.product_id : '';
    const type = req.body?.type as 'entry' | 'exit' | 'adjustment';
    const quantity = Number(req.body?.quantity || 0);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';

    if (!product_id || !['entry', 'exit', 'adjustment'].includes(type) || Number.isNaN(quantity) || quantity < 0) {
      res.status(400).json({ error: 'Informe produto, tipo de movimentação e quantidade válida.' });
      return;
    }

    const product = await db.get<{ id: string; name: string; stock_qty: number; item_type: string }>(
      'SELECT id, name, stock_qty, item_type FROM products WHERE id = ? AND company_id = ?',
      product_id,
      companyId
    );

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

    await db.transaction(async (tx) => {
      await tx.run(
        'UPDATE products SET stock_qty = ? WHERE id = ? AND company_id = ?',
        new_qty,
        product.id,
        companyId
      );
      await tx.run(
        `INSERT INTO stock_movements (id, company_id, product_id, user_id, user_name, type, quantity, previous_qty, new_qty, reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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

    const created = await db.get<Record<string, unknown>>(
      `SELECT m.*, p.name as product_name, p.unit as product_unit
       FROM stock_movements m LEFT JOIN products p ON m.product_id = p.id WHERE m.id = ?`,
      movId
    );
    res.status(201).json(created);
  })
);

// Customers & Crediário / Fiado
companyRouter.get(
  '/customers',
  asyncHandler<ScopedRequest>(async (req, res) => {
    const rows = await db.all<Record<string, unknown>>(
      'SELECT * FROM customers WHERE company_id = ? ORDER BY name ASC',
      req.company!.id
    );
    res.json(rows);
  })
);

companyRouter.post(
  '/customers',
  requirePerm('customers'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'Informe o nome do cliente.' });
      return;
    }
    const creditLimit = Math.max(0, Number(req.body?.credit_limit || 0));
    const id = `cst_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO customers (id, company_id, name, document, phone, email, address, notes, total_spent, visits_count, credit_balance, credit_limit, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?)`,
      id,
      req.company!.id,
      name,
      String(req.body?.document || '').trim(),
      String(req.body?.phone || '').trim(),
      String(req.body?.email || '').trim(),
      String(req.body?.address || '').trim(),
      String(req.body?.notes || '').trim(),
      Number.isFinite(creditLimit) ? Number(creditLimit.toFixed(2)) : 0,
      now
    );
    res.status(201).json(await db.get<Record<string, unknown>>('SELECT * FROM customers WHERE id = ?', id));
  })
);

companyRouter.post(
  '/customers/import',
  requirePerm('customers'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const companyId = req.company!.id;
    const rawRows = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 500) : [];
    if (rawRows.length === 0) {
      res.status(400).json({ error: 'Nenhuma linha recebida para importação.' });
      return;
    }

    const existingCustomers = await db.all<{ phone: string; document: string }>(
      'SELECT phone, document FROM customers WHERE company_id = ?',
      companyId
    );
    const digitsOnly = (v: unknown) => String(v || '').replace(/\D+/g, '');
    const phoneSet = new Set(existingCustomers.map((c) => digitsOnly(c.phone)).filter(Boolean));
    const docSet = new Set(existingCustomers.map((c) => digitsOnly(c.document)).filter(Boolean));

    let importedCount = 0;
    const skipped: Array<{ row: number; name: string; reason: string }> = [];
    const now = new Date().toISOString();

    for (let i = 0; i < rawRows.length; i++) {
      const raw = rawRows[i] || {};
      const rowNum = Number(raw.row) || i + 2;
      const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 140) : '';
      if (!name) {
        skipped.push({ row: rowNum, name: '', reason: 'Nome obrigatório.' });
        continue;
      }

      const phone = typeof raw.phone === 'string' ? raw.phone.trim().slice(0, 40) : '';
      const document = typeof raw.document === 'string' ? raw.document.trim().slice(0, 40) : '';
      const phoneDigits = digitsOnly(phone);
      const docDigits = digitsOnly(document);

      if (phoneDigits && phoneSet.has(phoneDigits)) {
        skipped.push({
          row: rowNum,
          name,
          reason: `Telefone "${phone}" já cadastrado.`,
        });
        continue;
      }
      if (docDigits && docSet.has(docDigits)) {
        skipped.push({
          row: rowNum,
          name,
          reason: `CPF/CNPJ "${document}" já cadastrado.`,
        });
        continue;
      }

      const email = typeof raw.email === 'string' ? raw.email.trim().slice(0, 120) : '';
      const address = typeof raw.address === 'string' ? raw.address.trim().slice(0, 200) : '';
      const notes = typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 300) : '';
      const rawLimit = Number(raw.credit_limit ?? 0);
      const credit_limit = Number.isFinite(rawLimit) && rawLimit >= 0 ? Number(rawLimit.toFixed(2)) : 0;

      const id = `cst_${crypto.randomUUID().slice(0, 10)}`;
      await db.run(
        `INSERT INTO customers (id, company_id, name, document, phone, email, address, notes, total_spent, visits_count, credit_balance, credit_limit, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?)`,
        id,
        companyId,
        name,
        document,
        phone,
        email,
        address,
        notes,
        credit_limit,
        now
      );

      if (phoneDigits) phoneSet.add(phoneDigits);
      if (docDigits) docSet.add(docDigits);
      importedCount++;
    }

    res.status(200).json({ importedCount, skipped });
  })
);

companyRouter.patch(
  '/customers/:id',
  requirePerm('customers'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const existing = await db.get<Record<string, unknown>>(
      'SELECT * FROM customers WHERE id = ? AND company_id = ?',
      req.params.id,
      req.company!.id
    );
    if (!existing) {
      res.status(404).json({ error: 'Cliente não encontrado.' });
      return;
    }
    const nextCreditLimit =
      req.body?.credit_limit !== undefined
        ? Math.max(0, Number(req.body.credit_limit || 0))
        : Number(existing.credit_limit || 0);

    await db.run(
      `UPDATE customers SET name = ?, document = ?, phone = ?, email = ?, address = ?, notes = ?, credit_limit = ? WHERE id = ? AND company_id = ?`,
      typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : String(existing.name),
      req.body?.document !== undefined ? String(req.body.document).trim() : String(existing.document),
      req.body?.phone !== undefined ? String(req.body.phone).trim() : String(existing.phone),
      req.body?.email !== undefined ? String(req.body.email).trim() : String(existing.email),
      req.body?.address !== undefined ? String(req.body.address).trim() : String(existing.address),
      req.body?.notes !== undefined ? String(req.body.notes).trim() : String(existing.notes),
      Number.isFinite(nextCreditLimit) ? Number(nextCreditLimit.toFixed(2)) : 0,
      req.params.id,
      req.company!.id
    );
    res.json(await db.get<Record<string, unknown>>('SELECT * FROM customers WHERE id = ?', req.params.id));
  })
);

companyRouter.get(
  '/customers/:id/credit-payments',
  requirePerm('customers'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const rows = await db.all<Record<string, unknown>>(
      'SELECT * FROM customer_credit_payments WHERE customer_id = ? AND company_id = ? ORDER BY created_at DESC LIMIT 50',
      req.params.id,
      req.company!.id
    );
    res.json(rows);
  })
);

companyRouter.post(
  '/customers/:id/credit-payments',
  requirePerm('customers'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const companyId = req.company!.id;
    const customer = await db.get<Record<string, unknown>>(
      'SELECT * FROM customers WHERE id = ? AND company_id = ?',
      req.params.id,
      companyId
    );

    if (!customer) {
      res.status(404).json({ error: 'Cliente não encontrado.' });
      return;
    }

    const rawAmount = Number(req.body?.amount || 0);
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      res.status(400).json({ error: 'Informe um valor positivo para recebimento do crediário.' });
      return;
    }

    const currentBalance = Number(customer.credit_balance || 0);
    if (currentBalance <= 0) {
      res.status(400).json({ error: 'Este cliente não possui saldo devedor em aberto.' });
      return;
    }

    const amount = Number(Math.min(currentBalance, rawAmount).toFixed(2));
    const newBalance = Number(Math.max(0, currentBalance - amount).toFixed(2));
    const payment_method =
      typeof req.body?.payment_method === 'string' && req.body.payment_method.trim()
        ? req.body.payment_method.trim()
        : 'Dinheiro';
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
    const paymentId = `cpay_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();

    const openRegister = await db.get<Record<string, unknown>>(
      "SELECT * FROM cash_registers WHERE company_id = ? AND status = 'open' ORDER BY opened_at DESC LIMIT 1",
      companyId
    );

    await db.transaction(async (tx) => {
      await tx.run(
        'UPDATE customers SET credit_balance = ? WHERE id = ? AND company_id = ?',
        newBalance,
        req.params.id,
        companyId
      );

      await tx.run(
        `INSERT INTO customer_credit_payments (id, company_id, customer_id, user_id, user_name, amount, payment_method, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        paymentId,
        companyId,
        req.params.id,
        req.companyUser!.id,
        req.companyUser!.name,
        amount,
        payment_method,
        notes || 'Recebimento de crediário',
        now
      );

      if (openRegister) {
        const regId = String(openRegister.id);
        const pmLower = payment_method.toLowerCase();
        if (pmLower.includes('dinheiro')) {
          await tx.run(
            'UPDATE cash_registers SET total_sales_cash = total_sales_cash + ?, expected_amount = expected_amount + ? WHERE id = ?',
            amount,
            amount,
            regId
          );
        } else if (pmLower.includes('pix')) {
          await tx.run('UPDATE cash_registers SET total_sales_pix = total_sales_pix + ? WHERE id = ?', amount, regId);
        } else if (pmLower.includes('débito') || pmLower.includes('debito')) {
          await tx.run(
            'UPDATE cash_registers SET total_sales_debit = total_sales_debit + ?, total_sales_card = total_sales_card + ? WHERE id = ?',
            amount,
            amount,
            regId
          );
        } else {
          await tx.run(
            'UPDATE cash_registers SET total_sales_credit = total_sales_credit + ?, total_sales_card = total_sales_card + ? WHERE id = ?',
            amount,
            amount,
            regId
          );
        }

        await tx.run(
          `INSERT INTO cash_movements (id, company_id, register_id, user_id, user_name, type, amount, description, created_at)
           VALUES (?, ?, ?, ?, ?, 'sale', ?, ?, ?)`,
          `cmv_${crypto.randomUUID().slice(0, 10)}`,
          companyId,
          regId,
          req.companyUser!.id,
          req.companyUser!.name,
          amount,
          `Recebimento Fiado · ${String(customer.name)} (${payment_method})`,
          now
        );
      }
    });

    await logAudit(
      companyId,
      req.companyUser!.name,
      req.companyUser!.role,
      'Recebimento Crediário',
      `Recebido R$ ${amount.toFixed(2)} de ${String(customer.name)} (${payment_method}). Saldo restante: R$ ${newBalance.toFixed(2)}.`
    );

    const [updatedCustomer, payment] = await Promise.all([
      db.get<Record<string, unknown>>('SELECT * FROM customers WHERE id = ?', req.params.id),
      db.get<Record<string, unknown>>('SELECT * FROM customer_credit_payments WHERE id = ?', paymentId),
    ]);
    res.status(201).json({ customer: updatedCustomer, payment });
  })
);

companyRouter.delete(
  '/customers/:id',
  requirePerm('customers'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    await db.run('DELETE FROM customers WHERE id = ? AND company_id = ?', req.params.id, req.company!.id);
    res.json({ deleted: true });
  })
);

// Suppliers
companyRouter.get(
  '/suppliers',
  requirePerm('suppliers'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const rows = await db.all<Record<string, unknown>>(
      'SELECT * FROM suppliers WHERE company_id = ? ORDER BY name ASC',
      req.company!.id
    );
    res.json(rows);
  })
);

companyRouter.post(
  '/suppliers',
  requirePerm('suppliers'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'Informe a razão social ou nome do fornecedor.' });
      return;
    }
    const id = `sup_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO suppliers (id, company_id, name, document, contact_name, phone, email, category, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    res.status(201).json(await db.get<Record<string, unknown>>('SELECT * FROM suppliers WHERE id = ?', id));
  })
);

companyRouter.patch(
  '/suppliers/:id',
  requirePerm('suppliers'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const existing = await db.get<Record<string, unknown>>(
      'SELECT * FROM suppliers WHERE id = ? AND company_id = ?',
      req.params.id,
      req.company!.id
    );
    if (!existing) {
      res.status(404).json({ error: 'Fornecedor não encontrado.' });
      return;
    }
    await db.run(
      `UPDATE suppliers SET name = ?, document = ?, contact_name = ?, phone = ?, email = ?, category = ?, notes = ? WHERE id = ? AND company_id = ?`,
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
    res.json(await db.get<Record<string, unknown>>('SELECT * FROM suppliers WHERE id = ?', req.params.id));
  })
);

companyRouter.delete(
  '/suppliers/:id',
  requirePerm('suppliers'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    await db.run('DELETE FROM suppliers WHERE id = ? AND company_id = ?', req.params.id, req.company!.id);
    res.json({ deleted: true });
  })
);

// Employees
companyRouter.get(
  '/employees',
  requirePerm('employees'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const rows = await db.all<Record<string, unknown>>(
      'SELECT * FROM users WHERE company_id = ? ORDER BY created_at ASC',
      req.company!.id
    );
    res.json(rows.map(mapUserRow));
  })
);

companyRouter.post(
  '/employees',
  requirePerm('employees'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const company = req.company!;
    const countRow = await db.get<{ c: number }>('SELECT COUNT(*) as c FROM users WHERE company_id = ?', company.id);
    const usersCount = Number(countRow?.c || 0);
    if (!isUnlimitedLimit(company.max_users) && usersCount >= company.max_users) {
      res.status(403).json({
        error: `Limite de usuários do plano atingido (${company.max_users} ${company.max_users === 1 ? 'usuário' : 'usuários'}). Faça upgrade em Assinatura & Planos para liberar novos acessos.`,
        code: 'PLAN_LIMIT_REACHED',
        limitType: 'users',
        currentUsage: usersCount,
        maxLimit: company.max_users,
        planId: company.plan_id,
        planName: company.plan_name || company.plan_id,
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

    if (await db.get<{ id: string }>('SELECT id FROM users WHERE lower(username) = ?', username)) {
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

    await db.run(
      `INSERT INTO users (id, company_id, name, username, password_hash, password_salt, role, permissions_json, active, last_login_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?)`,
      id,
      company.id,
      name,
      username,
      hash,
      salt,
      role,
      JSON.stringify(permissions),
      now
    );

    await logAudit(
      company.id,
      req.companyUser!.name,
      req.companyUser!.role,
      'Funcionário Adicionado',
      `Funcionário @${username} (${role}) cadastrado.`
    );

    const created = await db.get<Record<string, unknown>>('SELECT * FROM users WHERE id = ?', id);
    res.status(201).json({
      user: mapUserRow(created!),
      generatedPassword,
    });
  })
);

companyRouter.patch(
  '/employees/:id',
  requirePerm('employees'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const companyId = req.company!.id;
    const existingRow = await db.get<Record<string, unknown>>(
      'SELECT * FROM users WHERE id = ? AND company_id = ?',
      req.params.id,
      companyId
    );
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
      await db.run(
        `UPDATE users SET name = ?, role = ?, active = ?, permissions_json = ?, password_hash = ?, password_salt = ? WHERE id = ? AND company_id = ?`,
        name,
        role,
        active ? 1 : 0,
        JSON.stringify(permissions),
        hash,
        salt,
        req.params.id,
        companyId
      );
    } else {
      await db.run(
        `UPDATE users SET name = ?, role = ?, active = ?, permissions_json = ? WHERE id = ? AND company_id = ?`,
        name,
        role,
        active ? 1 : 0,
        JSON.stringify(permissions),
        req.params.id,
        companyId
      );
    }

    const updated = await db.get<Record<string, unknown>>('SELECT * FROM users WHERE id = ?', req.params.id);
    res.json({
      user: mapUserRow(updated!),
      ...(newPasswordPlain ? { generatedPassword: newPasswordPlain } : {}),
    });
  })
);

companyRouter.delete(
  '/employees/:id',
  requirePerm('employees'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    if (req.params.id === req.companyUser!.id) {
      res.status(400).json({ error: 'Não é possível excluir o usuário logado no momento.' });
      return;
    }
    const targetRow = await db.get<{ role?: string }>(
      'SELECT role FROM users WHERE id = ? AND company_id = ?',
      req.params.id,
      req.company!.id
    );
    if (targetRow?.role === 'owner' && !req.auth?.impersonating && req.companyUser?.role !== 'owner') {
      res.status(403).json({ error: 'Não é permitido excluir o usuário proprietário.' });
      return;
    }
    await db.run('DELETE FROM users WHERE id = ? AND company_id = ?', req.params.id, req.company!.id);
    res.json({ deleted: true });
  })
);

// Cash Register
companyRouter.get(
  '/cash-register/current',
  asyncHandler<ScopedRequest>(async (req, res) => {
    const companyId = req.company!.id;
    const openRegister = await db.get<Record<string, unknown>>(
      "SELECT * FROM cash_registers WHERE company_id = ? AND status = 'open' ORDER BY opened_at DESC LIMIT 1",
      companyId
    );

    if (!openRegister) {
      res.json({ register: null, movements: [] });
      return;
    }

    const movements = await db.all<Record<string, unknown>>(
      'SELECT * FROM cash_movements WHERE register_id = ? AND company_id = ? ORDER BY created_at DESC',
      String(openRegister.id),
      companyId
    );

    res.json({ register: mapCashRegisterRow(openRegister), movements });
  })
);

companyRouter.get(
  '/cash-register/history',
  requirePerm('cash_register'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const rows = await db.all<Record<string, unknown>>(
      'SELECT * FROM cash_registers WHERE company_id = ? ORDER BY opened_at DESC LIMIT 30',
      req.company!.id
    );
    res.json(rows.map((r) => mapCashRegisterRow(r)));
  })
);

companyRouter.post(
  '/cash-register/open',
  requirePerm('cash_register'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const companyId = req.company!.id;
    const existingOpen = await db.get<{ id: string }>(
      "SELECT id FROM cash_registers WHERE company_id = ? AND status = 'open'",
      companyId
    );
    if (existingOpen) {
      res.status(409).json({ error: 'Já existe um caixa aberto para esta empresa.' });
      return;
    }

    const opening_amount = Math.max(0, Number(req.body?.opening_amount || 0));
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
    const id = `reg_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();

    await db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO cash_registers (id, company_id, user_id, user_name, status, opening_amount, closing_amount, expected_amount, total_sales_cash, total_sales_card, total_sales_debit, total_sales_credit, total_sales_pix, total_sales_crediario, total_bleeds, total_supplies, closing_breakdown_json, notes, opened_at, closed_at)
         VALUES (?, ?, ?, ?, 'open', ?, NULL, ?, 0, 0, 0, 0, 0, 0, 0, 0, '{}', ?, ?, NULL)`,
        id,
        companyId,
        req.companyUser!.id,
        req.companyUser!.name,
        opening_amount,
        opening_amount,
        notes,
        now
      );

      await tx.run(
        `INSERT INTO cash_movements (id, company_id, register_id, user_id, user_name, type, amount, description, created_at)
         VALUES (?, ?, ?, ?, ?, 'opening', ?, ?, ?)`,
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

    await logAudit(
      companyId,
      req.companyUser!.name,
      req.companyUser!.role,
      'Abertura de Caixa',
      `Caixa aberto com fundo de ${formatBRLServer(opening_amount)}.`
    );

    const [register, movements] = await Promise.all([
      db.get<Record<string, unknown>>('SELECT * FROM cash_registers WHERE id = ?', id),
      db.all<Record<string, unknown>>('SELECT * FROM cash_movements WHERE register_id = ? ORDER BY created_at DESC', id),
    ]);
    res.status(201).json({ register: mapCashRegisterRow(register), movements });
  })
);

companyRouter.post(
  '/cash-register/movement',
  requirePerm('cash_register'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const companyId = req.company!.id;
    const openRegister = await db.get<Record<string, unknown>>(
      "SELECT * FROM cash_registers WHERE company_id = ? AND status = 'open' ORDER BY opened_at DESC LIMIT 1",
      companyId
    );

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

    await db.transaction(async (tx) => {
      if (type === 'supply') {
        await tx.run(
          'UPDATE cash_registers SET total_supplies = total_supplies + ?, expected_amount = ? WHERE id = ?',
          amount,
          newExpected,
          regId
        );
      } else {
        await tx.run(
          'UPDATE cash_registers SET total_bleeds = total_bleeds + ?, expected_amount = ? WHERE id = ?',
          amount,
          newExpected,
          regId
        );
      }

      await tx.run(
        `INSERT INTO cash_movements (id, company_id, register_id, user_id, user_name, type, amount, description, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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

    await logAudit(
      companyId,
      req.companyUser!.name,
      req.companyUser!.role,
      type === 'supply' ? 'Suprimento de Caixa' : 'Sangria de Caixa',
      `${type === 'supply' ? '+' : '-'} ${formatBRLServer(amount)} · ${description || 'Sem observação'}`
    );

    const [register, movements] = await Promise.all([
      db.get<Record<string, unknown>>('SELECT * FROM cash_registers WHERE id = ?', regId),
      db.all<Record<string, unknown>>('SELECT * FROM cash_movements WHERE register_id = ? ORDER BY created_at DESC', regId),
    ]);
    res.json({ register: mapCashRegisterRow(register), movements });
  })
);

companyRouter.post(
  '/cash-register/close',
  requirePerm('cash_register'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const companyId = req.company!.id;
    const openRegister = await db.get<Record<string, unknown>>(
      "SELECT * FROM cash_registers WHERE company_id = ? AND status = 'open' ORDER BY opened_at DESC LIMIT 1",
      companyId
    );

    if (!openRegister) {
      res.status(400).json({ error: 'Não há caixa aberto no momento.' });
      return;
    }

    const mappedOpen = mapCashRegisterRow(openRegister)!;
    const expCash = Number(Number(openRegister.expected_amount || 0).toFixed(2));
    const expPix = Number(Number(openRegister.total_sales_pix || 0).toFixed(2));
    const expDebit = Number(Number(mappedOpen.total_sales_debit || 0).toFixed(2));
    const expCredit = Number(Number(mappedOpen.total_sales_credit || 0).toFixed(2));
    const expCrediario = Number(Number(mappedOpen.total_sales_crediario || 0).toFixed(2));

    const rawBreakdown =
      req.body?.closing_breakdown && typeof req.body.closing_breakdown === 'object' ? req.body.closing_breakdown : null;
    const parseCounted = (val: unknown, fallback: number): number => {
      const n = Number(val);
      return Number.isFinite(n) && n >= 0 ? Number(n.toFixed(2)) : fallback;
    };

    const countedCash = rawBreakdown
      ? parseCounted(rawBreakdown.cash_counted, expCash)
      : parseCounted(req.body?.closing_amount, expCash);
    const countedPix = rawBreakdown ? parseCounted(rawBreakdown.pix_counted, expPix) : expPix;
    const countedDebit = rawBreakdown ? parseCounted(rawBreakdown.debit_counted, expDebit) : expDebit;
    const countedCredit = rawBreakdown ? parseCounted(rawBreakdown.credit_counted, expCredit) : expCredit;

    const totalExpected = Number((expCash + expPix + expDebit + expCredit).toFixed(2));
    const totalCounted = Number((countedCash + countedPix + countedDebit + countedCredit).toFixed(2));

    const breakdown = {
      cash: { expected: expCash, counted: countedCash, diff: Number((countedCash - expCash).toFixed(2)) },
      pix: { expected: expPix, counted: countedPix, diff: Number((countedPix - expPix).toFixed(2)) },
      debit: { expected: expDebit, counted: countedDebit, diff: Number((countedDebit - expDebit).toFixed(2)) },
      credit: { expected: expCredit, counted: countedCredit, diff: Number((countedCredit - expCredit).toFixed(2)) },
      crediario: expCrediario,
      blind_count: Boolean(rawBreakdown?.blind_count),
      total_expected: totalExpected,
      total_counted: totalCounted,
      total_diff: Number((totalCounted - totalExpected).toFixed(2)),
    };

    const closing_amount = countedCash;
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
    const now = new Date().toISOString();
    const regId = String(openRegister.id);

    await db.transaction(async (tx) => {
      await tx.run(
        `UPDATE cash_registers SET status = 'closed', closing_amount = ?, closing_breakdown_json = ?, notes = ?, closed_at = ? WHERE id = ? AND company_id = ?`,
        closing_amount,
        JSON.stringify(breakdown),
        notes || String(openRegister.notes || ''),
        now,
        regId,
        companyId
      );

      await tx.run(
        `INSERT INTO cash_movements (id, company_id, register_id, user_id, user_name, type, amount, description, created_at)
         VALUES (?, ?, ?, ?, ?, 'closing', ?, ?, ?)`,
        `cmv_${crypto.randomUUID().slice(0, 10)}`,
        companyId,
        regId,
        req.companyUser!.id,
        req.companyUser!.name,
        closing_amount,
        `Fechamento de caixa · Gaveta ${formatBRLServer(closing_amount)} | Total conferido ${formatBRLServer(totalCounted)}`,
        now
      );
    });

    await logAudit(
      companyId,
      req.companyUser!.name,
      req.companyUser!.role,
      'Fechamento de Caixa',
      `Caixa fechado. Gaveta esperada ${formatBRLServer(expCash)} / Informada ${formatBRLServer(closing_amount)}. Diferença geral ${formatBRLServer(breakdown.total_diff)}.`
    );

    const [register, movements, salesStats] = await Promise.all([
      db.get<Record<string, unknown>>('SELECT * FROM cash_registers WHERE id = ? AND company_id = ?', regId, companyId),
      db.all<Record<string, unknown>>(
        'SELECT * FROM cash_movements WHERE register_id = ? AND company_id = ? ORDER BY created_at ASC',
        regId,
        companyId
      ),
      db.get<{ completed_count: number; completed_total: number; cancelled_count: number }>(
        `SELECT
           COUNT(CASE WHEN status = 'completed' THEN 1 END) as completed_count,
           COALESCE(SUM(CASE WHEN status = 'completed' THEN total ELSE 0 END), 0) as completed_total,
           COUNT(CASE WHEN status = 'cancelled' THEN 1 END) as cancelled_count
         FROM sales WHERE register_id = ? AND company_id = ?`,
        regId,
        companyId
      ),
    ]);

    res.json({
      closed: true,
      register: mapCashRegisterRow(register),
      movements,
      salesSummary: {
        count: Number(salesStats?.completed_count || 0),
        total_amount: Number(salesStats?.completed_total || 0),
        cancelled_count: Number(salesStats?.cancelled_count || 0),
      },
    });
  })
);

companyRouter.get(
  '/cash-register/:id/report',
  requirePerm('cash_register'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const companyId = req.company!.id;
    const regId = String(req.params.id);
    const register = await db.get<Record<string, unknown>>(
      'SELECT * FROM cash_registers WHERE id = ? AND company_id = ?',
      regId,
      companyId
    );

    if (!register) {
      res.status(404).json({ error: 'Turno de caixa não encontrado.' });
      return;
    }

    const [movements, salesStats] = await Promise.all([
      db.all<Record<string, unknown>>(
        'SELECT * FROM cash_movements WHERE register_id = ? AND company_id = ? ORDER BY created_at ASC',
        regId,
        companyId
      ),
      db.get<{ completed_count: number; completed_total: number; cancelled_count: number }>(
        `SELECT
           COUNT(CASE WHEN status = 'completed' THEN 1 END) as completed_count,
           COALESCE(SUM(CASE WHEN status = 'completed' THEN total ELSE 0 END), 0) as completed_total,
           COUNT(CASE WHEN status = 'cancelled' THEN 1 END) as cancelled_count
         FROM sales WHERE register_id = ? AND company_id = ?`,
        regId,
        companyId
      ),
    ]);

    res.json({
      register: mapCashRegisterRow(register),
      movements,
      salesSummary: {
        count: Number(salesStats?.completed_count || 0),
        total_amount: Number(salesStats?.completed_total || 0),
        cancelled_count: Number(salesStats?.cancelled_count || 0),
      },
    });
  })
);

// Sales & POS
companyRouter.get(
  '/sales',
  asyncHandler<ScopedRequest>(async (req, res) => {
    const companyId = req.company!.id;
    const sales = await db.all<Record<string, unknown>>(
      'SELECT * FROM sales WHERE company_id = ? ORDER BY created_at DESC LIMIT 100',
      companyId
    );

    if (sales.length === 0) {
      res.json([]);
      return;
    }

    const saleIds = sales.map((s) => String(s.id));
    const placeholders = saleIds.map(() => '?').join(', ');
    const allItems = await db.all<Record<string, unknown>>(
      `SELECT * FROM sale_items WHERE company_id = ? AND sale_id IN (${placeholders})`,
      companyId,
      ...saleIds
    );

    const itemsBySale = new Map<string, Record<string, unknown>[]>();
    for (const item of allItems) {
      const sid = String(item.sale_id);
      const list = itemsBySale.get(sid);
      if (list) {
        list.push(item);
      } else {
        itemsBySale.set(sid, [item]);
      }
    }

    res.json(
      sales.map((s) => {
        let payment_details = {};
        try {
          payment_details = JSON.parse(String(s.payment_details_json || '{}'));
        } catch {}
        return {
          ...s,
          payment_details,
          items: itemsBySale.get(String(s.id)) || [],
        };
      })
    );
  })
);

companyRouter.post(
  '/sales',
  requirePerm('pos'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const company = req.company!;
    const itemsInput = Array.isArray(req.body?.items) ? req.body.items : [];
    const payment_method =
      typeof req.body?.payment_method === 'string' && req.body.payment_method.trim()
        ? req.body.payment_method.trim()
        : 'Dinheiro';
    const rawDiscount = Number(req.body?.discount ?? 0);
    const discount = Number.isFinite(rawDiscount) && rawDiscount > 0 ? rawDiscount : 0;
    const customer_id = typeof req.body?.customer_id === 'string' && req.body.customer_id ? req.body.customer_id : null;
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
    const payment_details =
      req.body?.payment_details && typeof req.body.payment_details === 'object' ? { ...req.body.payment_details } : {};

    const rawClientSaleId =
      typeof req.body?.client_sale_id === 'string' ? req.body.client_sale_id.trim().slice(0, 80) : '';
    const client_sale_id = rawClientSaleId || null;

    if (client_sale_id) {
      const existingSale = await db.get<Record<string, unknown>>(
        'SELECT * FROM sales WHERE company_id = ? AND client_sale_id = ? LIMIT 1',
        company.id,
        client_sale_id
      );
      if (existingSale) {
        let existingDetails = {};
        try {
          existingDetails = JSON.parse(String(existingSale.payment_details_json || '{}'));
        } catch {}
        const existingItems = await db.all<Record<string, unknown>>(
          'SELECT * FROM sale_items WHERE sale_id = ?',
          String(existingSale.id)
        );
        res.status(200).json({ ...existingSale, payment_details: existingDetails, items: existingItems });
        return;
      }
    }

    if (itemsInput.length === 0) {
      res.status(400).json({ error: 'Adicione ao menos um item ao carrinho para finalizar a venda.' });
      return;
    }

    const currentMonthPrefix = new Date().toISOString().slice(0, 7);
    const [openRegister, custRow, maxNumRow, planRow, monthSalesRow] = await Promise.all([
      db.get<Record<string, unknown>>(
        "SELECT * FROM cash_registers WHERE company_id = ? AND status = 'open' ORDER BY opened_at DESC LIMIT 1",
        company.id
      ),
      customer_id
        ? db.get<{ name: string }>('SELECT name FROM customers WHERE id = ? AND company_id = ?', customer_id, company.id)
        : Promise.resolve(undefined),
      db.get<{ max_num: number }>(
        'SELECT COALESCE(MAX(sale_number), 100) as max_num FROM sales WHERE company_id = ?',
        company.id
      ),
      db.get<{ max_monthly_sales: number }>('SELECT max_monthly_sales FROM plans WHERE id = ?', company.plan_id),
      db.get<{ c: number }>(
        "SELECT COUNT(*) as c FROM sales WHERE company_id = ? AND status = 'completed' AND substr(created_at, 1, 7) = ?",
        company.id,
        currentMonthPrefix
      ),
    ]);

    const maxMonthlySales = Number(planRow?.max_monthly_sales || 0);
    const currentMonthSales = Number(monthSalesRow?.c || 0);
    if (
      maxMonthlySales > 0 &&
      !isUnlimitedLimit(maxMonthlySales) &&
      currentMonthSales >= maxMonthlySales
    ) {
      res.status(403).json({
        error: `Limite mensal do plano atingido (${maxMonthlySales.toLocaleString('pt-BR')} vendas/mês). Faça upgrade para continuar registrando vendas neste mês.`,
        code: 'PLAN_LIMIT_REACHED',
        limitType: 'monthly_sales',
        currentUsage: currentMonthSales,
        maxLimit: maxMonthlySales,
        planId: company.plan_id,
        planName: company.plan_name || company.plan_id,
      });
      return;
    }

    if (company.niche_settings.require_open_register && !openRegister) {
      res.status(400).json({ error: 'É necessário abrir o caixa financeiro antes de registrar vendas.' });
      return;
    }

    const customerName = custRow?.name || null;

    const saleId = `sal_${crypto.randomUUID().slice(0, 10)}`;
    let now = new Date().toISOString();
    if (typeof req.body?.created_at_offline === 'string' && req.body.created_at_offline.trim()) {
      const parsedOfflineDate = new Date(req.body.created_at_offline);
      const diffMs = Date.now() - parsedOfflineDate.getTime();
      if (!Number.isNaN(parsedOfflineDate.getTime()) && diffMs >= -300_000 && diffMs <= 30 * 86400_000) {
        now = parsedOfflineDate.toISOString();
      }
    }

    const sale_number = Number(maxNumRow?.max_num || 100) + 1;

    const productIdsToFetch = Array.from(
      new Set(
        itemsInput
          .map((item: { product_id?: unknown }) => (item?.product_id ? String(item.product_id) : ''))
          .filter(Boolean)
      )
    );

    const productMap = new Map<string, Record<string, unknown>>();
    if (productIdsToFetch.length > 0) {
      const placeholders = productIdsToFetch.map(() => '?').join(', ');
      const prodRows = await db.all<Record<string, unknown>>(
        `SELECT * FROM products WHERE company_id = ? AND active = 1 AND id IN (${placeholders})`,
        company.id,
        ...productIdsToFetch
      );
      for (const p of prodRows) {
        productMap.set(String(p.id), p);
      }
    }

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
        const prod = productMap.get(String(rawItem.product_id));
        if (!prod) {
          res.status(404).json({ error: 'Produto do carrinho não encontrado ou inativo.' });
          return;
        }
        let prodAttrs: Record<string, unknown> = {};
        try {
          const parsedAttrs = JSON.parse(String(prod.attributes_json || '{}'));
          if (parsedAttrs && typeof parsedAttrs === 'object') {
            prodAttrs = parsedAttrs as Record<string, unknown>;
          }
        } catch {
          prodAttrs = {};
        }

        const allowVariablePrice = prodAttrs.allow_variable_price === true;
        let unitPrice = Math.max(0, Number(prod.sale_price || 0));
        if (allowVariablePrice && rawItem?.unit_price !== undefined) {
          const rawVarPrice = Number(rawItem.unit_price);
          if (!Number.isFinite(rawVarPrice) || rawVarPrice <= 0) {
            res.status(400).json({ error: `Informe um valor válido maior que zero para "${String(prod.name)}".` });
            return;
          }
          unitPrice = Number(rawVarPrice.toFixed(2));
        }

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
    const allowDiscount = company.niche_settings.allow_discount !== false;
    const rawMaxDiscountPercent = Number(company.niche_settings.max_discount_percent ?? 100);
    const maxDiscountPercent =
      Number.isFinite(rawMaxDiscountPercent) && rawMaxDiscountPercent >= 0
        ? Math.min(100, rawMaxDiscountPercent)
        : 100;
    const requestedDiscount = allowDiscount ? Math.min(subtotal, Number(discount.toFixed(2))) : 0;
    const maxDiscountAmount = Number(((subtotal * maxDiscountPercent) / 100).toFixed(2));
    if (allowDiscount && maxDiscountPercent < 100 && requestedDiscount > maxDiscountAmount + 0.01) {
      res.status(400).json({
        error: `O desconto máximo permitido pela loja é ${maxDiscountPercent}% (até R$ ${maxDiscountAmount.toFixed(2)}).`,
      });
      return;
    }
    const finalDiscount = Math.min(requestedDiscount, maxDiscountAmount);
    const netAfterDiscount = Number((subtotal - finalDiscount).toFixed(2));

    const rawFeePercent = Number(payment_details?.card_fee_percent || 0);
    const cardFeePercent =
      Number.isFinite(rawFeePercent) && rawFeePercent > 0 && rawFeePercent <= 25
        ? Number(rawFeePercent.toFixed(2))
        : 0;
    const cardFeeMode = payment_details?.card_fee_mode === 'simple' ? 'simple' : 'gross_up';

    let cardFeeAmount = 0;
    if (cardFeePercent > 0 && netAfterDiscount > 0) {
      if (cardFeeMode === 'gross_up') {
        const grossTotal = Number((netAfterDiscount / (1 - cardFeePercent / 100)).toFixed(2));
        cardFeeAmount = Number((grossTotal - netAfterDiscount).toFixed(2));
      } else {
        cardFeeAmount = Number((netAfterDiscount * (cardFeePercent / 100)).toFixed(2));
      }
      payment_details.card_fee_percent = cardFeePercent;
      payment_details.card_fee_amount = cardFeeAmount;
      payment_details.card_fee_mode = cardFeeMode;
    } else {
      delete payment_details.card_fee_percent;
      delete payment_details.card_fee_amount;
      delete payment_details.card_fee_mode;
    }

    const total = Number((netAfterDiscount + cardFeeAmount).toFixed(2));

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
      if (Math.abs(mixedSum - total) > 0.05) {
        res.status(400).json({
          error: `A soma do Valor Misto (R$ ${mixedSum.toFixed(2)}) deve ser igual ao total da venda (R$ ${total.toFixed(2)}).`,
        });
        return;
      }
      payment_details.mixed_payments = normalizedMixed;
    }

    const crediarioAmount =
      normalizedMixed.length > 0
        ? Number(
            normalizedMixed
              .filter((part) => isCrediarioMethod(part.method))
              .reduce((sum, part) => sum + part.amount, 0)
              .toFixed(2)
          )
        : isCrediarioMethod(payment_method)
          ? total
          : 0;

    if (crediarioAmount > 0 && !customer_id) {
      res.status(400).json({ error: 'Selecione um cliente cadastrado para registrar vendas no Crediário / Fiado.' });
      return;
    }
    if (company.niche_settings.require_customer_on_sale && !customer_id) {
      res.status(400).json({ error: 'Esta loja exige selecionar um cliente para finalizar a venda.' });
      return;
    }

    await db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO sales (id, company_id, register_id, user_id, user_name, customer_id, customer_name, client_sale_id, sale_number, subtotal, discount, total, payment_method, payment_details_json, status, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)`,
        saleId,
        company.id,
        openRegister ? String(openRegister.id) : null,
        req.companyUser!.id,
        req.companyUser!.name,
        customer_id,
        customerName,
        client_sale_id,
        sale_number,
        subtotal,
        finalDiscount,
        total,
        payment_method,
        JSON.stringify(payment_details),
        notes,
        now
      );

      for (const item of resolvedItems) {
        await tx.run(
          `INSERT INTO sale_items (id, company_id, sale_id, product_id, product_name, unit, quantity, unit_price, total_price)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
          await tx.run(
            'UPDATE products SET stock_qty = ? WHERE id = ? AND company_id = ?',
            newQty,
            item.product_id,
            company.id
          );
          await tx.run(
            `INSERT INTO stock_movements (id, company_id, product_id, user_id, user_name, type, quantity, previous_qty, new_qty, reason, created_at)
             VALUES (?, ?, ?, ?, ?, 'sale', ?, ?, ?, ?, ?)`,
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
        await tx.run(
          'UPDATE customers SET total_spent = total_spent + ?, visits_count = visits_count + 1, credit_balance = credit_balance + ? WHERE id = ? AND company_id = ?',
          total,
          crediarioAmount,
          customer_id,
          company.id
        );
      }

      if (openRegister) {
        const regId = String(openRegister.id);
        const applyRegisterPart = async (methodName: string, amountVal: number) => {
          const pmLower = methodName.toLowerCase();
          if (pmLower.includes('dinheiro')) {
            await tx.run(
              'UPDATE cash_registers SET total_sales_cash = total_sales_cash + ?, expected_amount = expected_amount + ? WHERE id = ?',
              amountVal,
              amountVal,
              regId
            );
          } else if (pmLower.includes('pix')) {
            await tx.run('UPDATE cash_registers SET total_sales_pix = total_sales_pix + ? WHERE id = ?', amountVal, regId);
          } else if (isCrediarioMethod(pmLower)) {
            await tx.run(
              'UPDATE cash_registers SET total_sales_crediario = total_sales_crediario + ? WHERE id = ?',
              amountVal,
              regId
            );
          } else if (pmLower.includes('débito') || pmLower.includes('debito')) {
            await tx.run(
              'UPDATE cash_registers SET total_sales_debit = total_sales_debit + ?, total_sales_card = total_sales_card + ? WHERE id = ?',
              amountVal,
              amountVal,
              regId
            );
          } else {
            await tx.run(
              'UPDATE cash_registers SET total_sales_credit = total_sales_credit + ?, total_sales_card = total_sales_card + ? WHERE id = ?',
              amountVal,
              amountVal,
              regId
            );
          }
        };

        if (normalizedMixed.length > 0) {
          for (const part of normalizedMixed) {
            await applyRegisterPart(part.method, part.amount);
          }
        } else {
          await applyRegisterPart(payment_method, total);
        }

        const movementLabel =
          normalizedMixed.length > 0
            ? `Venda #${sale_number} (Valor Misto: ${normalizedMixed
                .map((p) => `${p.method} R$ ${p.amount.toFixed(2)}`)
                .join(' + ')})`
            : `Venda #${sale_number} (${payment_method})`;

        await tx.run(
          `INSERT INTO cash_movements (id, company_id, register_id, user_id, user_name, type, amount, description, created_at)
           VALUES (?, ?, ?, ?, ?, 'sale', ?, ?, ?)`,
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

    await logAudit(
      company.id,
      req.companyUser!.name,
      req.companyUser!.role,
      'Venda Realizada',
      `Venda #${sale_number} finalizada em ${payment_method} · Total R$ ${total.toFixed(2)}${client_sale_id ? ' (sincronizada do modo offline)' : ''}.`
    );

    const [createdSale, createdItems] = await Promise.all([
      db.get<Record<string, unknown>>('SELECT * FROM sales WHERE id = ?', saleId),
      db.all<Record<string, unknown>>('SELECT * FROM sale_items WHERE sale_id = ?', saleId),
    ]);
    res.status(201).json({ ...createdSale, payment_details, items: createdItems });
  })
);

companyRouter.post(
  '/sales/:id/cancel',
  requirePerm('reports'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const companyId = req.company!.id;
    const sale = await db.get<Record<string, unknown>>(
      'SELECT * FROM sales WHERE id = ? AND company_id = ?',
      req.params.id,
      companyId
    );
    if (!sale) {
      res.status(404).json({ error: 'Venda não encontrada.' });
      return;
    }
    if (sale.status === 'cancelled') {
      res.status(400).json({ error: 'Esta venda já está cancelada.' });
      return;
    }

    let saleDetails: { mixed_payments?: Array<{ method: string; amount: number }> } = {};
    try {
      saleDetails = JSON.parse(String(sale.payment_details_json || '{}'));
    } catch {}
    const saleMixed = Array.isArray(saleDetails.mixed_payments) ? saleDetails.mixed_payments : [];
    const crediarioToReverse =
      saleMixed.length > 0
        ? Number(
            saleMixed
              .filter((part) => isCrediarioMethod(String(part.method || '')))
              .reduce((sum, part) => sum + Number(part.amount || 0), 0)
              .toFixed(2)
          )
        : isCrediarioMethod(String(sale.payment_method || ''))
          ? Number(sale.total || 0)
          : 0;

    const items = await db.all<{ product_id: string | null; quantity: number }>(
      'SELECT * FROM sale_items WHERE sale_id = ? AND company_id = ?',
      req.params.id,
      companyId
    );
    const now = new Date().toISOString();

    await db.transaction(async (tx) => {
      await tx.run("UPDATE sales SET status = 'cancelled' WHERE id = ? AND company_id = ?", req.params.id, companyId);

      if (sale.customer_id && crediarioToReverse > 0) {
        await tx.run(
          'UPDATE customers SET credit_balance = MAX(0, ROUND(credit_balance - ?, 2)) WHERE id = ? AND company_id = ?',
          crediarioToReverse,
          String(sale.customer_id),
          companyId
        );
      }

      for (const item of items) {
        if (item.product_id) {
          const prod = await tx.get<{ stock_qty: number; item_type: string }>(
            'SELECT stock_qty, item_type FROM products WHERE id = ? AND company_id = ?',
            item.product_id,
            companyId
          );
          if (prod && prod.item_type === 'product') {
            const prev = Number(prod.stock_qty);
            const nextQty = Number((prev + item.quantity).toFixed(3));
            await tx.run(
              'UPDATE products SET stock_qty = ? WHERE id = ? AND company_id = ?',
              nextQty,
              item.product_id,
              companyId
            );
            await tx.run(
              `INSERT INTO stock_movements (id, company_id, product_id, user_id, user_name, type, quantity, previous_qty, new_qty, reason, created_at)
               VALUES (?, ?, ?, ?, ?, 'entry', ?, ?, ?, ?, ?)`,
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

    await logAudit(
      companyId,
      req.companyUser!.name,
      req.companyUser!.role,
      'Venda Cancelada',
      `Venda #${sale.sale_number} cancelada com estorno de estoque.`
    );
    res.json({ cancelled: true });
  })
);

// Reports
companyRouter.get(
  '/reports',
  requirePerm('reports'),
  asyncHandler<ScopedRequest>(async (req, res) => {
    const companyId = req.company!.id;
    const days = Math.min(365, Math.max(1, Number(req.query.days || 30)));
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    const cutoffIso = cutoff.toISOString();

    const [summary, byPayment, byEmployee, byCategory, dailySeries, topProducts] = await Promise.all([
      db.get<Record<string, unknown>>(
        `SELECT COUNT(*) as total_sales,
          COALESCE(SUM(total), 0) as total_revenue,
          COALESCE(SUM(discount), 0) as total_discounts,
          COALESCE(AVG(total), 0) as avg_ticket
         FROM sales
         WHERE company_id = ? AND status = 'completed' AND created_at >= ?`,
        companyId,
        cutoffIso
      ),
      db.all<Record<string, unknown>>(
        `SELECT payment_method, COUNT(*) as count, COALESCE(SUM(total), 0) as total
         FROM sales
         WHERE company_id = ? AND status = 'completed' AND created_at >= ?
         GROUP BY payment_method
         ORDER BY total DESC`,
        companyId,
        cutoffIso
      ),
      db.all<Record<string, unknown>>(
        `SELECT user_name, COUNT(*) as sales_count, COALESCE(SUM(total), 0) as revenue
         FROM sales
         WHERE company_id = ? AND status = 'completed' AND created_at >= ?
         GROUP BY user_name
         ORDER BY revenue DESC`,
        companyId,
        cutoffIso
      ),
      db.all<Record<string, unknown>>(
        `SELECT COALESCE(c.name, 'Sem categoria') as category_name,
          SUM(si.quantity) as items_sold,
          COALESCE(SUM(si.total_price), 0) as revenue
         FROM sale_items si
         JOIN sales s ON si.sale_id = s.id
         LEFT JOIN products p ON si.product_id = p.id
         LEFT JOIN categories c ON p.category_id = c.id
         WHERE si.company_id = ? AND s.status = 'completed' AND s.created_at >= ?
         GROUP BY category_name
         ORDER BY revenue DESC`,
        companyId,
        cutoffIso
      ),
      db.all<Record<string, unknown>>(
        `SELECT substr(created_at, 1, 10) as date, COUNT(*) as count, COALESCE(SUM(total), 0) as revenue
         FROM sales
         WHERE company_id = ? AND status = 'completed' AND created_at >= ?
         GROUP BY substr(created_at, 1, 10)
         ORDER BY date ASC`,
        companyId,
        cutoffIso
      ),
      db.all<Record<string, unknown>>(
        `SELECT si.product_name,
          MAX(si.unit) as unit,
          SUM(si.quantity) as quantity_sold,
          COALESCE(SUM(si.total_price), 0) as revenue
         FROM sale_items si
         JOIN sales s ON si.sale_id = s.id
         WHERE si.company_id = ? AND s.status = 'completed' AND s.created_at >= ?
         GROUP BY si.product_name
         ORDER BY quantity_sold DESC, revenue DESC
         LIMIT 10`,
        companyId,
        cutoffIso
      ),
    ]);

    res.json({
      days,
      summary,
      byPayment,
      byEmployee,
      byCategory,
      dailySeries,
      topProducts,
    });
  })
);

// Company Settings & Branding
companyRouter.patch(
  '/settings',
  requirePerm('settings'),
  asyncHandler<ScopedRequest>(async (req, res) => {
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
    let segment: BusinessSegment = current.segment;
    if (req.body?.segment !== undefined) {
      const rawSegment = typeof req.body.segment === 'string' ? req.body.segment.trim() : '';
      if (!VALID_SEGMENTS.has(rawSegment as BusinessSegment)) {
        res.status(400).json({ error: 'Segmento informado é inválido.' });
        return;
      }
      segment = rawSegment as BusinessSegment;
    }
    const theme_color = typeof req.body?.theme_color === 'string' ? req.body.theme_color : current.theme_color;
    const logo_initials =
      typeof req.body?.logo_initials === 'string' && req.body.logo_initials.trim()
        ? req.body.logo_initials.trim().slice(0, 3).toUpperCase()
        : current.logo_initials;
    let logo_url = current.logo_url || '';
    if (req.body?.logo_url !== undefined) {
      const logoCheck = sanitizeCompanyLogoInput(req.body.logo_url);
      if (logoCheck.ok === false) {
        res.status(400).json({ error: logoCheck.error });
        return;
      }
      logo_url = logoCheck.value || '';
    }
    const receipt_footer =
      typeof req.body?.receipt_footer === 'string' ? req.body.receipt_footer.trim() : current.receipt_footer;
    const payment_methods = Array.isArray(req.body?.payment_methods)
      ? req.body.payment_methods.filter((x: unknown) => typeof x === 'string' && x.trim())
      : current.payment_methods;
    const sidebar_order = Array.isArray(req.body?.sidebar_order) ? req.body.sidebar_order : current.sidebar_order;
    const niche_settings = req.body?.niche_settings
      ? { ...current.niche_settings, ...req.body.niche_settings }
      : current.niche_settings;

    await ensureCompanyLogoColumn();

    await db.run(
      `UPDATE companies
       SET name = ?, trade_name = ?, document = ?, phone = ?, email = ?, address = ?, segment = ?,
           theme_color = ?, logo_initials = ?, logo_url = ?, receipt_footer = ?, payment_methods_json = ?, sidebar_order_json = ?, niche_settings_json = ?
       WHERE id = ?`,
      name,
      trade_name,
      document,
      phone,
      email,
      address,
      segment,
      theme_color,
      logo_initials,
      logo_url,
      receipt_footer,
      JSON.stringify(payment_methods),
      JSON.stringify(sidebar_order),
      JSON.stringify(niche_settings),
      current.id
    );

    await logAudit(
      current.id,
      req.companyUser!.name,
      req.companyUser!.role,
      'Configurações Salvas',
      'Personalização e parâmetros de nicho atualizados.'
    );

    const updatedRow = await db.get<Record<string, unknown>>(
      'SELECT c.*, p.name as plan_name, p.max_monthly_sales as max_monthly_sales FROM companies c LEFT JOIN plans p ON c.plan_id = p.id WHERE c.id = ?',
      current.id
    );

    res.json(mapCompanyRow(updatedRow!));
  })
);

// Self-service LGPD Company Account & Data Deletion (Owner only, with password confirmation)
companyRouter.post(
  '/delete-account',
  asyncHandler<ScopedRequest>(async (req, res) => {
    if (req.auth?.impersonating) {
      res.status(403).json({ error: 'Não é permitido excluir a conta em modo de suporte Master.' });
      return;
    }

    if (req.companyUser?.role !== 'owner') {
      res.status(403).json({ error: 'Somente o usuário proprietário pode excluir a conta e os dados da empresa.' });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const confirmation = typeof req.body?.confirmation === 'string' ? req.body.confirmation.trim().toUpperCase() : '';

    if (confirmation !== 'EXCLUIR') {
      res.status(400).json({ error: 'Digite exatamente EXCLUIR no campo de confirmação.' });
      return;
    }

    if (!password) {
      res.status(400).json({ error: 'Informe sua senha atual de proprietário para confirmar a exclusão.' });
      return;
    }

    const companyId = req.company!.id;
    const ownerId = req.companyUser.id;

    const ownerRow = await db.get<{ password_hash: string; password_salt: string }>(
      'SELECT password_hash, password_salt FROM users WHERE id = ? AND company_id = ?',
      ownerId,
      companyId
    );

    if (!ownerRow || !verifyPassword(password, ownerRow.password_hash, ownerRow.password_salt)) {
      res.status(401).json({ error: 'Senha atual incorreta. A exclusão não foi autorizada.' });
      return;
    }

    await db.transaction(async (tx) => {
      await tx.run('DELETE FROM audit_logs WHERE company_id = ?', companyId);
      await tx.run('DELETE FROM mp_webhook_events WHERE company_id = ?', companyId);
      await tx.run('DELETE FROM companies WHERE id = ?', companyId);
      await logAudit(
        null,
        'Titular LGPD',
        'owner',
        'Exclusão de Conta e Dados',
        `Conta empresarial ${companyId} excluída definitivamente pelo proprietário.`,
        tx
      );
    });

    clearSessionCookie(res);
    res.json({
      deleted: true,
      message: 'Conta empresarial e dados operacionais excluídos com sucesso.',
    });
  })
);

// ─────────────────────────────────────────────────────────────────────────────
// Company Plan Subscriptions & Renewals — PIX-only via Mercado Pago
// ─────────────────────────────────────────────────────────────────────────────
companyRouter.post(
  '/plan/checkout',
  planPixCheckoutLimiter,
  asyncHandler<ScopedRequest>(async (req, res) => {
    const company = req.company!;
    const user = req.companyUser!;
    const canManage =
      Boolean(req.auth?.impersonating) ||
      user.role === 'owner' ||
      user.role === 'manager' ||
      Boolean(user.permissions.settings);

    if (!canManage) {
      res.status(403).json({ error: 'Somente proprietários ou gerentes podem assinar ou renovar o plano.' });
      return;
    }

    const rawPlanId =
      typeof req.body?.plan_id === 'string'
        ? req.body.plan_id.trim()
        : typeof req.body?.planId === 'string'
          ? req.body.planId.trim()
          : '';
    const targetPlanId = rawPlanId || company.plan_id;

    if (!isValidEntityId(targetPlanId)) {
      res.status(400).json({ error: 'Identificador de plano inválido.' });
      return;
    }

    const rawAction = typeof req.body?.action === 'string' ? req.body.action.trim().toLowerCase() : '';
    const action: 'subscribe' | 'renew' =
      rawAction === 'renew' || (rawAction !== 'subscribe' && targetPlanId === company.plan_id)
        ? 'renew'
        : 'subscribe';

    await ensureCompanyPlanOrdersSchema();

    const planRow = await db.get<Record<string, unknown>>(
      'SELECT * FROM plans WHERE id = ?',
      targetPlanId
    );
    if (!planRow) {
      res.status(404).json({ error: 'Plano selecionado não encontrado.' });
      return;
    }

    const plan = mapPlanRow(planRow);
    const amountBrl = Number(Number(plan.price_monthly || 0).toFixed(2));
    if (!Number.isFinite(amountBrl) || amountBrl <= 0) {
      res.status(400).json({ error: 'O plano selecionado não possui valor mensal válido para cobrança PIX.' });
      return;
    }

    const orderId = `cpord_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const nowIso = new Date().toISOString();

    await db.run(
      `INSERT INTO company_plan_orders (
         id, company_id, plan_id, action, amount_brl,
         mp_payment_id, status, qr_code, qr_code_base64, expires_at, created_at, approved_at
       ) VALUES (?, ?, ?, ?, ?, NULL, 'pending', '', '', NULL, ?, NULL)`,
      orderId,
      company.id,
      plan.id,
      action,
      amountBrl,
      nowIso
    );

    try {
      const mpPix = await createCompanyPlanPixPayment({
        orderId,
        company,
        plan,
        action,
        amountBrl,
        req,
      });

      await db.run(
        `UPDATE company_plan_orders
         SET mp_payment_id = ?, qr_code = ?, qr_code_base64 = ?, expires_at = ?
         WHERE id = ?`,
        mpPix.mpPaymentId,
        mpPix.qrCode,
        mpPix.qrCodeBase64,
        mpPix.expiresAt,
        orderId
      );

      const savedRow = await db.get<Record<string, unknown>>(
        `SELECT o.*, p.name as plan_name
         FROM company_plan_orders o
         LEFT JOIN plans p ON o.plan_id = p.id
         WHERE o.id = ? AND o.company_id = ?`,
        orderId,
        company.id
      );
      const order = mapCompanyPlanOrderRow(savedRow!);

      res.status(201).json({
        order_id: order.id,
        status: order.status,
        plan_id: order.plan_id,
        plan_name: plan.name,
        action: order.action,
        amount_brl: order.amount_brl,
        mp_payment_id: order.mp_payment_id,
        qr_code: order.qr_code,
        qr_code_base64: order.qr_code_base64,
        expires_at: order.expires_at,
        order,
      });
    } catch (err) {
      await db.run(
        `UPDATE company_plan_orders SET status = 'cancelled' WHERE id = ? AND status = 'pending'`,
        orderId
      );
      if (err instanceof MercadoPagoError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      safeLogError('COMPANY_PLAN_PIX_CHECKOUT_ERROR', err, { orderId, companyId: company.id, planId: plan.id });
      res.status(502).json({ error: 'Não foi possível gerar a cobrança PIX no Mercado Pago.' });
    }
  })
);

companyRouter.get(
  '/plan/orders/:id',
  asyncHandler<ScopedRequest>(async (req, res) => {
    const company = req.company!;
    const orderId = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
    if (!orderId || !isValidEntityId(orderId)) {
      res.status(400).json({ error: 'Identificador do pedido inválido.' });
      return;
    }

    await ensureCompanyPlanOrdersSchema();

    const row = await db.get<Record<string, unknown>>(
      `SELECT o.*, p.name as plan_name
       FROM company_plan_orders o
       LEFT JOIN plans p ON o.plan_id = p.id
       WHERE o.id = ? AND o.company_id = ?`,
      orderId,
      company.id
    );
    if (!row) {
      res.status(404).json({ error: 'Pedido de plano não encontrado.' });
      return;
    }

    let order = mapCompanyPlanOrderRow(row);
    let newlyApproved = false;
    let companySnap = await getCompanySubscriptionSnapshot(company.id);

    // Opportunistically sync pending orders with Mercado Pago API
    if (order.status === 'pending' && order.mp_payment_id) {
      try {
        const settled = await settleCompanyPlanPayment(order.mp_payment_id);
        if (settled.handled) {
          order = settled.order;
          newlyApproved = settled.newlyApproved;
          if (settled.company) {
            companySnap = settled.company;
          }
        }
      } catch (err) {
        safeLogWarn('COMPANY_PLAN_ORDER_SYNC_WARN', 'Não foi possível sincronizar status PIX do plano agora.', {
          orderId: order.id,
          companyId: company.id,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    }

    res.json({
      order,
      company: companySnap,
      newly_approved: newlyApproved,
    });
  })
);
