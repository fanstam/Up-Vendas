import crypto from 'crypto';
import type { Request } from 'express';
import QRCode from 'qrcode';
import type { Company, Plan, SubscriptionInvoice } from '../../src/types/pos.js';
import {
  isValidEmail,
  isValidEntityId,
  isValidMpResourceId,
  redactSensitiveText,
  safeLogInfo,
  safeLogWarn,
} from '../utils/safeLog.js';
import { type WebhookTransitionResult, subscriptionStore } from './subscriptionStore.js';

export type BillingType = 'pix' | 'checkout' | 'recurring';
export type CheckoutOperationType = 'subscription' | 'renewal' | 'upgrade';

export class MercadoPagoError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function sanitizeMpEnvValue(
  raw: string | undefined,
  envPrefixes: string[],
  options: { stripBearer?: boolean } = {}
): string {
  let cleaned = (raw || '').trim();
  for (const prefix of envPrefixes) {
    cleaned = cleaned.replace(new RegExp(`^${prefix}\\s*=\\s*`, 'i'), '').trim();
  }
  while (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'")) ||
    (cleaned.startsWith('[') && cleaned.endsWith(']'))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (options.stripBearer) {
    cleaned = cleaned.replace(/^bearer\s+/i, '').trim();
  }
  cleaned = cleaned.replace(/[\[\]\r\n\s]+/g, '').trim();
  if (!cleaned || /^(?:MY_|undefined$|null$)/i.test(cleaned)) {
    return '';
  }
  return cleaned;
}

function normalizeAccessToken(raw: string | undefined): string {
  return sanitizeMpEnvValue(raw, ['MP_ACCESS_TOKEN', 'MERCADOPAGO_ACCESS_TOKEN'], { stripBearer: true });
}

function getRawAccessToken(): string {
  return normalizeAccessToken(process.env.MP_ACCESS_TOKEN || process.env.MERCADOPAGO_ACCESS_TOKEN);
}

function getWebhookSecret(): string {
  return sanitizeMpEnvValue(
    process.env.MERCADOPAGO_WEBHOOK_SECRET || process.env.MP_WEBHOOK_SECRET,
    ['MERCADOPAGO_WEBHOOK_SECRET', 'MP_WEBHOOK_SECRET']
  );
}

function getAccessToken(): string {
  const token = getRawAccessToken();
  if (!token) {
    throw new MercadoPagoError(
      'MP_ACCESS_TOKEN (ou MERCADOPAGO_ACCESS_TOKEN) não configurado nas variáveis de ambiente do servidor.',
      503
    );
  }
  return token;
}

function getRequestOrigin(req?: Request): string {
  if (!req) return '';
  const forwardedHost = (req.headers['x-forwarded-host'] as string) || '';
  const host = (forwardedHost || req.get('host') || '').split(',')[0].trim();
  if (!host) return '';
  const protoHeader = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
  const proto = protoHeader.split(',')[0].trim().toLowerCase() === 'http' ? 'http' : 'https';
  return `${proto}://${host}`;
}

function isLocalOrigin(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0';
  } catch {
    return true;
  }
}

