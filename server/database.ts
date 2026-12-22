import { AsyncLocalStorage } from 'node:async_hooks';
import { PGlite } from '@electric-sql/pglite';
import { Pool, PoolClient } from 'pg';
import { NextFunction, Request, Response } from 'express';

/**
 * Database access layer.
 *
 * - Production / Docker: a PostgreSQL pool (DATABASE_URL). Each authenticated request
 *   checks out one connection and pins `search_path` to the caller's school schema.
 * - Local development: an embedded PGlite instance. PGlite is a single connection, so
 *   API requests are serialised through a mutex; each request still gets its own
 *   `search_path`, which means multi-school tenancy works locally exactly as in production.
 */

type QueryResult<T = any> = { rows: T[]; rowCount?: number | null };
export type Queryable = {
  query: <T = any>(sql: string, params?: any[]) => Promise<QueryResult<T>>;
};

type Context = {
  client: PoolClient | null; // null in PGlite mode
  schema: string;
  txDepth: number;
};

const contextStore = new AsyncLocalStorage<Context>();

/**
 * Connection string. Each request pins `search_path` to its school's schema for the whole session,
 * so a *direct* (session) connection is required. Vercel's Supabase and Neon integrations inject
 * both pooled and direct URLs; the direct ones are preferred here.
 */
export const databaseUrl =
  process.env.DATABASE_URL_UNPOOLED || // Neon
  process.env.POSTGRES_URL_NON_POOLING || // Supabase / Vercel Postgres
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL ||
  '';

// Transaction-mode poolers (PgBouncer, Supabase :6543, Neon "-pooler" hosts) reuse server
// connections between statements, which would mix schools' schemas. Refuse to start.
if (databaseUrl && /:6543\b|-pooler\.|pgbouncer=true/i.test(databaseUrl) && process.env.ALLOW_POOLED_DATABASE !== 'true') {
  throw new Error(
    'The database URL points at a transaction pooler. Use the direct connection string ' +
      '(DATABASE_URL_UNPOOLED, POSTGRES_URL_NON_POOLING, or the port-5432 URL) so each school stays isolated.'
  );
}

/**
 * Demo preview: deployed on Vercel without a database. Runs the demo school in memory so the
 * live site works; sign-up is disabled because data does not persist between instances.
 */
export const isPreviewDemo = !databaseUrl && Boolean(process.env.VERCEL);

if (process.env.NODE_ENV === 'production' && !databaseUrl && !isPreviewDemo) {
  throw new Error('DATABASE_URL must be configured in production.');
}

const pool = databaseUrl
  ? new Pool({
      connectionString: databaseUrl,
      // Hosted Postgres (Supabase, Neon…) requires TLS; local Docker Postgres does not.
      ssl: /sslmode=require|supabase|neon\.tech/i.test(databaseUrl) ? { rejectUnauthorized: false } : undefined,
      max: Number(process.env.DATABASE_POOL_MAX || 10),
      connectionTimeoutMillis: 10_000,
      idleTimeoutMillis: 30_000,
    })
  : null;

const localDatabase = pool ? null : new PGlite(process.env.PGLITE_DATA_DIR || undefined);

export const isExternalDatabaseEnabled = Boolean(pool);

/* ------------------------------------------------------------------ */
/* PGlite request mutex                                                 */
/* ------------------------------------------------------------------ */

let lockChain: Promise<void> = Promise.resolve();
function acquireLocalLock(): Promise<() => void> {
  let release!: () => void;
  const next = new Promise<void>((resolve) => (release = resolve));
  const previous = lockChain;
  lockChain = previous.then(() => next);
  return previous.then(() => {
    let released = false;
    return () => {
      if (!released) {
        released = true;
        release();
      }
    };
  });
}

/* ------------------------------------------------------------------ */
/* Schema names                                                         */
/* ------------------------------------------------------------------ */

export function assertSchemaName(schema: string) {
  if (!/^public$|^school_[a-f0-9]{32}$/.test(schema)) {
    throw new Error('Invalid database schema name.');
  }
  return `"${schema}"`;
}

/* ------------------------------------------------------------------ */
/* Query + transactions                                                 */
/* ------------------------------------------------------------------ */

let savepointCounter = 0;

async function rawQuery<T = any>(sql: string, params?: any[]): Promise<QueryResult<T>> {
  const ctx = contextStore.getStore();
  if (!pool) {
    return localDatabase!.query<T>(sql, params) as Promise<QueryResult<T>>;
  }
  if (ctx?.client) return ctx.client.query(sql, params) as any;
  return pool.query(sql, params) as any;
}

