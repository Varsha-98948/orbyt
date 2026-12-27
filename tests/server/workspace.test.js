import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { block, startHarness } from '../support/harness.js';

let h, user;
beforeAll(async () => {
  h = await startHarness();
  user = await h.signUp();
});
afterAll(() => h.close());

const visible = (settings, mode) => {
  const layout = settings.mode_preferences[mode]?.dashboard_layout ?? settings.dashboard_layout;
  return layout.widgets.filter((w) => w.enabled).map((w) => w.type);
};

describe('first sign-in', () => {
  it('returns a usable workspace straight away', () => {
    expect(user.boot.created).toBe(true);
    expect(user.boot.modes).toEqual([{ name: 'Personal', tone: 'rose', symbol: 'crescent', shared: false }]);
    expect(user.boot.pages).toHaveLength(2);
    expect(user.boot.tasks.length).toBeGreaterThan(0);
    expect(user.boot.workspace).toMatchObject({ timezone: 'Asia/Kolkata', onboarded_at: null });
    expect(user.boot.settings.dashboard_layout.widgets.length).toBeGreaterThan(3);
  });

  it('is not repeated, and dismissing the welcome lasts', async () => {
    await user.api('PATCH', '', { onboarded: true });
    const again = (await user.api('GET', '/bootstrap?tz=Europe/Paris')).body;
    expect(again.created).toBe(false);
    expect(again.pages).toHaveLength(2);
    expect(again.workspace.onboarded_at).toBeTruthy();
    expect(again.workspace.timezone).toBe('Asia/Kolkata');
  });

  it('survives many simultaneous first requests', async () => {
    const fresh = await h.signUp({ bootstrap: false });
    const all = await Promise.all(Array.from({ length: 8 }, () => fresh.api('GET', '/bootstrap?tz=UTC')));
    expect(all.map((r) => r.status)).toEqual(Array(8).fill(200));
    expect((await fresh.api('GET', '/pages')).body.pages).toHaveLength(2);
  });

  it('repairs missing settings without touching pages', async () => {
    const fresh = await h.signUp();
    await fresh.api('DELETE', `/pages/${fresh.boot.pages[0].id}`);
    await h.pg.query('DELETE FROM public.workspace_interface_settings WHERE user_id = $1', [fresh.id]);
    const boot = (await fresh.api('GET', '/bootstrap')).body;
    expect(boot.settings.dashboard_layout.widgets.length).toBeGreaterThan(3);
    expect(boot.pages).toHaveLength(1);
  });
});

