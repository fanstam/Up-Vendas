import express, { type Express } from 'express';
import { classifyDatabaseError, DatabaseConfigError, getDatabaseMode, initSchema } from './db.js';
import { securityHeaders, strictCors } from './middleware/security.js';
import { authRouter } from './routes/authRoutes.js';
import { companyRouter } from './routes/companyRoutes.js';
import { masterRouter } from './routes/masterRoutes.js';
import { mercadoPagoRouter } from './routes/mercadoPagoRoutes.js';
import { resellerRouter } from './routes/resellerRoutes.js';
import { webhooksRouter } from './routes/webhookRoutes.js';
import { asyncHandler } from './utils/asyncHandler.js';
import { safeLogError } from './utils/safeLog.js';

function isKnownDatabaseFailure(err: unknown): boolean {
  if (err instanceof DatabaseConfigError) return true;
  const classified = classifyDatabaseError(err);
  return classified.code !== 'DB_QUERY_FAILED';
}

export function createApiApp(): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(securityHeaders);
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', strictCors);
  app.use(express.json({ limit: '2mb' }));

  app.get(
    '/api/health',
    asyncHandler(async (_req, res) => {
      try {
        await initSchema();
        res.json({
          ok: true,
          db: getDatabaseMode(),
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        safeLogError('API_HEALTH_ERROR', err);
        const classified = classifyDatabaseError(err);
        res.status(classified.status).json({
          ok: false,
          db: getDatabaseMode(),
          error: classified.message,
          code: classified.code,
          ...(classified.hint ? { hint: classified.hint } : {}),
        });
      }
    })
  );

  app.use(
    '/api',
    asyncHandler(async (_req, res, next) => {
      try {
        await initSchema();
        next();
      } catch (err) {
        safeLogError('API_DB_INIT_ERROR', err);
        if (res.headersSent) return;
        const classified = classifyDatabaseError(err);
        res.status(classified.status).json({
          error: classified.message,
          code: classified.code,
          ...(classified.hint ? { hint: classified.hint } : {}),
        });
      }
    })
  );

  app.use('/api/auth', authRouter);
  app.use('/api/master', masterRouter);
  app.use('/api/company', companyRouter);
  app.use('/api/mercadopago', mercadoPagoRouter);
  app.use('/api/webhooks', webhooksRouter);
  app.use('/api/reseller', resellerRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Rota de API não encontrada.', code: 'API_NOT_FOUND' });
  });

  return app;
}

export function attachErrorHandler(app: Express): void {
  app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    safeLogError('SERVER_UNHANDLED_ERROR', err, { path: req.path, method: req.method });
    if (res.headersSent) return;

    const errRecord = err && typeof err === 'object' ? (err as Record<string, unknown>) : null;
    if (errRecord?.type === 'entity.parse.failed' || (err instanceof SyntaxError && errRecord?.status === 400)) {
      const payload = { error: 'Corpo JSON da requisição inválido.', code: 'INVALID_JSON' };
      if (req.path.startsWith('/api')) {
        res.status(400).json(payload);
        return;
      }
      res.status(400).send(payload.error);
      return;
    }

    if (isKnownDatabaseFailure(err)) {
      const classified = classifyDatabaseError(err);
      if (req.path.startsWith('/api')) {
        res.status(classified.status).json({
          error: classified.message,
          code: classified.code,
          ...(classified.hint ? { hint: classified.hint } : {}),
        });
        return;
      }
      res.status(classified.status).send(classified.message);
      return;
    }

    const status =
      errRecord && typeof errRecord.status === 'number' && errRecord.status >= 400 && errRecord.status < 600
        ? errRecord.status
        : 500;
    const rawMsg = err instanceof Error && err.message ? err.message : 'Erro interno no servidor.';
    const message =
      process.env.NODE_ENV === 'production' && status >= 500 ? 'Erro interno no servidor.' : rawMsg;

    if (req.path.startsWith('/api')) {
      res.status(status).json({
        error: message,
        code: status >= 500 ? 'INTERNAL_SERVER_ERROR' : 'REQUEST_ERROR',
      });
      return;
    }
    res.status(status).send(message);
  });
}