export const database = {
  query: rawQuery,

  /**
   * Runs the callback in a transaction. Nested calls use savepoints.
   * Outside a request context (startup tasks) a dedicated connection is used.
   */
  async transaction<T>(callback: (tx: Queryable) => Promise<T>): Promise<T> {
    const ctx = contextStore.getStore();

    if (pool && !ctx?.client) {
      const client = await pool.connect();
      try {
        return await contextStore.run({ client, schema: 'public', txDepth: 0 }, () =>
          database.transaction(callback)
        );
      } finally {
        client.release();
      }
    }

    const active: Context = ctx ?? { client: null, schema: 'public', txDepth: 0 };
    const run = async () => {
      const nested = active.txDepth > 0;
      const savepoint = `sp_${++savepointCounter}`;
      await rawQuery(nested ? `SAVEPOINT ${savepoint}` : 'BEGIN');
      active.txDepth += 1;
      try {
        const result = await callback({ query: rawQuery });
        await rawQuery(nested ? `RELEASE SAVEPOINT ${savepoint}` : 'COMMIT');
        return result;
      } catch (error) {
        await rawQuery(nested ? `ROLLBACK TO SAVEPOINT ${savepoint}` : 'ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        active.txDepth -= 1;
      }
    };
    return ctx ? run() : contextStore.run(active, run);
  },
};

/**
 * Runs `callback` with `search_path` pointed at `schema`, restoring the previous schema
 * afterwards. Works inside or outside a request.
 */
export async function withDatabaseSchema<T>(schema: string, callback: () => Promise<T>): Promise<T> {
  const quoted = assertSchemaName(schema);
  const ctx = contextStore.getStore();

  // Reuse the current connection only if one is pinned (pg) or we are on PGlite.
  if (ctx && (ctx.client || !pool)) {
    const previous = ctx.schema;
    await rawQuery(`SET search_path TO ${quoted}`);
    try {
      return await contextStore.run({ ...ctx, schema }, callback);
    } finally {
      await rawQuery(`SET search_path TO ${assertSchemaName(previous)}`);
    }
  }

  if (!pool) {
    // Startup path in PGlite mode: no concurrent requests exist yet.
    return contextStore.run({ client: null, schema: 'public', txDepth: 0 }, () =>
      withDatabaseSchema(schema, callback)
    );
  }

  const client = await pool.connect();
  try {
    await client.query(`SET search_path TO ${quoted}`);
    return await contextStore.run({ client, schema, txDepth: 0 }, callback);
  } finally {
    await client.query('RESET search_path').catch(() => undefined);
    client.release();
  }
}

/* ------------------------------------------------------------------ */
/* Express middleware                                                   */
/* ------------------------------------------------------------------ */

/**
 * Attaches a database context to every API request. In PGlite mode this also takes the
 * global lock so requests cannot interleave `search_path` changes.
 */
export function requestDatabaseContext(_req: Request, res: Response, next: NextFunction) {
  if (pool) {
    // Unauthenticated routes use the pool with the default (public) search_path.
    // Authenticated routes get a pinned client from `tenantScope`.
    return contextStore.run({ client: null, schema: 'public', txDepth: 0 }, next);
  }

  acquireLocalLock()
    .then(async (release) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(safety);
        localDatabase!
          .query('ROLLBACK')
          .catch(() => undefined)
          .then(() => localDatabase!.query('SET search_path TO "public"'))
          .catch(() => undefined)
          .finally(release);
      };
      // Never let a stuck request hold the embedded database forever.
      const safety = setTimeout(finish, 60_000);
      res.once('finish', finish);
      res.once('close', finish);
      await localDatabase!.query('SET search_path TO "public"');
      contextStore.run({ client: null, schema: 'public', txDepth: 0 }, next);
    })
    .catch(next);
}

type SchoolLookup = { schema_name: string; status: string };

/**
 * Pins the request to the authenticated user's school schema.
 * Must run after authentication middleware.
 */
export function tenantScope(req: Request, res: Response, next: NextFunction) {
  const user = (req as Request & { user?: { role?: string; school_id?: string } }).user;
  if (!user?.school_id) {
    return res.status(401).json({ error: 'An authenticated school session is required.' });
  }
  if (user.role === 'platform_admin') return next();

  rawQuery<SchoolLookup>('SELECT schema_name, status FROM public.schools WHERE id = $1 LIMIT 1;', [user.school_id])
    .then(({ rows }) => {
      const school = rows[0];
      if (!school) return res.status(403).json({ error: 'School workspace not found.' });
      if (school.status === 'suspended') {
        return res.status(403).json({ error: 'This school workspace is suspended. Contact support.' });
      }
      return pinSchema(school.schema_name, res, next);
    })
    .catch(next);
}

function pinSchema(schema: string, res: Response, next: NextFunction) {
  const quoted = assertSchemaName(schema);

  if (!pool) {
    rawQuery(`SET search_path TO ${quoted}`)
      .then(() => contextStore.run({ client: null, schema, txDepth: 0 }, next))
      .catch(next);
    return;
  }

  pool
    .connect()
    .then((client) => {
      client
        .query(`SET search_path TO ${quoted}`)
        .then(() => {
          let cleaned = false;
          const cleanup = () => {
            if (cleaned) return;
            cleaned = true;
            void client
              .query('ROLLBACK')
              .catch(() => undefined)
              .then(() => client.query('RESET search_path').catch(() => undefined))
              .then(() => client.release())
              .catch((error) => client.release(error));
          };
          res.once('finish', cleanup);
          res.once('close', cleanup);
          contextStore.run({ client, schema, txDepth: 0 }, next);
        })
        .catch((error) => {
          client.release(error);
          next(error);
        });
    })
    .catch(next);
}

export function currentSchema() {
  return contextStore.getStore()?.schema ?? 'public';
}