function getAppUrl(req?: Request): string {
  const requestOrigin = getRequestOrigin(req);
  const isProdOrVercel =
    process.env.VERCEL === '1' ||
    process.env.VERCEL_ENV === 'production' ||
    process.env.NODE_ENV === 'production';

  if (isProdOrVercel && requestOrigin && !isLocalOrigin(requestOrigin)) {
    return requestOrigin.replace(/\/+$/, '');
  }

  const publicUrl = (process.env.PUBLIC_APP_URL || '').trim().replace(/^["']|["']$/g, '').replace(/\/+$/, '');
  if (publicUrl && !/^MY_/i.test(publicUrl) && /^https?:\/\//i.test(publicUrl)) {
    return publicUrl;
  }

  const envUrl = (process.env.APP_URL || '').trim().replace(/^["']|["']$/g, '').replace(/\/+$/, '');
  if (envUrl && !/^MY_/i.test(envUrl) && /^https?:\/\//i.test(envUrl)) {
    return envUrl;
  }

  if (requestOrigin) {
    return requestOrigin.replace(/\/+$/, '');
  }

  return isProdOrVercel ? 'https://upvendasapp.com.br' : 'http://localhost:3000';
}

function appendSourceNewsWebhooks(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.searchParams.has('source_news')) {
      parsed.searchParams.set('source_news', 'webhooks');
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

function getNotificationUrl(req?: Request): string {
  const explicitWebhookUrl = sanitizeMpEnvValue(process.env.MP_WEBHOOK_URL, ['MP_WEBHOOK_URL']);
  if (explicitWebhookUrl && /^https?:\/\//i.test(explicitWebhookUrl)) {
    return appendSourceNewsWebhooks(explicitWebhookUrl);
  }
  return appendSourceNewsWebhooks(`${getAppUrl(req)}/api/mercadopago/webhook`);
}

function isPublicHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    return (
      parsed.protocol === 'https:' &&
      host !== 'localhost' &&
      host !== '127.0.0.1' &&
      host !== '0.0.0.0'
    );
  } catch {
    return false;
  }
}

function sanitizeHttpsUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

function sanitizeBase64(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const withoutPrefix = raw.trim().replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/i, '');
  const cleaned = withoutPrefix.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  return cleaned.length > 0 && /^[A-Za-z0-9+/=]+$/.test(cleaned) ? cleaned : '';
}

interface MpPaymentPayload {
  id?: string | number;
  status?: string;
  status_detail?: string;
  transaction_amount?: number;
  payment_method_id?: string;
  external_reference?: string;
  date_of_expiration?: string;
  metadata?: { empresa_id?: string; plan_id?: string; invoice_id?: string };
  point_of_interaction?: {
    type?: string;
    transaction_data?: {
      qr_code?: string;
      qr_code_base64?: string;
      ticket_url?: string;
    };
  };
}

async function extractPixData(payment: MpPaymentPayload): Promise<{
  qrCode: string;
  qrCodeBase64: string;
  ticketUrl: string;
}> {
  const txData = payment.point_of_interaction?.transaction_data;
  const qrCode = typeof txData?.qr_code === 'string' ? txData.qr_code.trim() : '';
  let qrCodeBase64 = sanitizeBase64(txData?.qr_code_base64);
  const ticketUrl = sanitizeHttpsUrl(txData?.ticket_url);

  if (qrCode && !qrCodeBase64) {
    try {
      const dataUrl = await QRCode.toDataURL(qrCode, { width: 320, margin: 2 });
      qrCodeBase64 = sanitizeBase64(dataUrl);
    } catch {
      // Non-fatal: frontend also keeps Pix Copia e Cola and fallback QR generator
    }
  }

  return { qrCode, qrCodeBase64, ticketUrl };
}

function buildPayerIdentification(rawDoc?: string): { type: 'CPF' | 'CNPJ'; number: string } | undefined {
  const digits = String(rawDoc || '').replace(/\D+/g, '');
  if (digits.length === 11) {
    return { type: 'CPF', number: digits };
  }
  if (digits.length === 14) {
    return { type: 'CNPJ', number: digits };
  }
  return undefined;
}

export function parseExternalReference(ref: string | undefined | null): {
  companyId: string;
  planId: string;
  invoiceId?: string;
} | null {
  if (!ref || typeof ref !== 'string') return null;
  const parts = ref.split('|').map((s) => s.trim());
  if (parts.length < 2 || !parts[0] || !parts[1]) return null;
  return {
    companyId: parts[0],
    planId: parts[1],
    invoiceId: parts[2] || undefined,
  };
}

export function verifyMercadoPagoWebhookSignature(req: Request): {
  valid: boolean;
  reason?: string;
  statusCode?: number;
  verificationMode?: 'hmac' | 'api_lookup';
} {
  const secret = getWebhookSecret();
  const xSignature = (req.header('x-signature') || '').trim();
  const xRequestId = (req.header('x-request-id') || '').trim();

  // Classic IPN notifications (?topic=payment&id=...) do not send x-signature / x-request-id.
  // Allow processing so processMercadoPagoResource verifies the real status via GET /v1/payments/{id}.
  if (!xSignature && !xRequestId) {
    safeLogWarn(
      'MP_WEBHOOK_IPN_WITHOUT_SIGNATURE',
      'Notificação recebida sem cabeçalhos x-signature/x-request-id (IPN clássico); validação será feita diretamente na API do Mercado Pago.'
    );
    return { valid: true, verificationMode: 'api_lookup' };
  }

  if (!secret) {
    console.warn(
      '[MP_WEBHOOK_SECRET_MISSING] MP_WEBHOOK_SECRET não definido no servidor; validando notificação diretamente na API GET /v1/payments/{id}.'
    );
    safeLogWarn(
      'MP_WEBHOOK_SECRET_MISSING',
      'MP_WEBHOOK_SECRET ausente; prosseguindo com confirmação direta via API do Mercado Pago.'
    );
    return { valid: true, verificationMode: 'api_lookup' };
  }

  if (!xSignature || !xRequestId) {
    return { valid: false, statusCode: 401, reason: 'Cabeçalhos x-signature / x-request-id incompletos.' };
  }

  let ts = '';
  let v1 = '';
  for (const part of xSignature.split(',')) {
    const [k, v] = part.split('=').map((s) => s.trim());
    if (k === 'ts') ts = v || '';
    if (k === 'v1') v1 = v || '';
  }

  const tsNum = Number(ts);
  if (!/^\d{10,16}$/.test(ts) || !Number.isFinite(tsNum) || !v1 || !/^[a-fA-F0-9]{64}$/.test(v1)) {
    return { valid: false, statusCode: 401, reason: 'Assinatura x-signature inválida.' };
  }

  const tsMs = ts.length >= 13 ? tsNum : tsNum * 1000;
  const maxSkewMs = 15 * 60 * 1000;
  if (Math.abs(Date.now() - tsMs) > maxSkewMs) {
    return {
      valid: false,
      statusCode: 401,
      reason: 'Notificação com timestamp ts expirado ou fora da janela permitida.',
    };
  }

  const nestedQueryData = req.query?.data as Record<string, unknown> | undefined;
  const queryDataId =
    (typeof req.query['data.id'] === 'string' && req.query['data.id'].trim()) ||
    (nestedQueryData && typeof nestedQueryData.id === 'string' && nestedQueryData.id.trim()) ||
    (typeof req.query.id === 'string' && req.query.id.trim()) ||
    '';
  const bodyDataId =
    (req.body?.data?.id !== undefined && String(req.body.data.id).trim()) ||
    (req.body?.id !== undefined && String(req.body.id).trim()) ||
    '';

  if (queryDataId && bodyDataId && queryDataId !== bodyDataId) {
    return {
      valid: false,
      statusCode: 400,
      reason: 'Inconsistência entre data.id da query e do corpo da notificação.',
    };
  }

  const rawDataId = queryDataId || bodyDataId;
  if (!rawDataId) {
    return { valid: false, statusCode: 400, reason: 'Identificador data.id ausente na notificação.' };
  }

  if (!isValidMpResourceId(rawDataId)) {
    return { valid: false, statusCode: 400, reason: 'Identificador data.id em formato inválido.' };
  }

  // Per Mercado Pago spec: lowercase alphanumeric IDs in manifest
  const normalizedDataId = /^[a-zA-Z0-9]+$/.test(rawDataId) ? rawDataId.toLowerCase() : rawDataId;
  const manifest = `id:${normalizedDataId};request-id:${xRequestId};ts:${ts};`;

  const expectedHex = crypto.createHmac('sha256', secret).update(manifest).digest('hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const receivedBuf = Buffer.from(v1.toLowerCase(), 'hex');

  if (expectedBuf.length !== receivedBuf.length || !crypto.timingSafeEqual(expectedBuf, receivedBuf)) {
    return { valid: false, statusCode: 401, reason: 'Assinatura HMAC do webhook não confere.' };
  }

  return { valid: true, verificationMode: 'hmac' };
}

async function mpRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getAccessToken();
  const res = await fetch(`https://api.mercadopago.com${path}`, {
    ...init,
    signal: init.signal ?? AbortSignal.timeout(12_000),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init.headers || {}),
    },
  });

  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const baseMsg =
      typeof json?.message === 'string' && json.message.trim()
        ? json.message.trim()
        : `Erro na API do Mercado Pago (HTTP ${res.status}).`;

    const causes = Array.isArray(json?.cause)
      ? json.cause
          .map((c) => {
            if (!c || typeof c !== 'object') return '';
            const rec = c as Record<string, unknown>;
            return typeof rec.description === 'string'
              ? rec.description
              : rec.code !== undefined
                ? `código ${String(rec.code)}`
                : '';
          })
          .filter(Boolean)
      : [];

    const combined = [baseMsg, ...causes].join(' · ');
    let friendly = combined;
    if (/unauthorized use of live credentials/i.test(combined)) {
      friendly =
        'O Mercado Pago bloqueou o Pix direto com "Unauthorized use of live credentials". Isso acontece quando o MP_ACCESS_TOKEN pertence a um usuário de teste (test_user / aba Credenciais de teste) ou quando a aplicação no Mercado Pago Developers foi criada apenas com "Checkout Pro" (sem o produto "Checkout Transparente / API de Pagamentos" ativado em Credenciais de produção). Você pode usar "Checkout MP" agora mesmo (que já aceita Pix na tela do Mercado Pago) ou ativar Checkout Transparente + Credenciais de produção na sua conta principal.';
    } else if (/without key enabled for qr render/i.test(combined)) {
      friendly =
        'Sua conta recebedora do Mercado Pago não possui uma chave Pix habilitada para gerar QR Code. Cadastre uma chave Pix na conta ou utilize Checkout MP.';
    } else if (/cannot be the same as collector|payer.*collector/i.test(combined)) {
      friendly =
        'O e-mail pagador da empresa é o mesmo da conta Mercado Pago recebedora. Altere o e-mail de contato da empresa para um e-mail distinto.';
    } else if (/invalid access token|invalid_token|malformed/i.test(combined)) {
      friendly = 'MP_ACCESS_TOKEN inválido ou expirado no servidor. Verifique suas credenciais do Mercado Pago.';
    } else if (res.status === 401) {
      friendly = `Acesso não autorizado pelo Mercado Pago (${combined}). Verifique se as credenciais correspondem ao ambiente (Produção vs Teste) e se a conta possui permissão de recebimento.`;
    }

    safeLogWarn('MP_API_ERROR', `Falha na requisição ao Mercado Pago (${res.status}).`, {
      endpoint: path.split('?')[0],
      status: res.status,
      detail: redactSensitiveText(combined),
    });
    throw new MercadoPagoError(friendly, res.status >= 400 && res.status < 500 ? res.status : 502);
  }
  return json as T;
}

