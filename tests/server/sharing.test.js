import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { block, startHarness } from '../support/harness.js';

let h, user, page, token;
const read = (t) => h.call(null, 'GET', `/api/shared/${t}`);
beforeAll(async () => {
  h = await startHarness();
  user = await h.signUp({ email: 'owner@example.com', name: 'Owner Name' });
  page = (await user.api('POST', '/pages', { title: 'Biology notes', icon: '📚', mode: 'Study', initialBlocks: [block('Cells', 'heading', { level: 1 }), block('see [[Private diary]]')] })).body.page;
  token = (await user.api('POST', `/pages/${page.id}/share/link`)).body.token;
});
afterAll(() => h.close());

describe('a private link', () => {
  it('opens for anyone who has the link, and shows only the page', async () => {
    const res = await read(token);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    expect(res.headers.get('cache-control')).toMatch(/no-store/);
    expect(Object.keys(res.body.page).sort()).toEqual(['blocks', 'icon', 'title', 'updated_at']);
    expect(Object.keys(res.body.page.blocks[0]).sort()).toEqual(['content', 'properties', 'type']);
    expect(res.body.page.blocks.map((b) => b.content)).toEqual(['Cells', 'see [[Private diary]]']);
    expect(JSON.stringify(res.body)).not.toMatch(new RegExp(`Owner|owner@|Study|${user.id}|${page.id}`));
  });

  it('keeps the same link until it is turned off, then makes a new one', async () => {
    expect((await user.api('POST', `/pages/${page.id}/share/link`)).body.token).toBe(token);
    expect((await user.api('GET', `/pages/${page.id}/share`)).body.token).toBe(token);
    await user.api('DELETE', `/pages/${page.id}/share/link`);
    expect((await read(token)).status).toBe(404);
    expect((await user.api('GET', `/pages/${page.id}/share`)).body.token).toBeNull();
    const next = (await user.api('POST', `/pages/${page.id}/share/link`)).body.token;
    expect(next).not.toBe(token);
    token = next;
  });

  it('is closed while the page is in the trash', async () => {
    await user.api('DELETE', `/pages/${page.id}`);
    expect((await read(token)).status).toBe(404);
    expect((await user.api('POST', `/pages/${page.id}/share/link`)).status).toBe(404);
    await user.api('POST', `/trash/${page.id}/restore`);
    expect((await read(token)).status).toBe(200);
  });

  it('belongs to the page’s owner', async () => {
    const other = await h.signUp();
    expect((await other.api('GET', `/pages/${page.id}/share`)).status).toBe(404);
    expect((await other.api('POST', `/pages/${page.id}/share/link`)).status).toBe(404);
    await other.api('DELETE', `/pages/${page.id}/share/link`);
    expect((await read(token)).status).toBe(200);
  });

  it('refuses guesses, and is read-only', async () => {
    for (const guess of ['x', 'A'.repeat(32), `${token}x`, '%27%20OR%201=1', page.id]) expect((await read(guess)).status).toBe(404);
    expect((await h.call(null, 'DELETE', `/api/shared/${token}`)).status).toBe(401);
  });

  it('never writes the link to the logs', () => {
    expect(JSON.stringify(h.logs)).not.toContain(token);
  });
});

