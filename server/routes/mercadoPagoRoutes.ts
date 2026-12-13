import { Router } from 'express';
import { type AuthenticatedRequest, requireAuth, requireMaster } from '../auth.js';
import { db } from '../db.js';
import { createRateLimiter } from '../middleware/security.js';
import {
  type BillingType,
  type CheckoutOperationType,
  MercadoPagoError,
  checkMercadoPagoCredentialStatus,
  createMercadoPagoCharge,
  processMercadoPagoResource,
  verifyInvoiceByExternalReference,
  verifyMercadoPagoWebhookSignature,
} from '../services/mercadoPagoService.js';
import { subscriptionStore } from '../services/subscriptionStore.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { isValidEntityId, isValidMpResourceId, safeLogError, safeLogInfo, safeLogWarn } from '../utils/safeLog.js';

export const mercadoPagoRouter = Router();

const billingReadLimiter = createRateLimiter({
  name: 'mp_subscription_read',
  windowMs: 60_000,
  maxRequests: 60,
});

const checkoutRateLimiter = createRateLimiter({
  name: 'mp_create_checkout',
  windowMs: 60_000,
  maxRequests: 20,
});

const verifyRateLimiter = createRateLimiter({
  name: 'mp_verify_invoice',
  windowMs: 60_000,
  maxRequests: 30,
});

const webhookRateLimiter = createRateLimiter({
  name: 'mp_webhook',
  windowMs: 60_000,
  maxRequests: 120,
});

type AccessCheckResult =
  | {
      ok: true;
      companyId: string;
      canManage: boolean;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

async function resolveAndVerifyCompanyAccess(
  req: AuthenticatedRequest,
  requestedCompanyId?: string
): Promise<AccessCheckResult> {
  if (!req.auth) {
    return { ok: false, status: 401, error: 'Sessão não autenticada.' };
  }

  if (requestedCompanyId !== undefined && !isValidEntityId(requestedCompanyId)) {
    return { ok: false, status: 400, error: 'Identificador da empresa inválido.' };
  }

  if (req.auth.mode === 'master') {
    if (!requestedCompanyId) {
      return { ok: false, status: 403, error: 'Informe uma empresa válida para esta operação.' };
    }
    const company = await subscriptionStore.getCompanyById(requestedCompanyId);
    if (!company) {
      return { ok: false, status: 404, error: 'Empresa não encontrada.' };
    }
    return { ok: true, companyId: requestedCompanyId, canManage: true };
  }

  if (req.auth.mode === 'company' && req.auth.companyId) {
    if (!isValidEntityId(req.auth.companyId)) {
      return { ok: false, status: 403, error: 'Empresa associada à sessão é inválida.' };
    }
    if (requestedCompanyId && requestedCompanyId !== req.auth.companyId) {
      safeLogWarn('MP_TENANT_MISMATCH', 'Tentativa de acesso cruzado entre empresas na assinatura.', {
        authCompanyId: req.auth.companyId,
        requestedCompanyId,
      });
      return { ok: false, status: 403, error: 'Empresa não autorizada para esta operação.' };
    }

    const company = await subscriptionStore.getCompanyById(req.auth.companyId);
    if (!company) {
      return { ok: false, status: 404, error: 'Empresa não encontrada.' };
    }

    if (req.auth.impersonating) {
      return { ok: true, companyId: company.id, canManage: true };
    }

    if (company.status !== 'active') {
      return { ok: false, status: 403, error: 'Empresa suspensa ou bloqueada.' };
    }

    const userRow = await db.get<{ id: string; role: string; active: number }>(
      'SELECT id, role, active FROM users WHERE id = ? AND company_id = ?',
      req.auth.userId,
      company.id
    );

    if (!userRow || !userRow.active) {
      return { ok: false, status: 403, error: 'Usuário desativado ou sem vínculo ativo com a empresa.' };
    }

    const canManage = userRow.role === 'owner' || userRow.role === 'manager';
    return { ok: true, companyId: company.id, canManage };
  }

  return { ok: false, status: 403, error: 'Acesso negado à assinatura desta empresa.' };
}

mercadoPagoRouter.get(
  '/credential-status',
  requireAuth,
  billingReadLimiter,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    if (!req.auth) {
      res.status(401).json({ error: 'Sessão não autenticada.' });
      return;
    }
    if (req.auth.mode !== 'master') {
      const requestedId = typeof req.query.companyId === 'string' ? req.query.companyId.trim() : undefined;
      const access = await resolveAndVerifyCompanyAccess(req, requestedId);
      if (access.ok === false) {
        res.status(access.status).json({ error: access.error });
        return;
      }
      if (!access.canManage) {
        res.status(403).json({ error: 'Permissão insuficiente.' });
        return;
      }
    }
    const status = await checkMercadoPagoCredentialStatus();
    res.json(status);
  })
);

