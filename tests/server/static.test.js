import { afterAll, beforeAll, expect, it } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createStaticHandler, securityHeaders } from '../../server/static.js';

let dir, server, base;
beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbyt-static-'));
  fs.mkdirSync(path.join(dir, 'dist', 'assets'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'secret');
  fs.writeFileSync(path.join(dir, 'dist', 'index.html'), '<!doctype html><title>app</title>');
  fs.writeFileSync(path.join(dir, 'dist', 'assets', 'app-1234.js'), 'console.log(1);'.repeat(500));
  const serve = createStaticHandler(path.join(dir, 'dist'));
  server = http.createServer((req, res) => void serve(req, res));
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => {
  server.close();
  fs.rmSync(dir, { recursive: true });
});

const raw = (rawPath, headers = {}) => new Promise((resolve, reject) => {
  const { port } = server.address();
  http.get({ port, host: '127.0.0.1', path: rawPath, headers }, (res) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c)).on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
  }).on('error', reject);
});

it('serves the app for screen addresses but not for missing files', async () => {
  expect(await (await fetch(`${base}/pages/abc`)).text()).toContain('<title>app');
  expect((await fetch(`${base}/assets/old-9999.js`)).status).toBe(404);
  expect((await fetch(`${base}/robots.txt`)).status).toBe(404);
});

it('compresses, and caches only hashed files for good', async () => {
  const js = await raw('/assets/app-1234.js', { 'accept-encoding': 'gzip, br' });
  expect(js.headers['content-encoding']).toBe('br');
  expect(js.body.length).toBeLessThan(500);
  expect(js.headers['cache-control']).toContain('immutable');
  const html = await raw('/');
  expect(html.headers['cache-control']).toBe('no-cache');
  expect((await raw('/', { 'if-none-match': html.headers.etag })).status).toBe(304);
});

it.each(['/../secret.txt', '/..%2fsecret.txt', '/%2e%2e/secret.txt', '/..%5csecret.txt', '/assets/../../secret.txt'])('does not reach outside the folder: %s', async (p) => {
  const res = await raw(p);
  expect(res.body.toString()).not.toContain('secret');
});

it('copes with malformed addresses and other methods', async () => {
  expect((await raw('/%zz')).status).toBe(400);
  expect((await fetch(base, { method: 'POST' })).status).toBe(405);
});

it('builds a strict content policy', () => {
  const h = securityHeaders({ authOrigin: 'https://auth.example', https: true });
  expect(h['Content-Security-Policy']).toContain("script-src 'self'; ");
  expect(h['Content-Security-Policy']).toContain("connect-src 'self' https://auth.example");
  expect(h['Strict-Transport-Security']).toBeTruthy();
});
