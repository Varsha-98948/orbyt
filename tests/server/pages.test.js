import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { block, startHarness } from '../support/harness.js';

let h, user, fail, slow;
const distance = () => slow && new Promise((done) => setTimeout(done, slow));
beforeAll(async () => {
  h = await startHarness({
    wrapDb: (db) => ({
      query: async (text, params) => {
        await distance();
        if (fail?.(text)) throw fail(text);
        return db.query(text, params);
      },
      // Fails part-way through, inside the transaction, the way a real constraint error would.
      transaction: async (statements) => (await distance(), db.transaction(fail ? [...statements, { text: 'SELECT 1/0' }] : statements)),
    }),
  });
  user = await h.signUp();
});
afterAll(() => h.close());
beforeEach(() => { fail = slow = undefined; });

const newPage = async (blocks = [block('one'), block('two'), block('three')], title = 'Page') =>
  (await user.api('POST', '/pages', { title, initialBlocks: blocks })).body.page;
const read = async (page) => (await user.api('GET', `/pages/${page.id}/blocks`)).body;
const contents = async (page) => (await read(page)).blocks.map((b) => b.content);
const save = (page, base_revision, blocks, extra = {}) => user.api('PUT', `/pages/${page.id}/blocks`, { base_revision, blocks, ...extra });

