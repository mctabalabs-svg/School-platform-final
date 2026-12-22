import express, { NextFunction, Request, Response } from 'express';
import { initDatabase } from './db.js';
import { isExternalDatabaseEnabled, isPreviewDemo, requestDatabaseContext, tenantScope } from './database.js';
import { authRouter, authenticate, publicAuthRouter, requirePlatformAdmin } from './auth.js';
import { platformRouter, publicRouter } from './platform.js';
import { invitationPublicRouter } from './invitations.js';
import { peopleRouter } from './modules/people.js';
import { academicsRouter } from './modules/academics.js';
import { financeRouter, mpesaCallback } from './modules/finance.js';
import { operationsRouter } from './modules/operations.js';
import { errorMiddleware } from './lib.js';

/**
 * Builds the API application (database ready, all routes mounted).
 * Used by the long-running server (server.ts) and the Vercel function (api/index.ts).
 */
export async function createApp() {
  const app = express();
  const isProduction = process.env.NODE_ENV === 'production';

  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : process.env.TRUST_PROXY);
  else if (process.env.VERCEL) app.set('trust proxy', 1);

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
      : isPreviewDemo
        ? '[Database] Demo preview: in-memory database with the demo school. Set DATABASE_URL for real data.'
        : '[Database] Embedded PGlite ready (development). Data resets on restart unless PGLITE_DATA_DIR is set.'
  );

  // Larger limit only where bulk uploads happen.
  app.use('/api/students/import', express.json({ limit: '2mb' }));
  app.use('/api', express.json({ limit: '100kb' }));
  app.use('/api', requestDatabaseContext);

  /* ---------------- public ---------------- */
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', database: isExternalDatabaseEnabled ? 'postgresql' : isPreviewDemo ? 'demo-preview' : 'pglite' });
  });
  app.use('/api/auth', publicAuthRouter);
  app.use('/api/public', publicRouter);
  app.use('/api/public', invitationPublicRouter);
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
  return app;
}
