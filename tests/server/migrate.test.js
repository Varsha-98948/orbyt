import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { createPgliteDb, pgliteSession } from '../../dev/local-stack.js';
import { MIGRATIONS_DIR, assertDatabaseReady, migrate, migrationStatus } from '../../server/lib/migrate.js';

const AUTH = `CREATE SCHEMA neon_auth;
  CREATE TABLE neon_auth."user" (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT, email TEXT UNIQUE, "emailVerified" BOOLEAN DEFAULT FALSE);`;
const baseline = fs.readFileSync(path.join(MIGRATIONS_DIR, '0001_baseline.sql'), 'utf8');

let pg;
const open = async () => {
  pg = new PGlite();
  await pg.exec(AUTH);
  return pg;
};
afterEach(() => pg?.close());

/** A database as the previous version of Orbyt left it: same tables, no migration records. */
async function openLegacy() {
  await open();
  await pg.exec(baseline);
  await pg.exec(`
    INSERT INTO neon_auth."user" (id, name, email) VALUES ('00000000-0000-4000-8000-000000000001', 'Old', 'old@example.com');
    INSERT INTO public.workspaces (id, user_id, name) VALUES ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'Kept');
    INSERT INTO public.workspace_pages (id, workspace_id, user_id, title, mode) VALUES
      ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'Kept page', 'Work'),
      ('00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'Odd mode', 'Other');
    INSERT INTO public.workspace_page_blocks (page_id, user_id, content, position, created_at) VALUES
      ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'first', 0, NOW() - INTERVAL '2 minutes'),
      ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'same position', 0, NOW()),
      ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'last', 5, NOW());
    INSERT INTO public.workspace_recipes (id, workspace_id, user_id, name) VALUES ('00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'r');
    INSERT INTO public.workspace_recipe_runs (recipe_id, workspace_id, user_id, status) VALUES
      ('00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'running'),
      ('00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'running');`);
}

describe('migrations', () => {
  it('builds an empty database, and does nothing the second time', async () => {
    const conn = pgliteSession(await open());
    const ran = await migrate(conn, { environment: 'test' });
    expect(ran.length).toBeGreaterThanOrEqual(2);
    expect(await migrate(conn, { environment: 'test' })).toEqual([]);
    const status = await migrationStatus(conn);
    expect(status.environment).toBe('test');
    expect(status.migrations.every((m) => m.appliedAt && !m.changedSinceApplied)).toBe(true);
  });

  it('upgrades an existing database without losing content', async () => {
    await openLegacy();
    await migrate(pgliteSession(pg), { environment: 'test' });
    const { rows } = await pg.query(`SELECT content, position FROM public.workspace_page_blocks ORDER BY position`);
    expect(rows).toEqual([{ content: 'first', position: 0 }, { content: 'same position', position: 1 }, { content: 'last', position: 2 }]);
    const pages = (await pg.query('SELECT title, mode, revision FROM public.workspace_pages ORDER BY title')).rows;
    expect(pages).toEqual([{ title: 'Kept page', mode: 'Work', revision: 0 }, { title: 'Odd mode', mode: 'Personal', revision: 0 }]);
    expect((await pg.query('SELECT name FROM public.workspace_modes ORDER BY position')).rows.map((r) => r.name)).toEqual(['Work', 'Personal', 'Study', 'Projects']);
    expect((await pg.query('SELECT name, onboarded_at IS NOT NULL AS seen FROM public.workspaces')).rows).toEqual([{ name: 'Kept', seen: true }]);
  });

  it('gives an upgraded database the same shape as a new one', async () => {
    const shape = async () => (await pg.query(
      `SELECT table_name || '.' || column_name || ' ' || data_type || ' ' || is_nullable AS c FROM information_schema.columns WHERE table_schema = 'public'
       UNION ALL SELECT indexdef FROM pg_indexes WHERE schemaname = 'public'
       UNION ALL SELECT conname || pg_get_constraintdef(oid) FROM pg_constraint WHERE connamespace = 'public'::regnamespace ORDER BY 1`
    )).rows.map((r) => r.c);
    await open();
    await migrate(pgliteSession(pg), { environment: 'test' });
    const fresh = await shape();
    await pg.close();
    await openLegacy();
    await migrate(pgliteSession(pg), { environment: 'test' });
    expect(await shape()).toEqual(fresh);
  });

  it('refuses the wrong environment', async () => {
    const conn = pgliteSession(await open());
    await migrate(conn, { environment: 'production' });
    await expect(migrate(conn, { environment: 'development' })).rejects.toThrow(/marked "production"/);
    await expect(migrate(conn, { environment: 'prod' })).rejects.toThrow(/Unknown environment/);
    await expect(assertDatabaseReady(createPgliteDb(pg), 'development')).rejects.toThrow(/Refusing to start/);
    await assertDatabaseReady(createPgliteDb(pg), 'production');
  });

  it('refuses to start on a database that has never been migrated', async () => {
    await open();
    await expect(assertDatabaseReady(createPgliteDb(pg), 'development')).rejects.toThrow(/never been migrated/);
  });

  it('rolls a failed migration back and reports edited ones', async () => {
    await open();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbyt-mig-'));
    const conn = pgliteSession(pg);
    fs.writeFileSync(path.join(dir, '0001_ok.sql'), 'CREATE TABLE public.a (id int);');
    fs.writeFileSync(path.join(dir, '0002_bad.sql'), 'CREATE TABLE public.b (id int); SELECT 1/0;');
    await expect(migrate(conn, { environment: 'test', dir })).rejects.toThrow(/0002_bad failed and was rolled back/);
    const { rows } = await pg.query(`SELECT to_regclass('public.a') IS NOT NULL AS a, to_regclass('public.b') IS NOT NULL AS b`);
    expect(rows[0]).toEqual({ a: true, b: false });
    await expect(assertDatabaseReady(createPgliteDb(pg), 'test', dir)).rejects.toThrow();
    fs.writeFileSync(path.join(dir, '0001_ok.sql'), 'CREATE TABLE public.a (id bigint);');
    await expect(migrate(conn, { environment: 'test', dir })).rejects.toThrow(/edited after it was applied/);
    fs.rmSync(dir, { recursive: true });
  });
});
