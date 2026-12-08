import express, { type Express } from 'express';
import { DatabaseConfigError, getDatabaseMode, initSchema } from './db';
import { securityHeaders, strictCors } from './middleware/security';
import { authRouter } from './routes/authRoutes';
import { companyRouter } from './routes/companyRoutes';
import { masterRouter } from './routes/masterRoutes';
import { mercadoPagoRouter } from './routes/mercadoPagoRoutes';
import { asyncHandler } from './utils/asyncHandler';
import { safeLogError } from './utils/safeLog';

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
      await initSchema();
      res.json({
        ok: true,
        db: getDatabaseMode(),
        timestamp: new Date().toISOString(),
      });
    })
  );

  app.use(
    '/api',
    asyncHandler(async (_req, _res, next) => {
      await initSchema();
      next();
    })
  );

  app.use('/api/auth', authRouter);
  app.use('/api/master', masterRouter);
  app.use('/api/company', companyRouter);
  app.use('/api/mercadopago', mercadoPagoRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Rota de API não encontrada.' });
  });

  return app;
}

export function attachErrorHandler(app: Express): void {
  app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    safeLogError('SERVER_UNHANDLED_ERROR', err, { path: req.path, method: req.method });
    if (res.headersSent) return;

    const status =
      err && typeof err === 'object' && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 500;
    const rawMsg = err instanceof Error && err.message ? err.message : 'Erro interno no servidor.';
    const isSafeConfigError = err instanceof DatabaseConfigError;
    const message =
      process.env.NODE_ENV === 'production' && status >= 500 && !isSafeConfigError
        ? 'Erro interno no servidor.'
        : rawMsg;

    if (req.path.startsWith('/api')) {
      res.status(status).json({ error: message });
      return;
    }
    res.status(status).send(message);
  });
}