describe('customisation', () => {
  it('keeps a dashboard change in its own mode', async () => {
    const before = (await user.api('GET', '/interface')).body.settings;
    const study = visible(before, 'Study');
    const res = await user.api('PUT', '/interface', { mode: 'Work', dashboard_layout: { widgets: [{ id: 'w1', type: 'pinned_pages', enabled: true }] } });
    expect(res.status).toBe(200);
    const after = (await user.api('GET', '/interface')).body.settings;
    expect(visible(after, 'Work')).toEqual(['pinned_pages']);
    expect(visible(after, 'Study')).toEqual(study);
  });

  it('keeps what a tile needs, and nothing it should not', async () => {
    const widgets = [
      { id: 'n', type: 'note', enabled: true, settings: { size: 2, tone: '#FF5C8A', text: 'Locker 214' } },
      { id: 'c', type: 'countdown', enabled: true, settings: { size: 5, tone: 'url(x)', date: '2027-02-30' } },
      { id: 'l', type: 'links', enabled: true, settings: { links: [{ title: 'Class', url: 'https://classroom.google.com/' }, { title: 'Bad', url: 'javascript:alert(1)' }] } },
      { id: 'x', type: 'unknown', enabled: true },
    ];
    const res = await user.api('PUT', '/interface', { mode: 'Projects', dashboard_layout: { widgets } });
    expect(res.status).toBe(200);
    const kept = res.body.settings.mode_preferences.Projects.dashboard_layout.widgets;
    expect(kept.map((w) => w.type)).toEqual(['note', 'countdown', 'links']);
    expect(kept[0].settings).toMatchObject({ size: 2, tone: '#ff5c8a', text: 'Locker 214' });
    expect(kept[1].settings).not.toHaveProperty('date');
    expect(kept[1].settings.tone).toBeUndefined();
    expect(kept[2].settings.links).toHaveLength(1);
  });

  it('really resets a dashboard, only in the chosen mode, and can undo', async () => {
    const defaults = visible(user.boot.settings, 'Personal');
    await user.api('PUT', '/interface', { mode: 'Study', dashboard_layout: { widgets: [{ id: 's', type: 'deadlines', enabled: true }] } });
    const reset = (await user.api('POST', '/interface/reset', { target: 'dashboard', mode: 'Work' })).body.settings;
    expect(visible(reset, 'Work')).toEqual(defaults);
    const reloaded = (await user.api('GET', '/bootstrap')).body.settings;
    expect(visible(reloaded, 'Work')).toEqual(defaults);
    expect(visible(reloaded, 'Study')).toEqual(['deadlines']);
    const undone = (await user.api('POST', '/interface/undo')).body.settings;
    expect(visible(undone, 'Work')).toEqual(['pinned_pages']);
  });

  it('saves sidebar choices and resets them', async () => {
    const sections = user.boot.settings.sidebar_preferences.sections.map((s, i) => (i === 1 ? { ...s, label: 'My label', visible: false } : s)).reverse();
    await user.api('PUT', '/interface', { sidebar_preferences: { sections } });
    const saved = (await user.api('GET', '/interface')).body.settings.sidebar_preferences.sections;
    expect(saved.map((s) => s.id)).toEqual(sections.map((s) => s.id));
    expect(saved.find((s) => s.label === 'My label').visible).toBe(false);
    const reset = (await user.api('POST', '/interface/reset', { target: 'sidebar' })).body.settings.sidebar_preferences.sections;
    expect(reset).toEqual(user.boot.settings.sidebar_preferences.sections);
  });

  it.each([
    [{ dashboard_layout: { widgets: 'x' }, mode: 'Work' }],
    [{ dashboard_layout: null, mode: 'Work' }],
    [{ dashboard_layout: { widgets: [] }, mode: 'Party' }],
    [{ sidebar_preferences: {} }],
    [{ active_mode: 'Focus' }],
  ])('rejects invalid settings %j', async (body) => {
    expect((await user.api('PUT', '/interface', body)).status).toBe(400);
  });

  it('never returns settings the app cannot draw', async () => {
    const fresh = await h.signUp();
    await h.pg.query(
      `UPDATE public.workspace_interface_settings SET dashboard_layout = '{"widgets":[null,{"type":"nonsense"},5]}', sidebar_preferences = 'null', mode_preferences = '{"Work":{"dashboard_layout":{"widgets":{}}}}' WHERE user_id = $1`,
      [fresh.id]
    );
    const { settings } = (await fresh.api('GET', '/bootstrap')).body;
    expect(Array.isArray(settings.dashboard_layout.widgets)).toBe(true);
    expect(settings.sidebar_preferences.sections.length).toBeGreaterThan(3);
  });
});

describe('search', () => {
  it('finds pages, text, tasks, deadlines and links, and filters by mode', async () => {
    const page = (await user.api('POST', '/pages', { title: 'Zephyr launch', mode: 'Work', initialBlocks: [block('zephyr notes'), block('zephyr task', 'checklist')] })).body.page;
    await user.api('POST', `/pages/${page.id}/links`, { title: 'zephyr site', url: 'https://example.com' });
    await user.api('POST', '/deadlines', { title: 'zephyr due', due_date: '2030-05-06', mode: 'Work' });
    const { results } = (await user.api('GET', '/search?q=ZEPHYR')).body;
    expect(new Set(results.map((r) => r.type))).toEqual(new Set(['page', 'content', 'task', 'deadline', 'link']));
    expect(results[0]).toMatchObject({ type: 'page', pageId: page.id });
    expect(results.find((r) => r.type === 'deadline').dueDate).toBe('2030-05-06');
    expect((await user.api('GET', '/search?q=zephyr&mode=Study')).body.total).toBe(0);
  });

  it('treats wildcard characters as text and handles an empty query', async () => {
    await user.api('POST', '/pages', { title: '100% done_now' });
    expect((await user.api('GET', `/search?q=${encodeURIComponent('100% done_')}`)).body.results.filter((r) => r.type === 'page')).toHaveLength(1);
    expect((await user.api('GET', `/search?q=${encodeURIComponent('%')}`)).body.results.every((r) => /%/.test(r.title + (r.snippet ?? '')))).toBe(true);
    expect((await user.api('GET', '/search?q=%20')).body.total).toBe(0);
  });
});

