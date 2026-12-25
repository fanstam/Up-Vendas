import { Router } from 'express';
import { createRateLimiter } from '../middleware/security.js';
import {
  MercadoPagoError,
  processMercadoPagoResource,
  verifyMercadoPagoWebhookSignature,
} from '../services/mercadoPagoService.js';
import { settleCompanyPlanPayment } from '../services/companyPlanOrders.js';
import { settleResellerCreditPayment } from '../services/resellerCreditOrders.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { isValidMpResourceId, safeLogError, safeLogInfo, safeLogWarn } from '../utils/safeLog.js';

export const webhooksRouter = Router();

const webhookRateLimiter = createRateLimiter({
  name: 'mp_webhooks_unified',
  windowMs: 60_000,
  maxRequests: 120,
});

webhooksRouter.post(
  '/mercadopago',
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

    const nestedQueryData = req.query?.data as Record<string, unknown> | undefined;
    const rawResourceId =
      (typeof req.query['data.id'] === 'string' && req.query['data.id']) ||
      (nestedQueryData && typeof nestedQueryData.id === 'string' && nestedQueryData.id) ||
      (typeof req.query.id === 'string' && req.query.id) ||
      (req.body?.data?.id !== undefined && String(req.body.data.id)) ||
      (req.body?.id !== undefined && String(req.body.id)) ||
      '';

    const topic = rawTopic.trim().toLowerCase();
    const resourceId = rawResourceId.trim();
    const action = typeof req.body?.action === 'string' ? req.body.action.trim().slice(0, 80) : '';

    if (!topic || !/^[a-zA-Z0-9_.-]{1,64}$/.test(topic) || !isValidMpResourceId(resourceId)) {
      res.status(400).json({ error: 'Notificação com tópico ou identificador inválido.' });
      return;
    }

    try {
      if (topic === 'payment') {
        const resellerResult = await settleResellerCreditPayment(resourceId);
        if (resellerResult.handled) {
          safeLogInfo('MP_RESELLER_WEBHOOK_ACK', 'Webhook PIX de revendedor processado.', {
            paymentId: resourceId,
            orderId: resellerResult.order.id,
            status: resellerResult.order.status,
            newlyApproved: resellerResult.newlyApproved,
            verificationMode: sigCheck.verificationMode || 'hmac',
          });
          res.status(200).json({
            ok: true,
            type: 'reseller_credit',
            order_id: resellerResult.order.id,
            status: resellerResult.order.status,
            newlyApproved: resellerResult.newlyApproved,
          });
          return;
        }

        const companyPlanResult = await settleCompanyPlanPayment(resourceId);
        if (companyPlanResult.handled) {
          safeLogInfo('MP_COMPANY_PLAN_WEBHOOK_ACK', 'Webhook PIX de plano da empresa processado.', {
            paymentId: resourceId,
            orderId: companyPlanResult.order.id,
            companyId: companyPlanResult.order.company_id,
            status: companyPlanResult.order.status,
            newlyApproved: companyPlanResult.newlyApproved,
            verificationMode: sigCheck.verificationMode || 'hmac',
          });
          res.status(200).json({
            ok: true,
            type: 'company_plan',
            order_id: companyPlanResult.order.id,
            status: companyPlanResult.order.status,
            newlyApproved: companyPlanResult.newlyApproved,
          });
          return;
        }
      }

      // Fallback seamlessly to company subscription handler if this payment is not a reseller credit order
      const result = await processMercadoPagoResource({ topic, resourceId, action });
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