mercadoPagoRouter.get(
  '/subscription',
  requireAuth,
  billingReadLimiter,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const requestedId = typeof req.query.companyId === 'string' ? req.query.companyId.trim() : undefined;
    const access = await resolveAndVerifyCompanyAccess(req, requestedId);

    if (access.ok === false) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const company = await subscriptionStore.ensureActiveCompanyExpiry(access.companyId);
    if (!company) {
      res.status(404).json({ error: 'Empresa não encontrada.' });
      return;
    }

    const plans = await subscriptionStore.listPlans();
    const currentPlan = plans.find((p) => p.id === company.plan_id) || null;
    const invoices = await subscriptionStore.listInvoicesByCompany(company.id, 30);

    res.json({
      company: {
        id: company.id,
        trade_name: company.trade_name,
        plan_id: company.plan_id,
        plan_name: currentPlan?.name || company.plan_name || company.plan_id,
        subscription_status: company.subscription_status || 'active',
        subscription_expires_at: company.subscription_expires_at || null,
        max_users: company.max_users,
        max_products: company.max_products,
        subscription_synced_at: company.subscription_synced_at || null,
      },
      plans,
      invoices,
    });
  })
);

mercadoPagoRouter.post(
  '/create-checkout',
  requireAuth,
  checkoutRateLimiter,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    try {
      const requestedId =
        req.body?.companyId !== undefined
          ? typeof req.body.companyId === 'string'
            ? req.body.companyId.trim()
            : ''
          : undefined;

      const access = await resolveAndVerifyCompanyAccess(req, requestedId);
      if (access.ok === false) {
        res.status(access.status).json({ error: access.error });
        return;
      }

      if (!access.canManage) {
        res.status(403).json({ error: 'Somente proprietários ou gerentes podem gerenciar a assinatura.' });
        return;
      }

      const planId = typeof req.body?.planId === 'string' ? req.body.planId.trim() : '';
      if (!isValidEntityId(planId)) {
        res.status(400).json({ error: 'Identificador de plano inválido.' });
        return;
      }

      const rawType = req.body?.billingType !== undefined ? String(req.body.billingType).trim() : 'checkout';
      if (rawType !== 'pix' && rawType !== 'recurring' && rawType !== 'checkout') {
        res.status(400).json({ error: 'Tipo de cobrança inválido. Use pix, checkout ou recurring.' });
        return;
      }
      const billingType: BillingType = rawType;

      if (
        req.body?.amount !== undefined ||
        req.body?.price !== undefined ||
        req.body?.price_monthly !== undefined ||
        req.body?.total !== undefined ||
        req.body?.unit_price !== undefined
      ) {
        safeLogWarn('MP_CLIENT_PRICE_IGNORED', 'Cliente enviou campo de preço em create-checkout; valor ignorado.', {
          companyId: access.companyId,
          planId,
        });
      }

      const company = await subscriptionStore.getCompanyById(access.companyId);
      if (!company) {
        res.status(404).json({ error: 'Empresa não encontrada.' });
        return;
      }

      const plan = await subscriptionStore.getPlanById(planId);
      if (!plan) {
        res.status(404).json({ error: 'Plano selecionado não encontrado.' });
        return;
      }

      const rawOperation =
        req.body?.operationType !== undefined ? String(req.body.operationType).trim() : 'subscription';
      const operationType: CheckoutOperationType =
        rawOperation === 'renewal' || rawOperation === 'upgrade' ? rawOperation : 'subscription';

      const invoice = await createMercadoPagoCharge({ company, plan, billingType, operationType, req });
      res.status(201).json({
        checkoutUrl: invoice.checkout_url || null,
        init_point: invoice.checkout_url || null,
        invoice,
        ...(billingType === 'pix'
          ? {
              pix: {
                id: invoice.mp_payment_id,
                payment_id: invoice.mp_payment_id,
                status: invoice.status,
                qr_code: invoice.pix_qr_code,
                qr_code_base64: invoice.pix_qr_code_base64 || '',
                ticket_url: invoice.checkout_url,
                expiration: invoice.pix_expiration,
              },
            }
          : {}),
      });
    } catch (err) {
      if (err instanceof MercadoPagoError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      safeLogError('MP_CHECKOUT_ERROR', err);
      res.status(500).json({ error: 'Erro ao criar cobrança no Mercado Pago.' });
    }
  })
);