export interface MercadoPagoCredentialStatus {
  configured: boolean;
  tokenValid: boolean;
  pixMethodActive: boolean;
  webhookSecretConfigured: boolean;
  environment: 'production' | 'sandbox' | 'unconfigured';
  message: string;
}

export async function checkMercadoPagoCredentialStatus(): Promise<MercadoPagoCredentialStatus> {
  const rawToken = getRawAccessToken();
  const webhookSecretConfigured = Boolean(getWebhookSecret());

  if (!rawToken) {
    return {
      configured: false,
      tokenValid: false,
      pixMethodActive: false,
      webhookSecretConfigured,
      environment: 'unconfigured',
      message: 'MP_ACCESS_TOKEN (ou MERCADOPAGO_ACCESS_TOKEN) não configurado nas variáveis de ambiente do servidor.',
    };
  }

  let environment: 'production' | 'sandbox' = rawToken.startsWith('TEST-') ? 'sandbox' : 'production';

  try {
    const me = await mpRequest<{ id?: string | number; tags?: string[] }>('/users/me', {
      signal: AbortSignal.timeout(6_000),
    });
    if (Array.isArray(me?.tags) && me.tags.includes('test_user')) {
      environment = 'sandbox';
    }
  } catch (err) {
    const msg =
      err instanceof MercadoPagoError
        ? err.message
        : 'Não foi possível validar MP_ACCESS_TOKEN no Mercado Pago.';
    return {
      configured: true,
      tokenValid: false,
      pixMethodActive: false,
      webhookSecretConfigured,
      environment,
      message: msg,
    };
  }

  return {
    configured: true,
    tokenValid: true,
    pixMethodActive: environment === 'production',
    webhookSecretConfigured,
    environment,
    message:
      environment === 'sandbox'
        ? 'Credencial Mercado Pago (Sandbox / Teste) válida para Checkout MP.'
        : 'Credencial Mercado Pago (Produção) válida e pronta para Checkout MP.',
  };
}

