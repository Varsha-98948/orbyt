import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SignJWT, UnsecuredJWT, exportJWK, generateKeyPair } from 'jose';
import { startHarness } from '../support/harness.js';
import { createAuthenticator } from '../../server/lib/auth.js';

let h, alice, bob;
beforeAll(async () => {
  h = await startHarness();
  alice = await h.signUp();
  bob = await h.signUp();
});
afterAll(() => h.close());

const me = (token) => h.call(token, 'GET', '/api/workspace');

describe('signing in', () => {
  it('accepts the token the auth server issues', async () => {
    expect(alice.token.split('.')).toHaveLength(3);
    const res = await me(alice.token);
    expect(res.status).toBe(200);
    expect(res.body.user.id).toBe(alice.id);
  });

  it('accepts a refreshed token for the same session', async () => {
    const again = await alice.freshToken();
    expect((await me(again)).body.user.id).toBe(alice.id);
  });

  it('accepts a live opaque session token', async () => {
    const { rows } = await h.pg.query('SELECT token FROM neon_auth.session WHERE "userId" = $1', [alice.id]);
    expect((await me(rows[0].token)).body.user.id).toBe(alice.id);
  });

  it('signs in an existing user with a password', async () => {
    const res = await h.authRequest('/sign-in/email', { body: { email: alice.email, password: 'correct horse battery' } });
    const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const jwt = (await h.authRequest('/get-session', { cookie })).headers.get('set-auth-jwt');
    expect((await me(jwt)).body.user.id).toBe(alice.id);
  });
});

