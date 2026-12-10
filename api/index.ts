import type { IncomingMessage, ServerResponse } from 'http';

type ExpressHandler = (req: IncomingMessage, res: ServerResponse) => void;

let cachedApp: ExpressHandler | null = null;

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

function classifyBootstrapError(err: unknown): {
  status: number;
  error: string;
  code: string;
  hint: string;
} {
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
      error: 'Falha ao carregar módulo interno da função serverless na Vercel.',
      code: 'SERVERLESS_MODULE_NOT_FOUND',
      hint: 'Verifique os Function Logs de /api na Vercel para identificar o módulo ausente no bundle.',
    };
  }

  if (rawMessage.includes('Dynamic require') || errCode === 'ERR_REQUIRE_ESM') {
    return {
      status: 500,
      error: 'Erro de compatibilidade ESM/CommonJS ao carregar a API serverless na Vercel.',
      code: 'SERVERLESS_MODULE_FORMAT_ERROR',
      hint: 'Verifique os Function Logs de /api na Vercel e o build de api/index.ts.',
    };
  }

  return {
    status: 500,
    error: 'Falha ao inicializar a API serverless na Vercel.',
    code:
      errCode && /^[A-Z0-9_]{3,40}$/.test(errCode)
        ? `BOOTSTRAP_${errCode}`
        : 'SERVERLESS_BOOTSTRAP_ERROR',
    hint: 'Verifique os Function Logs de /api na Vercel e confirme TURSO_DATABASE_URL, TURSO_AUTH_TOKEN e SESSION_SECRET.',
  };
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    if (!cachedApp) {
      const { attachErrorHandler, createApiApp } = await import('../server/app');
      const app = createApiApp();
      attachErrorHandler(app);
      cachedApp = app as unknown as ExpressHandler;
    }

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
        cachedApp!(req, res);
      } catch (invokeErr) {
        if (!res.headersSent && !res.writableEnded) {
          sendJsonError(res, 500, classifyBootstrapError(invokeErr));
        }
        done();
      }
    });
  } catch (err) {
    console.error('[VERCEL_ENTRYPOINT_ERROR]', err instanceof Error ? err.message : String(err));
    try {
      const { classifyDatabaseError } = await import('../server/db');
      const classified = classifyDatabaseError(err);
      if (classified.code !== 'DB_QUERY_FAILED') {
        sendJsonError(res, classified.status, {
          error: classified.message,
          code: classified.code,
          ...(classified.hint ? { hint: classified.hint } : {}),
        });
        return;
      }
    } catch {
      // Ignore secondary import failure during fallback classification
    }
    sendJsonError(res, 500, classifyBootstrapError(err));
  }
}