describe('saving a page', () => {
  it('stores the new version, keeps ids and moves the revision on', async () => {
    const page = await newPage();
    const { blocks, revision } = await read(page);
    const next = [blocks[2], { ...blocks[0], content: 'ONE' }, block('new', 'checklist', { checked: true })];
    const res = await save(page, revision, next);
    expect(res.status).toBe(200);
    expect(res.body.revision).toBe(revision + 1);
    expect(res.body.blocks.map((b) => b.id)).toEqual(next.map((b) => b.id));
    expect(await contents(page)).toEqual(['three', 'ONE', 'new']);
    expect((await read(page)).blocks[2].properties.checked).toBe(true);
  });

  it('changes nothing when a save fails part-way', async () => {
    const page = await newPage();
    const { revision } = await read(page);
    fail = () => null;
    const res = await save(page, revision, [block('replacement')]);
    expect(res.status).toBe(500);
    expect(res.body.error).not.toMatch(/division|SELECT/i);
    fail = undefined;
    expect(await contents(page)).toEqual(['one', 'two', 'three']);
    expect((await read(page)).revision).toBe(revision);
  });

  it('refuses a save based on an old version and returns the current one', async () => {
    const page = await newPage();
    const { revision } = await read(page);
    await save(page, revision, [block('first writer')]);
    const res = await save(page, revision, [block('second writer')]);
    expect(res).toMatchObject({ status: 409, body: { code: 'page_conflict', current: { revision: revision + 1 } } });
    expect(res.body.current.blocks[0].content).toBe('first writer');
    expect(await contents(page)).toEqual(['first writer']);
  });

  it('never mixes simultaneous saves', async () => {
    const page = await newPage();
    const { revision } = await read(page);
    const versions = Array.from({ length: 12 }, (_, v) => Array.from({ length: 8 }, (_, i) => block(`v${v}-${i}`)));
    const results = await Promise.all(versions.map((blocks) => save(page, revision, blocks)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(11);
    const stored = await contents(page);
    const winner = results.findIndex((r) => r.status === 200);
    expect(stored).toEqual(versions[winner].map((b) => b.content));
  });

  it('keeps the replaced version in history when resolving a conflict', async () => {
    const page = await newPage([block('theirs')]);
    const { revision } = await read(page);
    expect((await save(page, revision, [block('mine')], { replace_conflict: true })).status).toBe(200);
    const { revisions } = (await user.api('GET', `/pages/${page.id}/revisions`)).body;
    const backup = revisions.find((r) => r.kind === 'backup');
    const full = (await user.api('GET', `/pages/${page.id}/revisions/${backup.id}`)).body.revision;
    expect(full.blocks[0].content).toBe('theirs');
  });

  it.each([
    ['no version', { blocks: [] }],
    ['blocks that are not a list', { base_revision: 0, blocks: 'x' }],
    ['no blocks field', { base_revision: 0 }],
    ['an unknown block type', { base_revision: 0, blocks: [{ type: 'script', content: '' }] }],
    ['non-text content', { base_revision: 0, blocks: [{ type: 'paragraph', content: {} }] }],
  ])('rejects %s without touching the page', async (_, body) => {
    const page = await newPage();
    expect((await user.api('PUT', `/pages/${page.id}/blocks`, body)).status).toBe(400);
    expect(await contents(page)).toEqual(['one', 'two', 'three']);
  });

  it('keeps emoji and non-Latin text intact, even when bytes arrive one at a time', async () => {
    const page = await newPage();
    const text = 'नमस्ते 👩‍💻 日本語 — “quotes”';
    const payload = Buffer.from(JSON.stringify({ base_revision: 0, blocks: [{ type: 'paragraph', content: text }] }));
    const body = new ReadableStream({
      async start(c) {
        for (const byte of payload) { c.enqueue(new Uint8Array([byte])); if (byte > 127) await new Promise((r) => setTimeout(r, 1)); }
        c.close();
      },
    });
    const res = await fetch(`${h.base}/api/workspace/pages/${page.id}/blocks`, {
      method: 'PUT', body, duplex: 'half', headers: { authorization: `Bearer ${user.token}` },
    });
    expect(res.status).toBe(200);
    expect(await contents(page)).toEqual([text]);
  });

  it('can be emptied and still opens', async () => {
    const page = await newPage();
    expect((await save(page, 0, [])).status).toBe(200);
    expect((await read(page)).blocks).toEqual([]);
  });

  it('keeps automatic history to a useful size', async () => {
    const page = await newPage();
    await save(page, 0, [block('a')]);
    await h.pg.query(
      `INSERT INTO public.workspace_page_revisions (page_id, user_id, title, blocks, summary, kind, created_at)
       SELECT $1::uuid, $2::uuid, 't', '[]'::jsonb, 's', k, NOW() - age FROM
       (VALUES ('auto', INTERVAL '40 days'), ('manual', INTERVAL '40 days')) v(k, age)
       UNION ALL SELECT $1::uuid, $2::uuid, 't', '[]'::jsonb, 's', 'auto', date_trunc('day', NOW() - INTERVAL '5 days') + i * INTERVAL '1 hour' FROM generate_series(1, 10) i`,
      [page.id, user.id]
    );
    await save(page, 1, [block('b')]);
    const { rows } = await h.pg.query(
      `SELECT kind, COUNT(*)::int AS n FROM public.workspace_page_revisions WHERE page_id = $1 AND created_at < NOW() - INTERVAL '2 days' GROUP BY kind ORDER BY kind`,
      [page.id]
    );
    expect(rows).toEqual([{ kind: 'auto', n: 1 }, { kind: 'manual', n: 1 }]);
  });
});

describe('page history', () => {
  it('restores an earlier version and keeps the one it replaced', async () => {
    const page = await newPage([block('original')]);
    const { revision } = (await user.api('POST', `/pages/${page.id}/revisions`, { summary: 'Before edits' })).body;
    await save(page, 0, [block('edited')]);
    const res = await user.api('POST', `/pages/${page.id}/revisions/${revision.id}/restore`);
    expect(res.status).toBe(200);
    expect(await contents(page)).toEqual(['original']);
    const list = (await user.api('GET', `/pages/${page.id}/revisions`)).body.revisions;
    expect(list.some((r) => r.kind === 'backup')).toBe(true);
  });

  it('stores text that never became the current version', async () => {
    const page = await newPage();
    const { revision } = (await user.api('POST', `/pages/${page.id}/revisions`, { summary: 'My unsaved copy', blocks: [block('mine')] })).body;
    expect((await user.api('GET', `/pages/${page.id}/revisions/${revision.id}`)).body.revision.blocks[0].content).toBe('mine');
    expect(await contents(page)).toEqual(['one', 'two', 'three']);
  });
});

describe('pages', () => {
  it('creates a page once even if the request is repeated', async () => {
    const id = crypto.randomUUID();
    const a = await user.api('POST', '/pages', { id, title: 'Once', initialBlocks: [block('x')] });
    const b = await user.api('POST', '/pages', { id, title: 'Once', initialBlocks: [block('x')] });
    expect(a.body.page.id).toBe(id);
    expect(b.body.page.id).toBe(id);
    expect((await read({ id })).blocks).toHaveLength(1);
  });

  it('updates links in other pages when a page is renamed', async () => {
    const target = await newPage([block('x')], 'Road (map) $1');
    const source = await newPage([block('See [[road (map) $1]] today')], 'Source');
    await user.api('PATCH', `/pages/${target.id}`, { title: 'Plan \\1 & more' });
    expect(await contents(source)).toEqual(['See [[Plan \\1 & more]] today']);
    const back = (await user.api('GET', `/pages/${target.id}/backlinks`)).body.backlinks;
    expect(back).toMatchObject([{ pageId: source.id, linked: true, mentionCount: 1 }]);
    const graph = (await user.api('GET', '/graph')).body;
    expect(graph.links).toContainEqual({ source: source.id, target: target.id });
  });

  it('refuses to put a page inside itself or its own sub-page', async () => {
    const parent = await newPage();
    const child = (await user.api('POST', '/pages', { title: 'Child', parent_page_id: parent.id })).body.page;
    expect((await user.api('PATCH', `/pages/${parent.id}`, { parent_page_id: child.id })).status).toBe(400);
    expect((await user.api('PATCH', `/pages/${parent.id}`, { parent_page_id: parent.id })).status).toBe(400);
    expect((await user.api('PATCH', `/pages/${child.id}`, { parent_page_id: null })).body.page.parent_page_id).toBeNull();
  });

  it('moves a page and its sub-pages to the trash, and restores them', async () => {
    const parent = await newPage([block('find-trash', 'checklist')]);
    const child = (await user.api('POST', '/pages', { title: 'Child', parent_page_id: parent.id })).body.page;
    const gone = (await user.api('DELETE', `/pages/${parent.id}`)).body;
    expect(gone.deletedIds.sort()).toEqual([parent.id, child.id].sort());
    expect((await user.api('GET', `/pages/${parent.id}/blocks`)).status).toBe(404);
    expect((await user.api('GET', '/search?q=find-trash')).body.total).toBe(0);
    expect((await user.api('GET', '/tasks')).body.tasks.some((t) => t.page_id === parent.id)).toBe(false);
    expect((await user.api('GET', '/trash')).body.pages).toMatchObject([{ id: parent.id, child_count: 1 }]);
    const back = (await user.api('POST', `/trash/${parent.id}/restore`)).body.pages;
    expect(back.find((p) => p.id === child.id).parent_page_id).toBe(parent.id);
    expect(await contents(parent)).toEqual(['find-trash']);

    await user.api('DELETE', `/pages/${parent.id}`);
    expect((await user.api('DELETE', `/trash/${parent.id}`)).status).toBe(200);
    expect((await user.api('POST', `/trash/${parent.id}/restore`)).status).toBe(404);
  });

  it('will not permanently delete a page that is not in the trash', async () => {
    const page = await newPage();
    expect((await user.api('DELETE', `/trash/${page.id}`)).status).toBe(404);
    expect(await contents(page)).toHaveLength(3);
  });
});

describe('tasks', () => {
  it('ticking a task keeps working after the page is edited, and an open editor notices', async () => {
    const page = await newPage([block('buy milk', 'checklist', { checked: false })]);
    let { blocks, revision } = await read(page);
    const saved = (await save(page, revision, [block('intro'), blocks[0]])).body;
    const res = await user.api('PATCH', `/tasks/${blocks[0].id}`, { checked: true });
    expect(res.body.task.properties.checked).toBe(true);
    expect(res.body.task.page_revision).toBe(saved.revision + 1);
    expect((await save(page, saved.revision, blocks)).status).toBe(409);
  });

  it('adding a task twice with the same id adds it once', async () => {
    const page = await newPage([block('a')]);
    const id = crypto.randomUUID();
    await user.api('POST', `/pages/${page.id}/tasks`, { id, content: 'call home' });
    await user.api('POST', `/pages/${page.id}/tasks`, { id, content: 'call home' });
    expect(await contents(page)).toEqual(['a', 'call home']);
  });

  it('keeps every task when several are added at once', async () => {
    const page = await newPage([block('a')]);
    slow = 40; // Without a realistic delay the changes never overlap.
    const added = ['b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k'];
    const results = await Promise.all(added.map((content) => user.api('POST', `/pages/${page.id}/tasks`, { content })));
    expect(results.map((r) => r.status)).toEqual(added.map(() => 201));
    expect((await contents(page)).sort()).toEqual(['a', ...added]);
  });
});