describe('rejected credentials', () => {
  const claims = () => ({ sub: alice.id, id: alice.id, email: alice.email });
  const sign = async (key, change = (jwt) => jwt, header = { alg: 'EdDSA', kid: 'x' }) =>
    change(new SignJWT(claims()).setProtectedHeader(header).setIssuedAt().setExpirationTime('5m').setIssuer(h.authOrigin).setAudience(h.authOrigin)).sign(key);

  it.each([
    ['nothing', undefined],
    ['random text', 'not-a-real-session'],
    ['a malformed token', 'aaa.bbb.ccc'],
  ])('rejects %s', async (_, token) => {
    const res = await me(token);
    expect(res.status).toBe(401);
    expect(res.body.ok).toBe(false);
  });

  it('rejects a bare user id', async () => expect((await me(alice.id)).status).toBe(401));

  it('rejects an unsigned token naming a real user', async () => {
    const token = new UnsecuredJWT(claims()).setIssuer(h.authOrigin).setAudience(h.authOrigin).setExpirationTime('5m').encode();
    expect((await me(token)).status).toBe(401);
    expect((await me(`${token}x`)).status).toBe(401);
  });

  it('rejects a token signed with another key, even when it names the real key id', async () => {
    const { privateKey } = await generateKeyPair('EdDSA');
    const kid = JSON.parse(Buffer.from(alice.token.split('.')[0], 'base64url').toString()).kid;
    expect((await me(await sign(privateKey, undefined, { alg: 'EdDSA', kid }))).status).toBe(401);
  });

  it('rejects a real token whose user id was changed', async () => {
    const [head, body, sig] = alice.token.split('.');
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    const forged = Buffer.from(JSON.stringify({ ...payload, sub: bob.id, id: bob.id })).toString('base64url');
    expect((await me([head, forged, sig].join('.'))).status).toBe(401);
  });

  it('checks issuer, audience, expiry, subject and algorithm on correctly signed tokens', async () => {
    const { privateKey, publicKey } = await generateKeyPair('EdDSA', { extractable: true });
    const jwk = { ...(await exportJWK(publicKey)), alg: 'EdDSA' };
    const authenticate = createAuthenticator({ db: h.db, jwksUrl: h.jwksUrl, issuer: h.authOrigin, keySet: async () => jwk });
    const attempt = async (token) => authenticate({ headers: { authorization: `Bearer ${token}` } });

    expect((await attempt(await sign(privateKey))).id).toBe(alice.id);
    await expect(attempt(await sign(privateKey, (j) => j.setIssuer('https://elsewhere.example')))).rejects.toMatchObject({ status: 401 });
    await expect(attempt(await sign(privateKey, (j) => j.setAudience('https://elsewhere.example')))).rejects.toMatchObject({ status: 401 });
    await expect(attempt(await sign(privateKey, (j) => j.setExpirationTime(Math.floor(Date.now() / 1000) - 60)))).rejects.toMatchObject({ code: 'session_expired' });
    await expect(attempt(await sign(privateKey, (j) => j.setSubject('00000000-0000-4000-8000-000000000000')))).rejects.toMatchObject({ status: 401 });

    const secret = new TextEncoder().encode(jwk.x);
    await expect(attempt(await sign(secret, undefined, { alg: 'HS256' }))).rejects.toMatchObject({ status: 401 });
  });

  it('stops accepting a token as soon as its user signs out', async () => {
    const carol = await h.signUp();
    expect((await me(carol.token)).status).toBe(200);
    expect((await carol.signOut()).status).toBe(200);
    expect(await me(carol.token)).toMatchObject({ status: 401, body: { code: 'session_expired' } });
  });

  it('rejects expired sessions and banned users', async () => {
    const dan = await h.signUp();
    await h.pg.query(`UPDATE neon_auth.session SET "expiresAt" = NOW() - INTERVAL '1 minute' WHERE "userId" = $1`, [dan.id]);
    expect((await me(dan.token)).status).toBe(401);
    const eve = await h.signUp();
    await h.pg.query('UPDATE neon_auth."user" SET banned = TRUE WHERE id = $1', [eve.id]);
    expect((await me(eve.token)).status).toBe(401);
  });

  it('requires a session on every API route', async () => {
    const id = crypto.randomUUID();
    for (const [method, path] of [
      ['GET', '/bootstrap'], ['GET', '/export'], ['DELETE', ''], ['GET', '/pages'], ['PUT', `/pages/${id}/blocks`], ['GET', '/search?q=a'], ['GET', '/recipes'],
      ['POST', `/recipes/${id}/run`], ['GET', '/modes'], ['GET', '/shared'], ['POST', `/pages/${id}/share/link`], ['GET', '/does-not-exist'],
    ]) {
      expect((await h.call(undefined, method, `/api/workspace${path}`, method === 'GET' ? undefined : {})).status, `${method} ${path}`).toBe(401);
    }
  });

  it('reports an outage as an outage, not as being signed out', async () => {
    const authenticate = createAuthenticator({ db: h.db, jwksUrl: 'http://127.0.0.1:9/jwks.json', issuer: h.authOrigin });
    await expect(authenticate({ headers: { authorization: `Bearer ${alice.token}` } })).rejects.toMatchObject({ status: 503, code: 'auth_unavailable' });
  });
});

