import type { IncomingMessage, ServerResponse } from 'http';
import { attachErrorHandler, createApiApp } from '../server/app';
import { classifyDatabaseError } from '../server/db';
import { safeLogError } from '../server/utils/safeLog';

let cachedApp: ReturnType<typeof createApiApp> | null = null;

function getApp() {
  if (!cachedApp) {
    const app = createApiApp();
    attachErrorHandler(app);
    cachedApp = app;
  }
  return cachedApp;
}

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  try {
    const app = getApp();
    app(req as never, res as never);
  } catch (err) {
    safeLogError('VERCEL_ENTRYPOINT_ERROR', err);
    if (!res.headersSent) {
      const classified = classifyDatabaseError(err);
      res.statusCode = classified.status || 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(
        JSON.stringify({
          error: classified.message,
          code: classified.code,
          ...(classified.hint ? { hint: classified.hint } : {}),
        })
      );
    }
  }
}