describe('sharing with people', () => {
  const invite = (email, role) => user.api('POST', `/pages/${page.id}/share/people`, { email, role });
  const save = async (who, content) => {
    const now = (await who.api('GET', `/pages/${page.id}/blocks`)).body;
    return who.api('PUT', `/pages/${page.id}/blocks`, { base_revision: now.revision, blocks: [block(content)] });
  };

  it('lets an invited reader read, and nothing else', async () => {
    const reader = await h.signUp({ email: 'reader@example.com', verified: true });
    expect((await invite('Reader@Example.com', 'view')).body.people).toMatchObject([{ email: 'reader@example.com', role: 'view' }]);
    const { shared, pages } = (await reader.api('GET', '/bootstrap')).body;
    expect(shared).toMatchObject([{ id: page.id, title: 'Biology notes', role: 'view', owner_name: 'Owner Name' }]);
    expect(Object.keys(shared[0]).sort()).toEqual(['content', 'created_at', 'icon', 'id', 'mode_share_id', 'owner_name', 'parent_page_id', 'role', 'shared_at', 'title', 'unopened', 'updated_at']);
    // How the owner files a single page is not shown.
    expect(shared[0]).toMatchObject({ mode_share_id: null, parent_page_id: null });
    expect(pages.some((p) => p.id === page.id)).toBe(false);
    expect((await reader.api('GET', `/pages/${page.id}/blocks`)).body.blocks[0].content).toBe('Cells');
    expect((await save(reader, 'x')).status).toBe(403);
    expect((await reader.api('PATCH', `/pages/${page.id}`, { title: 'x' })).status).toBe(403);
    expect((await reader.api('POST', `/pages/${page.id}/revisions`, { blocks: [] })).status).toBe(403);
  });

  it('lets an editor write and rename, but not file, delete or share the page', async () => {
    const editor = await h.signUp({ email: 'editor@example.com', verified: true });
    await invite('editor@example.com', 'edit');
    expect((await save(editor, 'from a friend')).status).toBe(200);
    expect((await user.api('GET', `/pages/${page.id}/blocks`)).body.blocks[0].content).toBe('from a friend');
    const renamed = await editor.api('PATCH', `/pages/${page.id}`, { title: 'Biology, shared' });
    expect(renamed.body.page.title).toBe('Biology, shared');
    expect(renamed.body.page).not.toHaveProperty('mode');
    expect((await user.api('GET', '/bootstrap')).body.pages.find((p) => p.id === page.id)).toMatchObject({ title: 'Biology, shared', mode: 'Study' });
    for (const change of [{ mode: 'Personal' }, { pinned: true }, { parent_page_id: null }, { title: 'x', mode: 'Personal' }]) {
      expect((await editor.api('PATCH', `/pages/${page.id}`, change)).status, JSON.stringify(change)).toBe(403);
    }
    for (const [method, path] of [['GET', '/share'], ['POST', '/share/link'], ['POST', '/share/people'], ['DELETE', '/share/link']]) {
      expect((await editor.api(method, `/pages/${page.id}${path}`, method === 'POST' ? { email: 'x@example.com' } : undefined)).status, path).toBe(403);
    }
    for (const [method, path] of [['DELETE', ''], ['PATCH', '/pin'], ['GET', '/revisions'], ['GET', '/backlinks'], ['GET', '/links'], ['POST', '/tasks']]) {
      expect((await editor.api(method, `/pages/${page.id}${path}`, method === 'GET' ? undefined : { content: 'x' })).status, path).toBe(404);
    }
    // Two people writing at once: the second is told, and nothing is lost.
    const { revision } = (await user.api('GET', `/pages/${page.id}/blocks`)).body;
    await save(user, 'the owner was faster');
    const late = await editor.api('PUT', `/pages/${page.id}/blocks`, { base_revision: revision, blocks: [block('late')] });
    expect(late).toMatchObject({ status: 409, body: { code: 'page_conflict' } });
  });

  it('answers briefly when nothing has changed', async () => {
    const { revision } = (await user.api('GET', `/pages/${page.id}/blocks`)).body;
    const same = (await user.api('GET', `/pages/${page.id}/blocks?since=${revision}`)).body;
    expect(same).toEqual({ ok: true, revision, title: 'Biology, shared' });
    expect((await user.api('GET', `/pages/${page.id}/blocks?since=${revision - 1}`)).body.blocks).toBeTruthy();
  });

  it('needs a confirmed address, so nobody can sign up as someone else to read a page', async () => {
    const imposter = await h.signUp({ email: 'famous@example.com' });
    await invite('famous@example.com', 'edit');
    expect((await imposter.api('GET', '/shared')).body.shared).toEqual([]);
    expect((await imposter.api('GET', `/pages/${page.id}/blocks`)).status).toBe(404);
    expect((await save(imposter, 'x')).status).not.toBe(200);
    await h.pg.query('UPDATE neon_auth."user" SET "emailVerified" = TRUE WHERE id = $1', [imposter.id]);
    expect((await imposter.api('GET', '/shared')).body.shared).toHaveLength(1);
  });

  it('gives the same answer for an address with and without an account', async () => {
    const known = (await invite('reader@example.com', 'view'));
    const unknown = (await invite('nobody@example.com', 'view'));
    expect(unknown.status).toBe(known.status);
    expect(Object.keys(unknown.body.people.at(-1))).toEqual(Object.keys(known.body.people[0]));
    expect((await invite('not an address')).status).toBe(400);
    expect((await invite('OWNER@example.com')).status).toBe(400);
  });

  it('ends at once when someone is removed, leaves, or the page is in the trash', async () => {
    const guest = await h.signUp({ email: 'guest@example.com', verified: true });
    const open = async () => (await guest.api('GET', `/pages/${page.id}/blocks`)).status;
    const { people } = (await invite('guest@example.com', 'edit')).body;
    expect(await open()).toBe(200);
    await user.api('DELETE', `/pages/${page.id}/share/people/${people.find((p) => p.email === 'guest@example.com').id}`);
    expect(await open()).toBe(404);
    await invite('guest@example.com', 'view');
    await user.api('DELETE', `/pages/${page.id}`);
    expect(await open()).toBe(404);
    expect((await guest.api('GET', '/shared')).body.shared).toEqual([]);
    await user.api('POST', `/trash/${page.id}/restore`);
    expect(await open()).toBe(200);
    expect((await guest.api('DELETE', `/shared/${page.id}`)).status).toBe(200);
    expect(await open()).toBe(404);
  });
});
