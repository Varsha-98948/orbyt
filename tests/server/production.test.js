import { spawn } from 'node:child_process';
import net from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { block, startHarness } from '../support/harness.js';
import { startNeonHttp } from '../support/neon-http.js';

// The real entry point, in its own process, with the real Neon driver. Only the far end is local.
let h, neon, user;
const running = [];

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, () => { const { port } = /** @type {any} */ (s.address()); s.close(() => resolve(port)); });
});

async function start(env = {}) {
  const port = await freePort();
  const child = spawn(process.execPath, ['--import', './tests/support/use-local-neon.mjs', 'server/index.mjs'], {
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
      NEON_TEST_ENDPOINT: neon.url, DATABASE_URL: 'postgresql://user:secret-password@example.invalid/neondb',
      NEON_AUTH_BASE_URL: h.stack.authUrl, ORBYT_ENV: 'test', PORT: String(port), ...env,
    },
  });
  const app = { child, output: '', url: `http://127.0.0.1:${port}`, code: undefined };
  child.stdout.on('data', (d) => (app.output += d));
  child.stderr.on('data', (d) => (app.output += d));
  const exited = new Promise((resolve) => child.on('exit', (code) => { app.code = code; resolve(undefined); }));
  running.push(app);
  const until = Date.now() + 15_000;
  while (Date.now() < until && app.code === undefined && !app.output.includes('listening')) await Promise.race([exited, new Promise((r) => setTimeout(r, 50))]);
  app.exited = exited;
  app.api = async (method, path, body, token = user.token) => {
    const res = await fetch(`${app.url}${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: res.status, headers: res.headers, body: await res.json() };
  };
  return app;
}

beforeAll(async () => {
  h = await startHarness();
  neon = await startNeonHttp(h.stack.pg);
  user = await h.signUp({ bootstrap: false });
});
afterAll(async () => {
  for (const app of running) app.child.kill();
  await neon.close();
  await h.close();
});

describe('the production server', () => {
  let app;
  beforeAll(async () => { app = await start({ ORBYT_SCHEDULER: 'off' }); });

  it('starts, reports that it is ready, and sends security headers', async () => {
    expect(app.output).toContain('listening');
    expect((await fetch(`${app.url}/api/health`)).status).toBe(200);
    const ready = await fetch(`${app.url}/api/ready`);
    expect(ready.status).toBe(200);
    expect(ready.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(ready.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('works end to end through the Neon driver: types, transactions, conflicts, search', async () => {
    const boot = await app.api('GET', '/api/workspace/bootstrap?tz=Asia/Kolkata');
    expect(boot.status).toBe(200);
    expect(boot.body.workspace.timezone).toBe('Asia/Kolkata');
    expect(boot.body.pages.length).toBeGreaterThan(0);
    expect(typeof boot.body.pages[0].pinned).toBe('boolean');

    const { page } = (await app.api('POST', '/api/workspace/pages', { title: 'Driver' })).body;
    const loaded = (await app.api('GET', `/api/workspace/pages/${page.id}/blocks`)).body;
    expect(typeof loaded.revision).toBe('number');
    const save = (text, base) => app.api('PUT', `/api/workspace/pages/${page.id}/blocks`, { base_revision: base, blocks: [block(text, 'checklist', { checked: true })] });
    const first = await save('kumquat’s “quoted” \\ text', loaded.revision);
    expect(first.status).toBe(200);
    const [stored] = (await app.api('GET', `/api/workspace/pages/${page.id}/blocks`)).body.blocks;
    expect(stored).toMatchObject({ content: 'kumquat’s “quoted” \\ text', properties: { checked: true } });
    expect((await save('stale', loaded.revision)).status).toBe(409);
    expect((await app.api('GET', '/api/workspace/search?q=kumquat&mode=all')).body.results.length).toBeGreaterThan(0);
    const due = (await app.api('POST', '/api/workspace/deadlines', { title: 'Due', due_date: '2030-01-02', mode: 'Personal' })).body.deadline;
    expect(due.due_date).toBe('2030-01-02');
    expect((await app.api('GET', '/api/workspace/analytics')).status).toBe(200);
  });

  it('refuses a missing, altered or foreign token', async () => {
    const [head, payload] = user.token.split('.');
    for (const token of ['', 'x', `${head}.${payload}.AAAA`, user.id]) expect((await app.api('GET', '/api/workspace/bootstrap', undefined, token)).status).toBe(401);
  });

  it('never logs credentials or tokens', () => {
    expect(app.output).not.toContain('secret-password');
    expect(app.output).not.toContain(user.token);
  });
});

it('two servers at once run a due recipe exactly once', async () => {
  const recipe = (await user.api('POST', '/recipes', {
    name: 'Due', trigger_type: 'scheduled', trigger_config: { schedule_time: '09:00', days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] },
    actions: [{ action_id: 'task:create-deadline', params: { title: 'From the schedule', due_date: 'today' } }],
  })).body.recipe;
  expect(recipe?.id).toBeTruthy();
  await h.stack.pg.query(`UPDATE public.workspace_recipes SET next_run_at = NOW() - INTERVAL '1 second' WHERE id = $1`, [recipe.id]);
  await Promise.all([start(), start()]);
  await expect.poll(async () => (await user.api('GET', '/recipe-runs')).body.runs.filter((r) => r.recipe_id === recipe.id).length, { timeout: 10_000 }).toBe(1);
  await new Promise((r) => setTimeout(r, 1500));
  const runs = (await user.api('GET', '/recipe-runs')).body.runs.filter((r) => r.recipe_id === recipe.id);
  expect(runs).toHaveLength(1);
  expect(runs[0].status).toBe('success');
});

it('refuses to start against a database marked for another environment', async () => {
  const app = await start({ ORBYT_ENV: 'production' });
  await app.exited;
  expect(app.code).toBe(1);
  expect(app.output).toContain('Refusing to start');
});

it('says which settings are missing', async () => {
  const app = await start({ DATABASE_URL: '' });
  await app.exited;
  expect(app.code).toBe(1);
  expect(app.output).toContain('DATABASE_URL');
});

// Windows has no SIGTERM to send, so this runs in CI.
it.skipIf(process.platform === 'win32')('finishes cleanly when asked to stop', async () => {
  const app = await start();
  app.child.kill('SIGTERM');
  await app.exited;
  expect(app.code).toBe(0);
});
