import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { attachErrorHandler, createApiApp } from './server/app.js';
import { initSchema } from './server/db.js';
import { safeLogError, safeLogInfo } from './server/utils/safeLog.js';

async function startServer() {
  await initSchema();

  const app = createApiApp();
  const httpServer = http.createServer(app);
  const PORT = 3000;

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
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

  attachErrorHandler(app);

  httpServer.listen(PORT, '0.0.0.0', () => {
    safeLogInfo('SERVER_READY', `Up Vendas server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  safeLogError('SERVER_FATAL_BOOT', err);
  process.exit(1);
});