mercadoPagoRouter.post(
  '/verify-invoice/:invoiceId',
  requireAuth,
  verifyRateLimiter,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    try {
      const invoiceId = String(req.params.invoiceId || '').trim();
      if (!isValidEntityId(invoiceId)) {
        res.status(400).json({ error: 'Identificador de fatura inválido.' });
        return;
      }

      const invoice = await subscriptionStore.getInvoiceById(invoiceId);
      if (!invoice) {
        res.status(404).json({ error: 'Fatura não encontrada.' });
        return;
      }

      const access = await resolveAndVerifyCompanyAccess(req, invoice.company_id);
      if (access.ok === false) {
        res.status(access.status).json({ error: access.error });
        return;
      }

      if (!access.canManage) {
        res.status(403).json({ error: 'Permissão insuficiente para verificar esta fatura.' });
        return;
      }

      if (invoice.mp_payment_id) {
        const outcome = await processMercadoPagoResource({
          topic: 'payment',
          resourceId: invoice.mp_payment_id,
          action: 'manual_verify',
        });
        res.json({
          verified: true,
          outcome,
          invoice: await subscriptionStore.getInvoiceById(invoice.id),
        });
        return;
      }

      if (invoice.mp_preapproval_id) {
        const outcome = await processMercadoPagoResource({
          topic: 'subscription_preapproval',
          resourceId: invoice.mp_preapproval_id,
          action: 'manual_verify',
        });
        res.json({
          verified: true,
          outcome,
          invoice: await subscriptionStore.getInvoiceById(invoice.id),
        });
        return;
      }

      if (invoice.external_reference) {
        const lookup = await verifyInvoiceByExternalReference(invoice.external_reference);
        if (lookup.found) {
          res.json({
            verified: true,
            outcome: lookup.result,
            invoice: await subscriptionStore.getInvoiceById(invoice.id),
          });
          return;
        }
      }

      res.json({
        verified: false,
        invoice,
        message: 'Aguardando confirmação do pagamento pelo webhook do Mercado Pago.',
      });
    } catch (err) {
      if (err instanceof MercadoPagoError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      safeLogError('MP_VERIFY_INVOICE_ERROR', err);
      res.status(500).json({ error: 'Erro ao consultar pagamento no Mercado Pago.' });
    }
  })
);

