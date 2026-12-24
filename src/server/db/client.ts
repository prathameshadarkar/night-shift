// The database. PGlite is PostgreSQL running inside Node, so nothing needs installing.
// Everything else in the app talks to the small Db interface below, which a normal
// PostgreSQL client can also satisfy.
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { SCHEMA, SCHEMA_VERSION } from './schema';

export type Row = Record<string, unknown>;

export interface Db {
  query<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  one<T = Row>(sql: string, params?: unknown[]): Promise<T | null>;
  exec(sql: string): Promise<void>;
  /** Runs the function in one transaction. Inside a transaction it just runs the function. */
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

type Queryable = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>;
  exec: (sql: string) => Promise<unknown>;
};

function wrap(q: Queryable, root: PGlite | null): Db {
  const db: Db = {
    async query<T = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
      const r = await q.query(sql, params);
      return r.rows as T[];
    },
    async one<T = Row>(sql: string, params: unknown[] = []): Promise<T | null> {
      const rows = await db.query<T>(sql, params);
      return rows[0] ?? null;
    },
    async exec(sql: string): Promise<void> {
      await q.exec(sql);
    },
    async tx<T>(fn: (inner: Db) => Promise<T>): Promise<T> {
      if (!root) return fn(db);
      return (await root.transaction(async (t) => fn(wrap(t as unknown as Queryable, null)))) as T;
    },
    async close(): Promise<void> {
      if (root) await root.close();
    },
  };
  return db;
}

async function migrate(db: Db): Promise<void> {
  await db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const current = await db.one<{ value: string }>("SELECT value FROM meta WHERE key = 'schema_version'");
  if (current && current.value !== SCHEMA_VERSION) {
    await db.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  }
  for (const part of SCHEMA) await db.exec(part);
  await db.query("INSERT INTO meta (key, value) VALUES ('schema_version', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [SCHEMA_VERSION]);
  await db.exec('INSERT INTO control (id, stop_all) VALUES (1, FALSE) ON CONFLICT (id) DO NOTHING');
}

/** Opens a database. With no folder it lives in memory and disappears with the process, which is what tests want. */
export async function openDb(dataDir?: string): Promise<Db> {
  if (dataDir) fs.mkdirSync(dataDir, { recursive: true });
  const pg = dataDir ? new PGlite(dataDir) : new PGlite();
  await pg.waitReady;
  const db = wrap(pg as unknown as Queryable, pg);
  await migrate(db);
  return db;
}

const globalStore = globalThis as unknown as { __nightShiftDb?: Promise<Db> };

/** The app's one database, shared by every request in this process. */
export function appDb(): Promise<Db> {
  if (!globalStore.__nightShiftDb) {
    // The folder is chosen when the app runs, so the build must not try to follow it.
    const dir = path.resolve(/* turbopackIgnore: true */ process.cwd(), process.env.NIGHT_SHIFT_DATA_DIR || '.data/pg');
    globalStore.__nightShiftDb = openDb(dir);
  }
  return globalStore.__nightShiftDb;
}

/** JSON for a jsonb column. Always pair with a ::jsonb cast in the SQL. */
export function json(value: unknown): string {
  return JSON.stringify(value ?? null);
}

/** A timestamp for a timestamptz column. */
export function ts(date: Date): string {
  return date.toISOString();
}