function buildSubscriptionReturnUrl(
  appUrl: string,
  mpReturn: 'success' | 'pending' | 'failure' | 'recurring',
  invoiceId: string
): string {
  const base = appUrl.endsWith('/') ? appUrl : `${appUrl}/`;
  const url = new URL(base);
  url.searchParams.set('tab', 'subscription');
  url.searchParams.set('mp_return', mpReturn);
  url.searchParams.set('invoice_id', invoiceId);
  return url.toString();
}

export async function createMercadoPagoCharge(params: {
  company: Company;
  plan: Plan;
  billingType: BillingType;
  operationType?: CheckoutOperationType;
  req: Request;
}): Promise<SubscriptionInvoice> {
  const { company, plan, billingType, operationType = 'subscription', req } = params;
  if (!isValidEntityId(company.id) || !isValidEntityId(plan.id)) {
    throw new MercadoPagoError('Identificadores da empresa ou plano inválidos.', 400);
  }

  const amount = Number(plan.price_monthly);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new MercadoPagoError('O plano selecionado não possui valor mensal positivo para cobrança.', 400);
  }

  const invoiceId = `fat_${crypto.randomUUID().slice(0, 12)}`;
  const externalReference = `${company.id}|${plan.id}|${invoiceId}`;
  const appUrl = getAppUrl(req);
  const notificationUrl = getNotificationUrl(req);
  const canSendWebhookUrl = isPublicHttpsUrl(notificationUrl);
  if (!canSendWebhookUrl) {
    safeLogWarn(
      'MP_WEBHOOK_URL_INVALID',
      'URL de notificação não é HTTPS público; notification_url omitida da cobrança no Mercado Pago.',
      {
        companyId: company.id,
        planId: plan.id,
        invoiceId,
        billingType,
        notificationUrl,
      }
    );
  }
  const payerEmail = isValidEmail(company.email)
    ? company.email.trim().toLowerCase()
    : `financeiro+${company.id}@upvendas.com.br`;
  const identification = buildPayerIdentification(company.document);
  const nameParts = company.trade_name.trim().split(/\s+/).filter(Boolean);
  const firstName = (nameParts[0] || 'Cliente').slice(0, 60);
  const lastName = (nameParts.slice(1).join(' ') || 'Up Vendas').slice(0, 60);

  safeLogInfo('MP_CHECKOUT_INIT', 'Iniciando criação de cobrança no Mercado Pago.', {
    companyId: company.id,
    planId: plan.id,
    invoiceId,
    billingType,
    amount: Number(amount.toFixed(2)),
  });

  if (billingType === 'pix') {
    const pixBody: Record<string, unknown> = {
      transaction_amount: Number(amount.toFixed(2)),
      description: `Up Vendas - Plano ${plan.name} (Mensal)`,
      payment_method_id: 'pix',
      external_reference: externalReference,
      payer: {
        email: payerEmail,
        first_name: firstName,
        last_name: lastName,
        ...(identification ? { identification } : {}),
      },
      metadata: {
        empresa_id: company.id,
        plan_id: plan.id,
        invoice_id: invoiceId,
      },
    };
    if (canSendWebhookUrl) {
      pixBody.notification_url = notificationUrl;
    }

    let mpPayment = await mpRequest<MpPaymentPayload>('/v1/payments', {
      method: 'POST',
      headers: {
        'X-Idempotency-Key': invoiceId,
      },
      body: JSON.stringify(pixBody),
    });

    let pix = await extractPixData(mpPayment);

    // Fallback: if MP returned payment id without hydrated point_of_interaction, fetch GET /v1/payments/{id}
    if (mpPayment.id && !pix.qrCode && !pix.qrCodeBase64) {
      try {
        mpPayment = await mpRequest<MpPaymentPayload>(`/v1/payments/${encodeURIComponent(String(mpPayment.id))}`);
        pix = await extractPixData(mpPayment);
      } catch {
        // Keep original response if follow-up read fails
      }
    }

    if (!pix.qrCode && !pix.qrCodeBase64 && !pix.ticketUrl) {
      throw new MercadoPagoError(
        `Pagamento #${mpPayment.id || 'desconhecido'} criado no Mercado Pago (status: ${mpPayment.status || 'pendente'}), mas sem dados de QR Code Pix na resposta. Verifique se a conta possui chave Pix ativa ou tente via Checkout MP.`,
        502
      );
    }

    const mpPaymentId = mpPayment.id ? String(mpPayment.id) : '';
    const mpStatus = normalizeMpStatus(mpPayment.status);

    safeLogInfo('MP_PIX_CHARGE_CREATED', 'Cobrança Pix criada no Mercado Pago.', {
      companyId: company.id,
      invoiceId,
      mpPaymentId,
      mpStatus,
      hasQrCode: Boolean(pix.qrCode),
      hasQrCodeBase64: Boolean(pix.qrCodeBase64),
      hasTicketUrl: Boolean(pix.ticketUrl),
    });

    const createdInvoice = await subscriptionStore.createInvoice({
      id: invoiceId,
      companyId: company.id,
      planId: plan.id,
      planName: plan.name,
      amount,
      billingType: 'pix',
      status: 'pending',
      mpPaymentId,
      externalReference,
      checkoutUrl: pix.ticketUrl,
      pixQrCode: pix.qrCode,
      pixQrCodeBase64: pix.qrCodeBase64,
      pixExpiration: mpPayment.date_of_expiration || null,
    });

    if (mpStatus === 'approved' || mpStatus === 'authorized') {
      await subscriptionStore.applyWebhookPaymentTransition({
        eventKey: `payment:${mpPaymentId || invoiceId}:${mpStatus}`,
        topic: 'payment',
        resourceId: mpPaymentId || invoiceId,
        action: 'create_checkout_immediate',
        companyId: company.id,
        planId: plan.id,
        invoiceId: createdInvoice.id,
        billingType: 'pix',
        mpPaymentId,
        mpAmount: mpPayment.transaction_amount,
        mpStatus,
        externalReference,
      });
      return (await subscriptionStore.getInvoiceById(createdInvoice.id)) || createdInvoice;
    }

    return createdInvoice;
  }

  if (billingType === 'recurring') {
    const recurringBackUrl = buildSubscriptionReturnUrl(appUrl, 'recurring', invoiceId);
    const mpPreapproval = await mpRequest<{
      id?: string;
      init_point?: string;
      sandbox_init_point?: string;
      status?: string;
    }>('/preapproval', {
      method: 'POST',
      headers: {
        'X-Idempotency-Key': invoiceId,
      },
      body: JSON.stringify({
        reason: `Up Vendas - Assinatura Mensal (${plan.name})`,
        external_reference: externalReference,
        payer_email: payerEmail,
        auto_recurring: {
          frequency: 1,
          frequency_type: 'months',
          transaction_amount: Number(amount.toFixed(2)),
          currency_id: 'BRL',
        },
        back_url: recurringBackUrl,
      }),
    });

    return subscriptionStore.createInvoice({
      id: invoiceId,
      companyId: company.id,
      planId: plan.id,
      planName: plan.name,
      amount,
      billingType: 'recurring',
      status: mpPreapproval.status === 'authorized' ? 'approved' : 'pending',
      mpPreapprovalId: mpPreapproval.id ? String(mpPreapproval.id) : '',
      externalReference,
      checkoutUrl: sanitizeHttpsUrl(mpPreapproval.init_point || mpPreapproval.sandbox_init_point),
    });
  }

  // Default: Checkout Pro monthly preference
  const backUrls = {
    success: buildSubscriptionReturnUrl(appUrl, 'success', invoiceId),
    failure: buildSubscriptionReturnUrl(appUrl, 'failure', invoiceId),
    pending: buildSubscriptionReturnUrl(appUrl, 'pending', invoiceId),
  };

  const prefBody: Record<string, unknown> = {
    items: [
      {
        id: plan.id,
        title: `Up Vendas - Plano ${plan.name} (30 dias)`,
        quantity: 1,
        currency_id: 'BRL',
        unit_price: Number(amount.toFixed(2)),
      },
    ],
    payer: {
      email: payerEmail,
      name: company.trade_name.slice(0, 80),
    },
    external_reference: externalReference,
    back_urls: backUrls,
    metadata: {
      empresa_id: company.id,
      plan_id: plan.id,
      invoice_id: invoiceId,
      operation_type: operationType,
    },
  };
  if (canSendWebhookUrl) {
    prefBody.notification_url = notificationUrl;
  }
  if (isPublicHttpsUrl(backUrls.success)) {
    prefBody.auto_return = 'approved';
  }

  const mpPref = await mpRequest<{
    id?: string;
    init_point?: string;
    sandbox_init_point?: string;
  }>('/checkout/preferences', {
    method: 'POST',
    headers: {
      'X-Idempotency-Key': invoiceId,
    },
    body: JSON.stringify(prefBody),
  });

  const isSandboxToken = getAccessToken().startsWith('TEST-');
  const checkoutUrl = sanitizeHttpsUrl(
    isSandboxToken
      ? mpPref.sandbox_init_point || mpPref.init_point
      : mpPref.init_point || mpPref.sandbox_init_point
  );
  if (!checkoutUrl) {
    throw new MercadoPagoError(
      'O Mercado Pago não retornou a URL de pagamento (init_point). Verifique as credenciais e tente novamente.',
      502
    );
  }

  return subscriptionStore.createInvoice({
    id: invoiceId,
    companyId: company.id,
    planId: plan.id,
    planName: plan.name,
    amount,
    billingType: 'checkout',
    status: 'pending',
    mpPreferenceId: mpPref.id ? String(mpPref.id) : '',
    externalReference,
    checkoutUrl,
  });
}

