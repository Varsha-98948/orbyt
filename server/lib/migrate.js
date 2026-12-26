import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MIGRATIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'migrations');
export const ENVIRONMENTS = ['local', 'test', 'development', 'production'];

/**
 * A connection that can hold a session open.
 * @typedef {object} SessionConnection
 * @property {(sqlText: string) => Promise<unknown>} exec Runs one or more statements without parameters.
 * @property {(text: string, params?: unknown[]) => Promise<any[]>} query
 */

export function readMigrations(dir = MIGRATIONS_DIR) {
  return fs
    .readdirSync(dir)
    .filter((f) => /^\d{4}_[\w-]+\.sql$/.test(f))
    .sort()
    .map((file) => {
      // Normalise line endings so that a Windows checkout has the same checksum.
      const sql = fs.readFileSync(path.join(dir, file), 'utf8').replace(/\r\n/g, '\n');
      return { id: file.replace(/\.sql$/, ''), sql, checksum: createHash('sha256').update(sql).digest('hex') };
    });
}

/** @param {SessionConnection} conn */
export async function migrationStatus(conn, dir = MIGRATIONS_DIR) {
  const files = readMigrations(dir);
  const [exists] = await conn.query(`SELECT to_regclass('public.orbyt_migrations') IS NOT NULL AS ok`);
  const applied = exists.ok ? await conn.query('SELECT id, checksum, applied_at FROM public.orbyt_migrations ORDER BY id') : [];
  const environment = exists.ok
    ? (await conn.query(`SELECT value FROM public.orbyt_meta WHERE key = 'environment'`))[0]?.value ?? null
    : null;
  const byId = new Map(applied.map((a) => [a.id, a]));
  return {
    environment,
    migrations: files.map((f) => ({
      id: f.id,
      appliedAt: byId.get(f.id)?.applied_at ?? null,
      changedSinceApplied: byId.has(f.id) && byId.get(f.id).checksum !== f.checksum,
    })),
    unknown: applied.filter((a) => !files.some((f) => f.id === a.id)).map((a) => a.id),
  };
}

/**
 * Applies pending migrations in order, each in its own transaction, and records which
 * environment this database belongs to.
 *
 * @param {SessionConnection} conn
 * @param {{ environment: string, relabel?: boolean, dir?: string, log?: (line: string) => void }} options
 */
export async function migrate(conn, { environment, relabel = false, dir = MIGRATIONS_DIR, log = () => {} }) {
  if (!ENVIRONMENTS.includes(environment)) {
    throw new Error(`Unknown environment "${environment}". Use one of: ${ENVIRONMENTS.join(', ')}.`);
  }
  const files = readMigrations(dir);
  const ran = [];

  // Held until the connection closes, so two deploys cannot migrate at the same time.
  await conn.query('SELECT pg_advisory_lock(727274001)');
  try {
    await conn.exec(`
      CREATE TABLE IF NOT EXISTS public.orbyt_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS public.orbyt_migrations (
        id TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );`);

    const current = (await conn.query(`SELECT value FROM public.orbyt_meta WHERE key = 'environment'`))[0]?.value;
    if (current && current !== environment && !relabel) {
      throw new Error(`This database is marked "${current}", not "${environment}". Nothing was changed.`);
    }
    const applied = new Map((await conn.query('SELECT id, checksum FROM public.orbyt_migrations')).map((r) => [r.id, r.checksum]));
    for (const m of files) {
      if (applied.has(m.id) && applied.get(m.id) !== m.checksum) {
        throw new Error(`Migration ${m.id} was edited after it was applied. Add a new migration instead.`);
      }
    }

    for (const m of files.filter((f) => !applied.has(f.id))) {
      await conn.exec('BEGIN');
      try {
        await conn.exec(m.sql);
        await conn.query('INSERT INTO public.orbyt_migrations (id, checksum) VALUES ($1, $2)', [m.id, m.checksum]);
        await conn.exec('COMMIT');
      } catch (err) {
        await conn.exec('ROLLBACK');
        throw new Error(`Migration ${m.id} failed and was rolled back: ${err.message}`, { cause: err });
      }
      ran.push(m.id);
      log(`applied ${m.id}`);
    }

    await conn.query(
      `INSERT INTO public.orbyt_meta (key, value) VALUES ('environment', $1)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [environment]
    );
  } finally {
    await conn.query('SELECT pg_advisory_unlock(727274001)');
  }
  return ran;
}

/**
 * Refuses to start against the wrong database or an out-of-date schema.
 * @param {import('./db.js').Db} db
 * @param {string} environment
 */
export async function assertDatabaseReady(db, environment, dir = MIGRATIONS_DIR) {
  const [{ ok }] = await db.query(`SELECT to_regclass('public.orbyt_migrations') IS NOT NULL AS ok`);
  if (!ok) {
    throw new Error(
      `This database has never been migrated. If it is really your ${environment} database, run: npm run db:migrate -- --env ${environment}`
    );
  }
  const [meta] = await db.query(`SELECT value FROM public.orbyt_meta WHERE key = 'environment'`);
  if (meta?.value !== environment) {
    throw new Error(`Refusing to start: this process is "${environment}" but the database is marked "${meta?.value ?? 'nothing'}".`);
  }
  const applied = new Set((await db.query('SELECT id FROM public.orbyt_migrations')).map((r) => r.id));
  const pending = readMigrations(dir).filter((m) => !applied.has(m.id));
  if (pending.length) {
    throw new Error(`Pending migrations: ${pending.map((m) => m.id).join(', ')}. Run: npm run db:migrate -- --env ${environment}`);
  }
}
