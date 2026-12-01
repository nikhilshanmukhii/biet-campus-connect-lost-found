import fs from 'node:fs/promises';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import pg from 'pg';
import { env } from '../config/env.js';

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface DbExecutor {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<QueryResult<T>>;
  exec(sql: string): Promise<void>;
}

export interface DbContextOptions {
  userId?: string | null;
  roleCode?: string | null;
  authLookup?: boolean;
  publicAsset?: boolean;
  asSuperuser?: boolean;
}

export interface AppDatabase extends DbExecutor {
  withContext<T>(
    ctx: DbContextOptions,
    fn: (tx: DbExecutor) => Promise<T>
  ): Promise<T>;
  close(): Promise<void>;
  readonly kind: 'postgres' | 'pglite';
}

function createMutex() {
  let queue: Promise<void> = Promise.resolve();
  return async function runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const prev = queue;
    let release!: () => void;
    queue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  };
}

export async function createDatabase(options?: {
  databaseUrl?: string;
  pgliteDataDir?: string;
  inMemory?: boolean;
}): Promise<AppDatabase> {
  const databaseUrl = options?.databaseUrl ?? env.databaseUrl;

  if (databaseUrl && !options?.inMemory) {
    const pool = new pg.Pool({ connectionString: databaseUrl });
    return {
      kind: 'postgres',
      async query<T extends Record<string, unknown>>(sql: string, params?: unknown[]) {
        const res = await pool.query<T>(sql, params);
        return { rows: res.rows, rowCount: res.rowCount ?? res.rows.length };
      },
      async exec(sql: string) {
        await pool.query(sql);
      },
      async withContext<T>(
        ctx: DbContextOptions,
        fn: (tx: DbExecutor) => Promise<T>
      ): Promise<T> {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          if (!ctx.asSuperuser) {
            await client.query('SET LOCAL ROLE biet_app');
          }
          await client.query("SELECT set_config('app.user_id', $1, true)", [
            ctx.userId ?? '',
          ]);
          await client.query("SELECT set_config('app.role_code', $1, true)", [
            ctx.roleCode ?? 'ANONYMOUS',
          ]);
          await client.query("SELECT set_config('app.auth_lookup', $1, true)", [
            ctx.authLookup ? '1' : '0',
          ]);
          await client.query("SELECT set_config('app.public_asset', $1, true)", [
            ctx.publicAsset ? '1' : '0',
          ]);

          const tx: DbExecutor = {
            async query<R extends Record<string, unknown>>(
              sql: string,
              params?: unknown[]
            ) {
              const res = await client.query<R>(sql, params);
              return {
                rows: res.rows,
                rowCount: res.rowCount ?? res.rows.length,
              };
            },
            async exec(sql: string) {
              await client.query(sql);
            },
          };

          const result = await fn(tx);
          await client.query('COMMIT');
          return result;
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      },
      async close() {
        await pool.end();
      },
    };
  }

  let pglite: PGlite;
  if (options?.inMemory) {
    pglite = new PGlite({ extensions: { pg_trgm, pgcrypto } });
  } else {
    const dataDir = options?.pgliteDataDir ?? env.pgliteDataDir;
    await fs.mkdir(path.dirname(dataDir), { recursive: true });
    pglite = new PGlite(dataDir, { extensions: { pg_trgm, pgcrypto } });
  }
  await pglite.waitReady;

  const runExclusive = createMutex();

  return {
    kind: 'pglite',
    async query<T extends Record<string, unknown>>(sql: string, params?: unknown[]) {
      return runExclusive(async () => {
        const res = await pglite.query<T>(sql, params);
        return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
      });
    },
    async exec(sql: string) {
      return runExclusive(async () => {
        await pglite.exec(sql);
      });
    },
    async withContext<T>(
      ctx: DbContextOptions,
      fn: (tx: DbExecutor) => Promise<T>
    ): Promise<T> {
      return runExclusive(async () => {
        return pglite.transaction(async (pgTx) => {
          if (!ctx.asSuperuser) {
            await pgTx.query('SET LOCAL ROLE biet_app');
          }
          await pgTx.query("SELECT set_config('app.user_id', $1, true)", [
            ctx.userId ?? '',
          ]);
          await pgTx.query("SELECT set_config('app.role_code', $1, true)", [
            ctx.roleCode ?? 'ANONYMOUS',
          ]);
          await pgTx.query("SELECT set_config('app.auth_lookup', $1, true)", [
            ctx.authLookup ? '1' : '0',
          ]);
          await pgTx.query("SELECT set_config('app.public_asset', $1, true)", [
            ctx.publicAsset ? '1' : '0',
          ]);

          const tx: DbExecutor = {
            async query<R extends Record<string, unknown>>(
              sql: string,
              params?: unknown[]
            ) {
              const res = await pgTx.query<R>(sql, params);
              return {
                rows: res.rows,
                rowCount: res.affectedRows ?? res.rows.length,
              };
            },
            async exec(sql: string) {
              await pgTx.exec(sql);
            },
          };

          return fn(tx);
        });
      });
    },
    async close() {
      await pglite.close();
    },
  };
}