function normalizeMpStatus(
  raw: string | undefined
):
  | 'approved'
  | 'authorized'
  | 'pending'
  | 'in_process'
  | 'rejected'
  | 'paused'
  | 'cancelled'
  | 'refunded'
  | 'charged_back' {
  switch ((raw || '').toLowerCase()) {
    case 'approved':
      return 'approved';
    case 'authorized':
      return 'authorized';
    case 'in_process':
      return 'in_process';
    case 'rejected':
      return 'rejected';
    case 'paused':
      return 'paused';
    case 'cancelled':
      return 'cancelled';
    case 'refunded':
      return 'refunded';
    case 'charged_back':
      return 'charged_back';
    default:
      return 'pending';
  }
}

export async function processMercadoPagoResource(params: {
  topic: string;
  resourceId: string;
  action?: string;
  billingTypeOverride?: BillingType;
}): Promise<WebhookTransitionResult | { ignored: true; reason: string }> {
  const { topic, resourceId, action, billingTypeOverride } = params;
  if (!isValidMpResourceId(resourceId)) {
    throw new MercadoPagoError('Identificador de recurso Mercado Pago inválido.', 400);
  }
  const normalizedTopic = topic.trim().toLowerCase();

  if (normalizedTopic === 'subscription_authorized_payment' || normalizedTopic === 'authorized_payments') {
    const authPayment = await mpRequest<{
      id?: string | number;
      preapproval_id?: string;
      status?: string;
      external_reference?: string;
      transaction_amount?: number;
      payment?: { id?: string | number; status?: string };
    }>(`/authorized_payments/${encodeURIComponent(resourceId)}`);

    if (authPayment.payment?.id) {
      return processMercadoPagoResource({
        topic: 'payment',
        resourceId: String(authPayment.payment.id),
        action: action || 'subscription_authorized_payment',
        billingTypeOverride: 'recurring',
      });
    }

    const parsedRef = parseExternalReference(authPayment.external_reference);
    if (!parsedRef) {
      return { ignored: true, reason: 'Cobrança recorrente sem external_reference vinculado.' };
    }

    const mpStatus = normalizeMpStatus(authPayment.payment?.status || authPayment.status);
    return subscriptionStore.applyWebhookPaymentTransition({
      eventKey: `authorized_payment:${resourceId}:${mpStatus}`,
      topic: 'subscription_authorized_payment',
      resourceId,
      action,
      companyId: parsedRef.companyId,
      planId: parsedRef.planId,
      invoiceId: parsedRef.invoiceId,
      billingType: 'recurring',
      mpPreapprovalId: authPayment.preapproval_id || '',
      mpAmount: authPayment.transaction_amount,
      mpStatus,
      externalReference: authPayment.external_reference || '',
    });
  }

  if (normalizedTopic.includes('preapproval')) {
    const preapproval = await mpRequest<{
      id?: string;
      status?: string;
      external_reference?: string;
      auto_recurring?: { transaction_amount?: number };
    }>(`/preapproval/${encodeURIComponent(resourceId)}`);

    const parsedRef = parseExternalReference(preapproval.external_reference);
    if (!parsedRef) {
      return { ignored: true, reason: 'external_reference ausente ou inválido na assinatura.' };
    }

    const mpStatus = normalizeMpStatus(preapproval.status);
    return subscriptionStore.applyWebhookPaymentTransition({
      eventKey: `preapproval:${resourceId}:${mpStatus}`,
      topic: 'subscription_preapproval',
      resourceId,
      action,
      companyId: parsedRef.companyId,
      planId: parsedRef.planId,
      invoiceId: parsedRef.invoiceId,
      billingType: 'recurring',
      mpPreapprovalId: preapproval.id || resourceId,
      mpAmount: preapproval.auto_recurring?.transaction_amount,
      mpStatus,
      externalReference: preapproval.external_reference || '',
    });
  }

  if (normalizedTopic === 'payment') {
    const payment = await mpRequest<MpPaymentPayload>(`/v1/payments/${encodeURIComponent(resourceId)}`);

    const parsedRef =
      parseExternalReference(payment.external_reference) ||
      (payment.metadata?.empresa_id && payment.metadata?.plan_id
        ? {
            companyId: String(payment.metadata.empresa_id),
            planId: String(payment.metadata.plan_id),
            invoiceId: payment.metadata.invoice_id ? String(payment.metadata.invoice_id) : undefined,
          }
        : null);

    if (!parsedRef) {
      return { ignored: true, reason: 'Pagamento sem external_reference/metadata vinculado à empresa.' };
    }

    const mpStatus = normalizeMpStatus(payment.status);
    const resolvedBillingType: BillingType =
      billingTypeOverride || (payment.payment_method_id === 'pix' ? 'pix' : 'checkout');

    const transition = await subscriptionStore.applyWebhookPaymentTransition({
      eventKey: `payment:${resourceId}:${mpStatus}`,
      topic: 'payment',
      resourceId,
      action,
      companyId: parsedRef.companyId,
      planId: parsedRef.planId,
      invoiceId: parsedRef.invoiceId,
      billingType: resolvedBillingType,
      mpPaymentId: payment.id ? String(payment.id) : resourceId,
      mpAmount: payment.transaction_amount,
      mpStatus,
      externalReference: payment.external_reference || '',
    });

    if (transition.invoiceId && payment.payment_method_id === 'pix') {
      const pix = await extractPixData(payment);
      if (pix.qrCode || pix.qrCodeBase64 || pix.ticketUrl) {
        await subscriptionStore.updateInvoicePixData(transition.invoiceId, {
          mpPaymentId: payment.id ? String(payment.id) : resourceId,
          checkoutUrl: pix.ticketUrl,
          pixQrCode: pix.qrCode,
          pixQrCodeBase64: pix.qrCodeBase64,
          pixExpiration: payment.date_of_expiration || null,
        });
      }
    }

    safeLogInfo('MP_PAYMENT_TRANSITION', 'Transição de pagamento aplicada.', {
      companyId: transition.companyId,
      invoiceId: transition.invoiceId,
      mpStatus,
      invoiceStatus: transition.invoiceStatus,
      subscriptionStatus: transition.subscriptionStatus,
      duplicate: transition.duplicate,
    });

    return transition;
  }

  return { ignored: true, reason: `Tópico "${topic}" não requer transição de assinatura.` };
}

