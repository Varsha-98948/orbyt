import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { securityHeaders } from '../../server/static.js';
import { startHarness } from '../support/harness.js';
import { startNeonHttp } from '../support/neon-http.js';

// The Vercel entry itself, with the real Neon driver. Only the far end is local.
const SECRET = 'a-secret-that-only-the-timer-knows';
let h, neon, user, server, base;

beforeAll(async () => {
  h = await startHarness();
  neon = await startNeonHttp(h.pg);
  user = await h.signUp();
  const { neonConfig } = await import('@neondatabase/serverless');
  neonConfig.fetchEndpoint = () => neon.url;
  for (const [k, v] of Object.entries({ DATABASE_URL: 'postgresql://user:secret-password@example.invalid/neondb', NEON_AUTH_BASE_URL: h.stack.authUrl, ORBYT_ENV: 'test', CRON_SECRET: SECRET })) vi.stubEnv(k, v);
  const { default: handler } = await import('../../api/index.js');
  server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(async () => {
  vi.unstubAllEnvs();
  server?.close();
  await neon?.close?.();
  await h.close();
});
const get = (path, token) => fetch(base + path, { headers: token ? { authorization: `Bearer ${token}` } : {} });

describe('on Vercel', () => {
  it('serves the same API, for signed-in people only', async () => {
    expect((await get('/api/workspace/bootstrap')).status).toBe(401);
    const boot = await (await get('/api/workspace/bootstrap?tz=UTC', user.token)).json();
    expect(boot.user.id).toBe(user.id);
    expect((await get('/api/nothing', user.token)).status).toBe(404);
  });

  it('runs due recipes when the timer calls, and for nobody else', async () => {
    const { recipe } = (await user.api('POST', '/recipes', {
      name: 'Every day', mode: 'Personal', trigger_type: 'scheduled', trigger_config: { schedule_time: '09:00', days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] },
      actions: [{ action_id: 'page:create', params: { title: 'From the timer', mode: 'Personal' } }], enabled: true,
    })).body;
    expect(recipe).toBeTruthy();
    await h.pg.query(`UPDATE public.workspace_recipes SET next_run_at = NOW() - INTERVAL '1 minute' WHERE id = $1`, [recipe.id]);
    for (const token of [undefined, 'wrong', user.token, `${SECRET}x`]) expect((await get('/api/cron', token)).status).toBe(401);
    const both = await Promise.all([get('/api/cron', SECRET), get('/api/cron', SECRET)]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    const pages = (await user.api('GET', '/pages')).body.pages.filter((p) => p.title === 'From the timer');
    expect(pages).toHaveLength(1);
  });

  it('refuses the timer when no secret is set', async () => {
    vi.stubEnv('CRON_SECRET', '');
    expect((await get('/api/cron', '')).status).toBe(401);
    vi.stubEnv('CRON_SECRET', SECRET);
  });
});

describe('the Vercel settings', () => {
  const config = JSON.parse(readFileSync('vercel.json', 'utf8'));
  const all = Object.fromEntries(config.headers[0].headers.map((x) => [x.key, x.value]));
  const authOrigin = /connect-src 'self' (https:\/\/\S+);/.exec(all['Content-Security-Policy'])[1];

  it('send the same security headers as the Node server', () => {
    expect(all).toEqual(securityHeaders({ authOrigin, https: true }));
  });

  it('stop the build when the sign-in address is missing or another one', () => {
    const check = (env) => spawnSync(process.execPath, ['scripts/check-vercel.mjs'], { env: { ...process.env, VITE_NEON_AUTH_URL: '', ...env } }).status;
    expect(check({ VITE_NEON_AUTH_URL: `${authOrigin}/neondb/auth` })).toBe(0);
    expect(check({})).toBe(1);
    expect(check({ VITE_NEON_AUTH_URL: 'https://auth.example.com/neondb/auth' })).toBe(1);
  });

  it('send every address without a file ending to the interface', () => {
    const spa = new RegExp(`^${config.rewrites[1].source}$`);
    for (const path of ['/', '/pages', '/pages/0b1c', '/s/abc_-1', '/download']) expect(spa.test(path)).toBe(true);
    for (const path of ['/api/health', '/assets/x.js', '/favicon.svg']) expect(spa.test(path)).toBe(false);
  });
});
