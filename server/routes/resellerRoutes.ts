import { Router } from 'express';
import { type AuthenticatedRequest, requireAuth, requireReseller } from '../auth.js';
import {
  db,
  ensureCompanyResellerColumn,
  logAudit,
  mapResellerCommissionRow,
  mapResellerRow,
} from '../db.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const resellerRouter = Router();
resellerRouter.use(requireAuth, requireReseller);

resellerRouter.get(
  '/dashboard',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const reseller = req.reseller!;
    await ensureCompanyResellerColumn();

    const [companyRows, commissionRows] = await Promise.all([
      db.all<Record<string, unknown>>(
        `SELECT c.id, c.trade_name, c.name, c.segment, c.status,
                c.subscription_status, c.subscription_expires_at, c.created_at,
                p.name as plan_name
         FROM companies c
         LEFT JOIN plans p ON c.plan_id = p.id
         WHERE c.reseller_id = ?
         ORDER BY c.created_at DESC`,
        reseller.id
      ),
      db.all<Record<string, unknown>>(
        `SELECT rc.*, c.trade_name as company_name
         FROM reseller_commissions rc
         LEFT JOIN companies c ON rc.company_id = c.id
         WHERE rc.reseller_id = ?
         ORDER BY rc.competencia DESC, rc.created_at DESC`,
        reseller.id
      ),
    ]);

    const commissions = commissionRows.map(mapResellerCommissionRow);
    const activeCompanies = companyRows.filter((r) => String(r.status || '') === 'active').length;
    const pendingTotal = commissions
      .filter((c) => c.status === 'pendente')
      .reduce((acc, c) => acc + c.valor_comissao, 0);
    const paidTotal = commissions
      .filter((c) => c.status === 'pago')
      .reduce((acc, c) => acc + c.valor_comissao, 0);

    res.json({
      reseller,
      summary: {
        total_companies: companyRows.length,
        active_companies: activeCompanies,
        pending_commission_total: Number(pendingTotal.toFixed(2)),
        paid_commission_total: Number(paidTotal.toFixed(2)),
      },
      companies: companyRows.map((row) => ({
        id: String(row.id),
        trade_name: String(row.trade_name || ''),
        name: String(row.name || ''),
        segment: String(row.segment || 'variedades'),
        status: String(row.status || 'active'),
        plan_name: row.plan_name ? String(row.plan_name) : '',
        subscription_status: String(row.subscription_status || 'active'),
        subscription_expires_at: row.subscription_expires_at ? String(row.subscription_expires_at) : null,
        created_at: String(row.created_at),
      })),
      commissions,
    });
  })
);

resellerRouter.patch(
  '/pix',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const reseller = req.reseller!;
    const pix_key =
      typeof req.body?.pix_key === 'string' ? req.body.pix_key.trim().slice(0, 160) : reseller.pix_key;
    const pix_holder_name =
      typeof req.body?.pix_holder_name === 'string'
        ? req.body.pix_holder_name.trim().slice(0, 120)
        : reseller.pix_holder_name;
    const phone =
      typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 40) : reseller.phone;

    const now = new Date().toISOString();
    await db.run(
      `UPDATE resellers
       SET pix_key = ?, pix_holder_name = ?, phone = ?, updated_at = ?
       WHERE id = ?`,
      pix_key,
      pix_holder_name,
      phone,
      now,
      reseller.id
    );

    await logAudit(
      null,
      `${reseller.name} (${reseller.email})`,
      'reseller',
      'Dados PIX do Revendedor Atualizados',
      `Revendedor "${reseller.name}" atualizou seus dados de repasse PIX.`
    );

    const updated = await db.get<Record<string, unknown>>(
      'SELECT * FROM resellers WHERE id = ?',
      reseller.id
    );
    res.json({ reseller: mapResellerRow(updated!) });
  })
);