describe('deadlines and insights', () => {
  it("uses the user's own date for overdue counts", async () => {
    const fresh = await h.signUp(); // Asia/Kolkata
    h.clock.now = new Date('2026-03-10T20:00:00Z'); // already 11 March in Kolkata
    await fresh.api('POST', '/deadlines', { title: 'due the 10th', due_date: '2026-03-10' });
    await fresh.api('POST', '/deadlines', { title: 'due the 11th', due_date: '2026-03-11' });
    const { analytics } = (await fresh.api('GET', '/analytics')).body;
    h.clock.now = null;
    expect(analytics.deadlines).toMatchObject({ overdue: 1, dueSoon: 1 });
    expect(analytics.automations.successRate).toBeNull();
  });

  it('rejects impossible dates', async () => {
    for (const due_date of ['2026-02-30', 'soon', '', null, 5]) expect((await user.api('POST', '/deadlines', { title: 'x', due_date })).status).toBe(400);
  });
});

describe('account data', () => {
  it('exports everything and deletes only after confirmation', async () => {
    const fresh = await h.signUp();
    const data = (await fresh.api('GET', '/export')).body;
    expect(data.pages).toHaveLength(2);
    expect(data.pages[0].blocks.length).toBeGreaterThan(0);
    expect((await fresh.api('DELETE', '', { confirm: 'nope' })).status).toBe(400);
    expect((await fresh.api('DELETE', '', { confirm: fresh.boot.workspace.name })).status).toBe(200);
    const { rows } = await h.pg.query('SELECT COUNT(*)::int AS n FROM public.workspace_pages WHERE user_id = $1', [fresh.id]);
    expect(rows[0].n).toBe(0);
  });
});

describe('requests', () => {
  it('answers bad input with a clear 4xx', async () => {
    expect((await user.api('GET', '/pages/not-an-id/blocks')).status).toBe(400);
    expect((await user.api('POST', '/pages', '{oops')).status).toBe(400);
    expect((await user.api('POST', '/pages', '[]')).status).toBe(400);
    expect((await user.api('GET', '/nope')).status).toBe(404);
    expect((await user.api('DELETE', '/bootstrap')).status).toBe(405);
  });

  it('limits request size', async () => {
    const res = await user.api('POST', '/pages', { title: 'x', content: 'y'.repeat(1024 * 1024 + 10) });
    expect(res.status).toBe(413);
  });

  it('limits request rate', async () => {
    const { createApi } = await import('../../server/app.js');
    const handle = createApi({ db: h.db, logger: { info() {}, warn() {}, error() {} }, authenticate: async () => ({ id: user.id }), limits: { perUser: 3, perClient: 1000 } });
    const { createServer } = await import('node:http');
    const server = createServer((req, res) => void handle(req, res));
    await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
    const url = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}/api/workspace/deadlines`;
    const statuses = [];
    let last;
    for (let i = 0; i < 5; i++) { last = await fetch(url); statuses.push(last.status); }
    server.close();
    expect(statuses).toEqual([200, 200, 200, 429, 429]);
    expect(Number(last.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('separates "alive" from "ready", and never leaks details', async () => {
    expect((await h.call(null, 'GET', '/api/health')).body).toEqual({ ok: true });
    expect((await h.call(null, 'GET', '/api/ready')).status).toBe(200);
    const text = JSON.stringify(h.logs);
    expect(text).not.toContain(user.token);
  });
});