mercadoPagoRouter.post(
  '/webhook',
  webhookRateLimiter,
  asyncHandler(async (req, res) => {
    const sigCheck = verifyMercadoPagoWebhookSignature(req);
    if (!sigCheck.valid) {
      safeLogWarn('MP_WEBHOOK_REJECTED', sigCheck.reason || 'Assinatura HMAC inválida no webhook.', {
        statusCode: sigCheck.statusCode || 401,
      });
      res.status(sigCheck.statusCode || 401).json({ error: sigCheck.reason || 'Assinatura inválida.' });
      return;
    }

    const rawTopic =
      (typeof req.query.type === 'string' && req.query.type) ||
      (typeof req.query.topic === 'string' && req.query.topic) ||
      (typeof req.body?.type === 'string' && req.body.type) ||
      (typeof req.body?.topic === 'string' && req.body.topic) ||
      '';

    const rawResourceId =
      (typeof req.query['data.id'] === 'string' && req.query['data.id']) ||
      (typeof req.query.id === 'string' && req.query.id) ||
      (req.body?.data?.id !== undefined && String(req.body.data.id)) ||
      (req.body?.id !== undefined && String(req.body.id)) ||
      '';

    const topic = rawTopic.trim();
    const resourceId = rawResourceId.trim();
    const action = typeof req.body?.action === 'string' ? req.body.action.trim().slice(0, 80) : '';

    if (!topic || !/^[a-zA-Z0-9_.-]{1,64}$/.test(topic) || !isValidMpResourceId(resourceId)) {
      res.status(400).json({ error: 'Notificação com tópico ou identificador inválido.' });
      return;
    }

    try {
      const result = await processMercadoPagoResource({ topic, resourceId, action });
      safeLogInfo('MP_WEBHOOK_ACK', 'Webhook Mercado Pago processado.', { topic, resourceId });
      res.status(200).json({ ok: true, result });
    } catch (err) {
      if (err instanceof MercadoPagoError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      safeLogError('MP_WEBHOOK_ERROR', err, { topic, resourceId });
      res.status(500).json({ error: 'Erro ao processar notificação do webhook.' });
    }
  })
);

mercadoPagoRouter.post(
  '/cancel-subscription',
  requireAuth,
  checkoutRateLimiter,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const requestedId =
      req.body?.companyId !== undefined
        ? typeof req.body.companyId === 'string'
          ? req.body.companyId.trim()
          : ''
        : undefined;

    const access = await resolveAndVerifyCompanyAccess(req, requestedId);
    if (access.ok === false) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    if (!access.canManage) {
      res.status(403).json({ error: 'Somente proprietários ou gerentes podem cancelar a assinatura.' });
      return;
    }

    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 240) : '';
    let actorName = req.auth?.email || 'Painel Administrativo';
    let actorRole = req.auth?.role || 'manager';

    if (req.auth?.mode === 'company' && req.auth.userId) {
      const userRow = await db.get<{ name: string; role: string }>(
        'SELECT name, role FROM users WHERE id = ? AND company_id = ?',
        req.auth.userId,
        access.companyId
      );
      if (userRow) {
        actorName = userRow.name;
        actorRole = userRow.role;
      }
    }

    const updated = await subscriptionStore.cancelCompanySubscription(
      access.companyId,
      actorName,
      actorRole,
      reason
    );

    safeLogInfo('SUBSCRIPTION_CANCELLED', 'Assinatura cancelada via painel.', {
      companyId: access.companyId,
      actorRole,
    });

    res.json({
      cancelled: true,
      company: {
        id: updated.id,
        trade_name: updated.trade_name,
        plan_id: updated.plan_id,
        plan_name: updated.plan_name || updated.plan_id,
        subscription_status: updated.subscription_status || 'cancelled',
        subscription_expires_at: updated.subscription_expires_at || null,
        max_users: updated.max_users,
        max_products: updated.max_products,
        subscription_synced_at: updated.subscription_synced_at || null,
      },
      message:
        'Assinatura cancelada. Novas cobranças foram interrompidas e faturas pendentes encerradas sem multa.',
    });
  })
);

mercadoPagoRouter.get(
  '/master/sync-queue',
  requireAuth,
  requireMaster,
  asyncHandler(async (_req, res) => {
    res.json(await subscriptionStore.getMasterSyncQueue());
  })
);

mercadoPagoRouter.post(
  '/master/mark-synced',
  requireAuth,
  requireMaster,
  asyncHandler(async (req, res) => {
    const companyIds = Array.isArray(req.body?.companyIds)
      ? req.body.companyIds.filter((id: unknown): id is string => isValidEntityId(id))
      : [];
    const invoiceIds = Array.isArray(req.body?.invoiceIds)
      ? req.body.invoiceIds.filter((id: unknown): id is string => isValidEntityId(id))
      : [];
    await subscriptionStore.markSyncedToFirestore(companyIds, invoiceIds);
    res.json({ ok: true, syncedCompanies: companyIds.length, syncedInvoices: invoiceIds.length });
  })
);
