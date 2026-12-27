import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { block, startHarness } from '../support/harness.js';

let h, asApp;
beforeAll(async () => {
  let pg;
  asApp = (work) => pg.transaction(async (tx) => {
    await tx.exec('SET LOCAL ROLE orbyt_app');
    return work(tx);
  });
  h = await startHarness({
    // Everything the API does runs as the restricted role.
    wrapDb: () => ({
      query: (text, params = []) => asApp(async (tx) => (await tx.query(text, params)).rows),
      transaction: (statements) => asApp(async (tx) => {
        const out = [];
        for (const s of statements) out.push((await tx.query(s.text, s.params ?? [])).rows);
        return out;
      }),
    }),
  });
  pg = h.stack.pg;
  await pg.exec(readFileSync('scripts/app-role.sql', 'utf8'));
  await pg.exec(readFileSync('scripts/app-role.sql', 'utf8')); // can be repeated
});
afterAll(() => h.close());

it('the restricted role is enough for everything the server does', async () => {
  const user = await h.signUp();
  const ok = async (...args) => {
    const res = await user.api(...args);
    expect(res.status, `${args[0]} ${args[1]} ${JSON.stringify(res.body)}`).toBeLessThan(300);
    return res.body;
  };
  const { page } = await ok('POST', '/pages', { title: 'Page' });
  const { revision } = await ok('GET', `/pages/${page.id}/blocks`);
  await ok('PUT', `/pages/${page.id}/blocks`, { base_revision: revision, blocks: [block('hello [[Page]]')] });
  await ok('PATCH', `/pages/${page.id}`, { title: 'Renamed' });
  await ok('POST', `/pages/${page.id}/revisions`, { summary: 'Mine' });
  await ok('GET', `/pages/${page.id}/backlinks`);
  await ok('GET', '/graph');
  await ok('POST', '/modes', { name: 'College', tone: 'teal', symbol: 'star' });
  await ok('PATCH', '/modes/College', { name: 'Campus' });
  await ok('PUT', '/modes', { order: ['Campus', 'Personal'] });
  const mode = await ok('POST', '/modes/Campus/share/people', { email: 'friend@example.com', role: 'edit' });
  await ok('DELETE', `/modes/Campus/share/people/${mode.people[0].id}`);
  await ok('POST', '/modes/Campus/share/people', { email: 'friend@example.com' });
  await ok('GET', '/notifications');
  await ok('GET', '/holidays?year=2030');
  await ok('DELETE', '/modes/Campus');
  const { token } = await ok('POST', `/pages/${page.id}/share/link`);
  expect((await h.call(null, 'GET', `/api/shared/${token}`)).status).toBe(200);
  await ok('DELETE', `/pages/${page.id}/share/link`);
  const { people } = await ok('POST', `/pages/${page.id}/share/people`, { email: 'friend@example.com', role: 'edit' });
  await ok('GET', '/shared');
  await ok('DELETE', `/pages/${page.id}/share/people/${people[0].id}`);
  await ok('GET', '/search?q=hello&mode=all');
  await ok('GET', '/analytics');
  await ok('POST', '/deadlines', { title: 'x', due_date: '2030-01-01', mode: 'Work' });
  const { recipe } = await ok('POST', '/recipes', { name: 'r', trigger_type: 'manual', actions: [{ action_id: 'task:create-deadline', params: { title: 'x', due_date: 'today' } }] });
  await ok('POST', `/recipes/${recipe.id}/run`);
  await ok('POST', '/interface/reset', { target: 'sidebar' });
  await ok('POST', '/interface/undo');
  await ok('DELETE', `/pages/${page.id}`);
  await ok('DELETE', `/trash/${page.id}`);
  await ok('GET', '/export');
  const { workspace } = await ok('GET', '/bootstrap');
  await ok('DELETE', '', { confirm: workspace.name });
});

it('the restricted role cannot change tables, accounts, sessions or migrations', async () => {
  for (const sql of [
    'DROP TABLE public.workspace_pages', 'ALTER TABLE public.workspaces ADD COLUMN x int', 'CREATE TABLE public.x (id int)',
    'UPDATE neon_auth."user" SET email = $$a$$', 'DELETE FROM neon_auth.session', 'SELECT * FROM neon_auth.account', 'SELECT * FROM neon_auth.jwks',
    'DELETE FROM public.orbyt_migrations', 'UPDATE public.orbyt_meta SET value = $$x$$',
  ]) await expect(asApp((tx) => tx.query(sql)), sql).rejects.toThrow(/permission denied|must be owner/);
});

it('the restricted role reaches every table in use, and of a session only what a check needs', async () => {
  const { rows } = await h.stack.pg.query(`SELECT relname FROM pg_class WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace
    AND NOT has_table_privilege('orbyt_app', oid, 'SELECT')`);
  expect(rows).toEqual([]);
  await asApp((tx) => tx.query('SELECT "userId", token, "expiresAt" FROM neon_auth.session'));
  for (const sql of [
    'SELECT * FROM neon_auth.session', 'SELECT "ipAddress" FROM neon_auth.session',
    'UPDATE public.workspace_blueprints SET name = $$x$$', 'UPDATE public.workspace_page_revisions SET title = $$x$$', 'TRUNCATE public.workspace_pages',
  ]) await expect(asApp((tx) => tx.query(sql)), sql).rejects.toThrow(/permission denied/);
});
