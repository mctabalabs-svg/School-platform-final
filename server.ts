import express, { NextFunction, Request, Response } from 'express';
import path from 'path';
import { initDatabase } from './server/db';
import { isExternalDatabaseEnabled, requestDatabaseContext, tenantScope } from './server/database';
import { authRouter, authenticate, publicAuthRouter, requirePlatformAdmin } from './server/auth';
import { platformRouter, publicRouter } from './server/platform';
import { peopleRouter } from './server/modules/people';
import { academicsRouter } from './server/modules/academics';
import { financeRouter, mpesaCallback } from './server/modules/finance';
import { operationsRouter } from './server/modules/operations';
import { errorMiddleware } from './server/lib';

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);
  const isProduction = process.env.NODE_ENV === 'production';

  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : process.env.TRUST_PROXY);

  // Baseline security headers.
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (isProduction) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  });

  await initDatabase();
  console.log(
    isExternalDatabaseEnabled
      ? '[Database] PostgreSQL ready.'
      : '[Database] Embedded PGlite ready (development). Data resets on restart unless PGLITE_DATA_DIR is set.'
  );

  // Larger limit only where bulk uploads happen.
  app.use('/api/students/import', express.json({ limit: '2mb' }));
  app.use('/api', express.json({ limit: '100kb' }));
  app.use('/api', requestDatabaseContext);

  /* ---------------- public ---------------- */
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', database: isExternalDatabaseEnabled ? 'postgresql' : 'pglite' });
  });
  app.use('/api/auth', publicAuthRouter);
  app.use('/api/public', publicRouter);
  app.post('/api/payments/mpesa/callback', mpesaCallback);

  /* ---------------- authenticated ---------------- */
  app.use('/api', authenticate);
  app.use('/api/platform', requirePlatformAdmin, platformRouter);
  app.use('/api', tenantScope);
  app.use('/api/auth', authRouter);

  // Everything below belongs to a school workspace.
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    if ((req as any).user?.role === 'platform_admin') {
      return res.status(403).json({ error: 'Platform accounts do not have a school workspace.' });
    }
    next();
  });
  app.use('/api', peopleRouter);
  app.use('/api', academicsRouter);
  app.use('/api', financeRouter);
  app.use('/api', operationsRouter);

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use(errorMiddleware);

  /* ---------------- frontend ---------------- */
  if (!isProduction) {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath, { maxAge: '1h', index: false }));
    app.get('*', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Server] Listening on http://localhost:${PORT}`);
  });
}

startServer().catch((error) => {
  console.error('[Server] Failed to start:', error);
  process.exit(1);
});