describe('separation between users', () => {
  it("never lets one user read or change another user's data", async () => {
    const page = (await alice.api('POST', '/pages', { title: 'Private plans', mode: 'Work', initialBlocks: [{ type: 'checklist', content: 'secret-task' }] })).body.page;
    const { blocks } = (await alice.api('GET', `/pages/${page.id}/blocks`)).body;
    const link = (await alice.api('POST', `/pages/${page.id}/links`, { title: 'secret-link', url: 'https://example.com' })).body.link;
    const revision = (await alice.api('POST', `/pages/${page.id}/revisions`, {})).body.revision;
    const deadline = (await alice.api('POST', '/deadlines', { title: 'secret-deadline', due_date: '2030-01-01' })).body.deadline;
    const recipe = (await alice.api('POST', '/recipes', { name: 'secret-recipe', actions: [{ action_id: 'page:create', params: { title: 'x' } }] })).body.recipe;
    await alice.api('POST', `/pages/${page.id}/share/link`);
    const [person] = (await alice.api('POST', `/pages/${page.id}/share/people`, { email: 'someone@example.com' })).body.people;
    for (const x of [page, link, revision, deadline, recipe, person]) expect(x?.id).toBeTruthy();

    const attempts = [
      ['GET', `/pages/${page.id}/blocks`], ['PUT', `/pages/${page.id}/blocks`, { base_revision: 0, blocks: [] }], ['PATCH', `/pages/${page.id}`, { title: 'x' }],
      ['PATCH', `/pages/${page.id}/pin`, {}], ['DELETE', `/pages/${page.id}`], ['GET', `/pages/${page.id}/revisions`], ['POST', `/pages/${page.id}/revisions`, {}],
      ['GET', `/pages/${page.id}/revisions/${revision.id}`], ['POST', `/pages/${page.id}/revisions/${revision.id}/restore`], ['GET', `/pages/${page.id}/backlinks`],
      ['GET', `/pages/${page.id}/links`], ['POST', `/pages/${page.id}/links`, { title: 'x', url: 'https://x.example' }], ['PATCH', `/links/${link.id}`, { title: 'x' }],
      ['DELETE', `/links/${link.id}`], ['POST', `/pages/${page.id}/tasks`, { content: 'x' }], ['PATCH', `/tasks/${blocks[0].id}`, { checked: true }],
      ['PATCH', `/deadlines/${deadline.id}`, { title: 'x' }], ['DELETE', `/deadlines/${deadline.id}`], ['PATCH', `/recipes/${recipe.id}`, { name: 'x' }],
      ['DELETE', `/recipes/${recipe.id}`], ['POST', `/recipes/${recipe.id}/run`, {}], ['POST', `/recipes/${recipe.id}/duplicate`, {}], ['GET', `/recipes/${recipe.id}/runs`],
      ['GET', `/pages/${page.id}/share`], ['POST', `/pages/${page.id}/share/link`, {}], ['DELETE', `/pages/${page.id}/share/link`], ['DELETE', `/shared/${page.id}`],
      ['POST', `/pages/${page.id}/share/people`, { email: 'z@example.com' }], ['DELETE', `/pages/${page.id}/share/people/${person.id}`],
      ['POST', `/trash/${page.id}/restore`], ['DELETE', `/trash/${page.id}`],
    ];
    for (const [method, path, body] of attempts) {
      const res = await bob.api(method, path, body);
      expect(res.status, `${method} ${path} → ${JSON.stringify(res.body)}`).toBe(404);
    }
    // Nesting under, or moving into, someone else's page is refused too.
    expect((await bob.api('POST', '/pages', { title: 'x', parent_page_id: page.id })).status).toBe(400);
    expect((await bob.api('PATCH', `/pages/${bob.boot.pages[0].id}`, { parent_page_id: page.id })).status).toBe(400);

    for (const path of ['/search?q=secret', '/bootstrap', '/tasks', '/graph', '/export', '/recipe-runs', '/trash', '/deadlines', '/shared']) {
      expect(JSON.stringify((await bob.api('GET', path)).body.results ?? (await bob.api('GET', path)).body), path).not.toContain('secret');
    }
    const after = (await alice.api('GET', `/pages/${page.id}/blocks`)).body;
    expect(after.blocks[0]).toMatchObject({ content: 'secret-task', properties: { checked: false } });
  });

  it("cannot take over another user's blocks by reusing their ids", async () => {
    const page = (await alice.api('POST', '/pages', { title: 'Mine', initialBlocks: [{ type: 'paragraph', content: 'keep me' }] })).body.page;
    const [mine] = (await alice.api('GET', `/pages/${page.id}/blocks`)).body.blocks;
    const target = bob.boot.pages[0];
    const saved = await bob.api('PUT', `/pages/${target.id}/blocks`, { base_revision: target.revision, blocks: [{ id: mine.id, type: 'paragraph', content: 'stolen' }] });
    expect(saved.status).toBe(200);
    expect(saved.body.blocks[0].id).not.toBe(mine.id);
    expect((await alice.api('GET', `/pages/${page.id}/blocks`)).body.blocks[0].content).toBe('keep me');
  });
});