export async function verifyInvoiceByExternalReference(externalReference: string): Promise<
  | { found: false }
  | { found: true; result: WebhookTransitionResult | { ignored: true; reason: string } }
> {
  const search = await mpRequest<{ results?: MpPaymentPayload[] }>(
    `/v1/payments/search?sort=date_created&criteria=desc&external_reference=${encodeURIComponent(externalReference)}`
  );
  const results = Array.isArray(search.results) ? search.results : [];
  const prioritized =
    results.find((p) => {
      const s = (p.status || '').toLowerCase();
      return s === 'approved' || s === 'authorized';
    }) ||
    results.find((p) => {
      const s = (p.status || '').toLowerCase();
      return s === 'in_process' || s === 'pending';
    }) ||
    results[0];

  if (!prioritized?.id) {
    return { found: false };
  }
  const result = await processMercadoPagoResource({
    topic: 'payment',
    resourceId: String(prioritized.id),
    action: 'manual_search_verify',
  });
  return { found: true, result };
}

export interface ResellerMpPaymentInfo {
  id: string;
  status: string;
  transaction_amount: number;
  external_reference: string;
  metadata: Record<string, unknown>;
}

export async function fetchMercadoPagoPayment(paymentId: string): Promise<ResellerMpPaymentInfo> {
  if (!isValidMpResourceId(paymentId)) {
    throw new MercadoPagoError('Identificador de pagamento do Mercado Pago inválido.', 400);
  }
  const payment = await mpRequest<MpPaymentPayload & { metadata?: Record<string, unknown> }>(
    `/v1/payments/${encodeURIComponent(paymentId)}`
  );
  return {
    id: String(payment.id || paymentId),
    status: String(payment.status || '').toLowerCase(),
    transaction_amount: Number(payment.transaction_amount ?? 0),
    external_reference: String(payment.external_reference || ''),
    metadata:
      payment.metadata && typeof payment.metadata === 'object'
        ? (payment.metadata as Record<string, unknown>)
        : {},
  };
}

