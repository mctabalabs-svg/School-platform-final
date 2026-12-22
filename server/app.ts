import express, { NextFunction, Request, Response } from 'express';
import { initDatabase } from './db.js';
import { database, isExternalDatabaseEnabled, isPreviewDemo, requestDatabaseContext, tenantScope } from './database.js';
import { authRouter, authenticate, publicAuthRouter, requirePlatformAdmin } from './auth.js';
import { platformRouter, publicRouter } from './platform.js';
import { invitationPublicRouter } from './invitations.js';
import { peopleRouter } from './modules/people.js';
import { academicsRouter } from './modules/academics.js';
import { financeRouter, mpesaCallback } from './modules/finance.js';
import { operationsRouter } from './modules/operations.js';
import { POSITIONS, errorMiddleware } from './lib.js';
import { schoolRouter } from './modules/school.js';
import { departmentsRouter } from './modules/departments.js';

/** The only writes a board member may make: their own profile and password. */
const BOARD_ALLOWED_WRITES = new Set(['/auth/me', '/auth/change-password']);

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
  // Use the person's *current* role and status, not the ones in their session token, so role
  // changes, handovers and suspensions take effect immediately.
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const user = (req as any).user;
    if (!user || user.role === 'platform_admin') return next();
    database
      .query<any>(
        `SELECT u.role, u.status, t.id AS staff_id,
                ARRAY(SELECT sp.position FROM staff_positions sp WHERE sp.staff_id = t.id) AS positions,
                ARRAY(SELECT d.name FROM departments d WHERE d.head_staff_id = t.id) AS departments_led
         FROM users u LEFT JOIN teachers t ON t.user_id = u.id AND t.status = 'active'
         WHERE u.id = $1 LIMIT 1;`,
        [user.id]
      )
      .then(({ rows }) => {
        const row = rows[0];
        if (!row || row.status !== 'active') {
          return res.status(401).json({ error: 'Your account is no longer active. Please sign in again or contact your school.' });
        }
        user.role = row.role;
        user.staff_id = row.staff_id || null;
        user.positions = row.positions || [];
        user.departments_led = row.departments_led || [];
        // Responsibilities add capabilities; board members stay view-only regardless.
        user.capabilities =
          row.role === 'board'
            ? []
            : [...new Set((user.positions as string[]).flatMap((p) => POSITIONS[p]?.capabilities || []))];
        next();
      })
      .catch(next);
  });
  app.use('/api/auth', authRouter);

  // Everything below belongs to a school workspace.
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const role = (req as any).user?.role;
    if (role === 'platform_admin') {
      return res.status(403).json({ error: 'Platform accounts do not have a school workspace.' });
    }
    // Board of Management members have view-only access to the whole school. They may still
    // manage their own account (profile and password).
    if (role === 'board' && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !BOARD_ALLOWED_WRITES.has(req.path)) {
      return res.status(403).json({ error: 'Board members have view-only access. Ask a school administrator to make this change.' });
    }
    next();
  });
  app.use('/api', schoolRouter);
  app.use('/api', departmentsRouter);
  app.use('/api', peopleRouter);
  app.use('/api', academicsRouter);
  app.use('/api', financeRouter);
  app.use('/api', operationsRouter);

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use(errorMiddleware);
  return app;
}
