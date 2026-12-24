import type { IncomingMessage, ServerResponse } from 'http';
import { attachErrorHandler, createApiApp } from '../server/app.js';
import { classifyDatabaseError } from '../server/db.js';

type ExpressHandler = (req: IncomingMessage, res: ServerResponse) => void;

let cachedApp: ExpressHandler | null = null;

function getApp(): ExpressHandler {
  if (!cachedApp) {
    const app = createApiApp();
    attachErrorHandler(app);
    cachedApp = app as unknown as ExpressHandler;
  }
  return cachedApp;
}

function sendJsonError(
  res: ServerResponse,
  status: number,
  payload: { error: string; code: string; hint?: string }
): void {
  if (res.headersSent || res.writableEnded) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function classifyRuntimeError(err: unknown): {
  status: number;
  error: string;
  code: string;
  hint?: string;
} {
  const classifiedDb = classifyDatabaseError(err);
  if (classifiedDb.code !== 'DB_QUERY_FAILED') {
    return {
      status: classifiedDb.status,
      error: classifiedDb.message,
      code: classifiedDb.code,
      ...(classifiedDb.hint ? { hint: classifiedDb.hint } : {}),
    };
  }

  const errObj = err && typeof err === 'object' ? (err as Record<string, unknown>) : null;
  const errCode = typeof errObj?.code === 'string' ? errObj.code : '';
  const rawMessage = err instanceof Error ? err.message : String(err || '');

  if (
    errCode === 'ERR_MODULE_NOT_FOUND' ||
    rawMessage.includes('Cannot find module') ||
    rawMessage.includes('Cannot find package')
  ) {
    return {
      status: 500,
      error: 'Falha ao localizar módulo interno da função serverless na Vercel.',
      code: 'SERVERLESS_MODULE_NOT_FOUND',
      hint: 'Verifique os Function Logs de /api na Vercel para confirmar os arquivos incluídos no deploy.',
    };
  }

  return {
    status: 500,
    error: 'Falha ao executar a API serverless na Vercel.',
    code:
      errCode && /^[A-Z0-9_]{3,40}$/.test(errCode)
        ? `SERVERLESS_${errCode}`
        : 'SERVERLESS_RUNTIME_ERROR',
    hint: 'Verifique os Function Logs de /api na Vercel e confirme TURSO_DATABASE_URL, TURSO_AUTH_TOKEN e SESSION_SECRET.',
  };
}

function normalizeVercelApiUrl(req: IncomingMessage): void {
  const rawUrl = req.url || '/';
  const parsed = new URL(rawUrl, 'http://localhost');
  const rewrittenPath = parsed.searchParams.get('__path');

  if (rewrittenPath !== null) {
    parsed.searchParams.delete('__path');
    const cleanedPath = rewrittenPath
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')
      .replace(/^api\/+/, '');
    const safeSegments = cleanedPath
      .split('/')
      .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..');
    const query = parsed.searchParams.toString();
    req.url = `/api${safeSegments.length > 0 ? `/${safeSegments.join('/')}` : ''}${query ? `?${query}` : ''}`;
    return;
  }

  if (parsed.pathname === '/api/index') {
    const query = parsed.searchParams.toString();
    req.url = `/api${query ? `?${query}` : ''}`;
  }
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    normalizeVercelApiUrl(req);
    const app = getApp();

    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      res.once('finish', done);
      res.once('close', done);
      try {
        app(req, res);
      } catch (invokeErr) {
        if (!res.headersSent && !res.writableEnded) {
          sendJsonError(res, 500, classifyRuntimeError(invokeErr));
        }
        done();
      }
    });
  } catch (err) {
    console.error('[VERCEL_ENTRYPOINT_ERROR]', err instanceof Error ? err.message : String(err));
    sendJsonError(res, 500, classifyRuntimeError(err));
  }
}