export async function createResellerPixPayment(params: {
  orderId: string;
  resellerId: string;
  resellerName: string;
  resellerEmail: string;
  packageId: string;
  packageName: string;
  creditsAmount: number;
  amountBrl: number;
  req?: Request;
}): Promise<{
  mpPaymentId: string;
  status: string;
  qrCode: string;
  qrCodeBase64: string;
}> {
  const safeEmail = isValidEmail(params.resellerEmail)
    ? params.resellerEmail.trim().toLowerCase()
    : 'revendedor@upvendasapp.com.br';
  const nameParts = params.resellerName.trim().split(/\s+/).filter(Boolean);
  const firstName = (nameParts[0] || 'Parceiro').slice(0, 60);
  const lastName = (nameParts.slice(1).join(' ') || 'Revendedor').slice(0, 60);
  const appUrl = getAppUrl(params.req);
  const webhookUrl = appendSourceNewsWebhooks(`${appUrl}/api/webhooks/mercadopago`);
  const expirationDate = new Date(Date.now() + 30 * 60_000).toISOString();

  const body: Record<string, unknown> = {
    transaction_amount: Number(params.amountBrl.toFixed(2)),
    description: `Up Vendas Créditos · ${params.packageName} (${params.creditsAmount} cr)`,
    payment_method_id: 'pix',
    external_reference: `reseller_credit|${params.orderId}|${params.resellerId}|${params.packageId}`,
    date_of_expiration: expirationDate,
    metadata: {
      order_type: 'reseller_credit',
      order_id: params.orderId,
      reseller_id: params.resellerId,
      package_id: params.packageId,
      credits_amount: params.creditsAmount,
    },
    payer: {
      email: safeEmail,
      first_name: firstName,
      last_name: lastName,
    },
  };

  if (isPublicHttpsUrl(appUrl)) {
    body.notification_url = webhookUrl;
  }

  const payment = await mpRequest<MpPaymentPayload>('/v1/payments', {
    method: 'POST',
    headers: {
      'X-Idempotency-Key': params.orderId,
    },
    body: JSON.stringify(body),
  });

  if (!payment.id) {
    throw new MercadoPagoError('Mercado Pago não retornou identificador do pagamento PIX.', 502);
  }

  const { qrCode, qrCodeBase64 } = await extractPixData(payment);
  if (!qrCode) {
    throw new MercadoPagoError('Mercado Pago não retornou o código PIX Copia e Cola.', 502);
  }

  safeLogInfo('MP_RESELLER_PIX_CREATED', 'Cobrança PIX criada para recarga de revendedor.', {
    orderId: params.orderId,
    resellerId: params.resellerId,
    paymentId: String(payment.id),
  });

  return {
    mpPaymentId: String(payment.id),
    status: String(payment.status || 'pending').toLowerCase(),
    qrCode,
    qrCodeBase64,
  };
}

