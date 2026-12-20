import type { NextFunction, Request, Response } from 'express';
import type { AuthenticatedRequest } from '../auth.js';
import { safeLogWarn } from '../utils/safeLog.js';

const PRODUCTION_ORIGINS = [
  'https://upvendasapp.com.br',
  'https://www.upvendasapp.com.br',
];

function normalizeOrigin(raw: string): string | null {
  try {
    const cleaned = raw.trim().replace(/^["']|["']$/g, '');
    if (!cleaned) return null;
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

function buildAllowedOrigins(req: Request): Set<string> {
  const allowed = new Set<string>(PRODUCTION_ORIGINS);

  const envAppUrl = normalizeOrigin(process.env.APP_URL || '');
  if (envAppUrl) allowed.add(envAppUrl);

  const publicAppUrl = normalizeOrigin(process.env.PUBLIC_APP_URL || '');
  if (publicAppUrl) allowed.add(publicAppUrl);

  const extra = (process.env.ALLOWED_ORIGINS || '').split(',');
  for (const item of extra) {
    const norm = normalizeOrigin(item);
    if (norm) allowed.add(norm);
  }

  const forwardedHost = (req.headers['x-forwarded-host'] as string) || '';
  const host = (forwardedHost || req.get('host') || '').split(',')[0].trim();
  const forwardedProto = ((req.headers['x-forwarded-proto'] as string) || req.protocol || 'https')
    .split(',')[0]
    .trim()
    .toLowerCase();

  if (host) {
    const primary = normalizeOrigin(`${forwardedProto === 'http' ? 'http' : 'https'}://${host}`);
    if (primary) allowed.add(primary);
    const httpsAlt = normalizeOrigin(`https://${host}`);
    if (httpsAlt) allowed.add(httpsAlt);
  }

  if (process.env.NODE_ENV !== 'production') {
    allowed.add('http://localhost:3000');
    allowed.add('http://127.0.0.1:3000');
  }

  return allowed;
}

export function securityHeaders(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=(self)');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');

  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || '').toLowerCase();
  if (req.secure || proto.includes('https')) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  next();
}

export function strictCors(req: Request, res: Response, next: NextFunction): void {
  const originHeader = req.headers.origin;
  if (!originHeader) {
    // Non-browser requests (webhooks, curl, same-origin server calls)
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
    return;
  }

  const normalizedOrigin = normalizeOrigin(originHeader);
  const allowedOrigins = buildAllowedOrigins(req);

  if (!normalizedOrigin || !allowedOrigins.has(normalizedOrigin)) {
    safeLogWarn('SECURITY_CORS_BLOCKED', 'Origem bloqueada pela política de CORS.', {
      origin: originHeader,
      path: req.path,
      method: req.method,
    });
    res.status(403).json({ error: 'Origem não autorizada pela política de CORS.' });
    return;
  }

  res.setHeader('Access-Control-Allow-Origin', normalizedOrigin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
  res.setHeader('Access-Control-Max-Age', '600');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  next();
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: {
  name: string;
  windowMs: number;
  maxRequests: number;
  keyGenerator?: (req: AuthenticatedRequest) => string;
}) {
  const buckets = new Map<string, RateBucket>();
  let lastPrune = Date.now();

  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const now = Date.now();

    if (now - lastPrune > options.windowMs) {
      for (const [k, b] of buckets.entries()) {
        if (b.resetAt <= now) {
          buckets.delete(k);
        }
      }
      lastPrune = now;
    }

    const clientIp =
      ((req.headers['x-forwarded-for'] as string) || '').split(',')[0].trim() ||
      req.ip ||
      req.socket.remoteAddress ||
      'unknown';

    const customSuffix = options.keyGenerator ? options.keyGenerator(req) : '';
    const actorSuffix = req.auth?.sub ? `:sub:${req.auth.sub}` : '';
    const key = `${options.name}:${clientIp}${actorSuffix}${customSuffix ? `:${customSuffix}` : ''}`;

    const existing = buckets.get(key);
    let bucket: RateBucket;
    if (!existing || existing.resetAt <= now) {
      bucket = { count: 1, resetAt: now + options.windowMs };
      buckets.set(key, bucket);
    } else {
      existing.count += 1;
      bucket = existing;
    }

    const remaining = Math.max(0, options.maxRequests - bucket.count);
    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (bucket.count > options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      safeLogWarn('SECURITY_RATE_LIMIT', `Limite de requisições excedido em ${options.name}.`, {
        limiter: options.name,
        path: req.path,
        retryAfterSec,
      });
      res.status(429).json({
        error: `Muitas requisições em sequência. Aguarde ${retryAfterSec} segundo(s) e tente novamente.`,
      });
      return;
    }

    next();
  };
}
