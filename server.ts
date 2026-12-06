import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { initSchema } from './server/db';
import { securityHeaders, strictCors } from './server/middleware/security';
import { authRouter } from './server/routes/authRoutes';
import { companyRouter } from './server/routes/companyRoutes';
import { masterRouter } from './server/routes/masterRoutes';
import { mercadoPagoRouter } from './server/routes/mercadoPagoRoutes';
import { safeLogError, safeLogInfo } from './server/utils/safeLog';

async function startServer() {
  initSchema();

  const app = express();
  const PORT = 3000;

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(securityHeaders);
  app.use('/api', strictCors);
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/master', masterRouter);
  app.use('/api/company', companyRouter);
  app.use('/api/mercadopago', mercadoPagoRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Rota de API não encontrada.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    safeLogError('SERVER_UNHANDLED_ERROR', err, { path: req.path, method: req.method });
    if (res.headersSent) return;
    const status =
      err && typeof err === 'object' && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 500;
    const rawMsg = err instanceof Error && err.message ? err.message : 'Erro interno no servidor.';
    const message = process.env.NODE_ENV === 'production' && status >= 500 ? 'Erro interno no servidor.' : rawMsg;
    if (req.path.startsWith('/api')) {
      res.status(status).json({ error: message });
      return;
    }
    res.status(status).send(message);
  });

  app.listen(PORT, '0.0.0.0', () => {
    safeLogInfo('SERVER_READY', `Up Vendas server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  safeLogError('SERVER_FATAL_BOOT', err);
  process.exit(1);
});