export async function createCompanyPlanPixPayment(params: {
  orderId: string;
  company: Company;
  plan: Plan;
  action: 'subscribe' | 'renew';
  amountBrl: number;
  req?: Request;
}): Promise<{
  mpPaymentId: string;
  status: string;
  qrCode: string;
  qrCodeBase64: string;
  expiresAt: string;
}> {
  const { orderId, company, plan, action, amountBrl, req } = params;
  const payerEmail = isValidEmail(company.email)
    ? company.email.trim().toLowerCase()
    : `financeiro+${company.id}@upvendasapp.com.br`;
  const identification = buildPayerIdentification(company.document);
  const nameParts = (company.trade_name || company.name || 'Cliente').trim().split(/\s+/).filter(Boolean);
  const firstName = (nameParts[0] || 'Cliente').slice(0, 60);
  const lastName = (nameParts.slice(1).join(' ') || 'Up Vendas').slice(0, 60);
  const appUrl = getAppUrl(req);
  const webhookUrl = appendSourceNewsWebhooks(`${appUrl}/api/webhooks/mercadopago`);
  const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
  const actionLabel = action === 'renew' ? 'Renovação' : 'Assinatura';

  const body: Record<string, unknown> = {
    transaction_amount: Number(amountBrl.toFixed(2)),
    description: `Up Vendas · ${actionLabel} Plano ${plan.name} (30 dias)`,
    payment_method_id: 'pix',
    external_reference: `company_order:${orderId}`,
    date_of_expiration: expiresAt,
    metadata: {
      order_type: 'company_plan',
      order_id: orderId,
      company_id: company.id,
      plan_id: plan.id,
      action,
    },
    payer: {
      email: payerEmail,
      first_name: firstName,
      last_name: lastName,
      ...(identification ? { identification } : {}),
    },
  };

  if (isPublicHttpsUrl(appUrl)) {
    body.notification_url = webhookUrl;
  }

  let payment = await mpRequest<MpPaymentPayload>('/v1/payments', {
    method: 'POST',
    headers: {
      'X-Idempotency-Key': orderId,
    },
    body: JSON.stringify(body),
  });

  if (!payment.id) {
    throw new MercadoPagoError('Mercado Pago não retornou identificador do pagamento PIX.', 502);
  }

  let { qrCode, qrCodeBase64 } = await extractPixData(payment);

  // Fallback read if Mercado Pago hasn't hydrated point_of_interaction on POST response
  if (!qrCode && !qrCodeBase64) {
    try {
      payment = await mpRequest<MpPaymentPayload>(`/v1/payments/${encodeURIComponent(String(payment.id))}`);
      const hydrated = await extractPixData(payment);
      qrCode = hydrated.qrCode;
      qrCodeBase64 = hydrated.qrCodeBase64;
    } catch {
      // Keep original response error check below
    }
  }

  if (!qrCode) {
    throw new MercadoPagoError(
      'Mercado Pago não retornou o código PIX Copia e Cola. Verifique se a conta possui chave Pix ativa.',
      502
    );
  }

  safeLogInfo('MP_COMPANY_PLAN_PIX_CREATED', 'Cobrança PIX criada para plano de empresa.', {
    orderId,
    companyId: company.id,
    planId: plan.id,
    action,
    paymentId: String(payment.id),
  });

  return {
    mpPaymentId: String(payment.id),
    status: String(payment.status || 'pending').toLowerCase(),
    qrCode,
    qrCodeBase64,
    expiresAt: payment.date_of_expiration || expiresAt,
  };
}
