import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { block, startHarness } from '../support/harness.js';

let h, owner, friend;
beforeAll(async () => {
  h = await startHarness();
  owner = await h.signUp({ verified: true });
  friend = await h.signUp({ verified: true });
});
afterAll(() => h.close());

const widgets = (settings, mode) => (settings.mode_preferences[mode] ?? settings).dashboard_layout.widgets.map((w) => w.type);
const setDashboard = (user, mode, ...types) =>
  user.api('PUT', '/interface', { mode, dashboard_layout: { widgets: types.map((type) => ({ id: type, type, title: type, enabled: true })) } });
const create = async (user, body) => (await user.api('POST', '/blueprints', { name: 'Setup', target_mode: 'Work', ...body })).body.blueprint;
const get = async (user, id) => (await user.api('GET', `/blueprints/${id}`)).body.blueprint;
const layout = (b) => (b.config.dashboard_layout ?? b.config.mode_preferences?.[b.target_mode]?.dashboard_layout).widgets.map((w) => w.type);

describe('editing a blueprint', () => {
  it('leaves the saved setup and content alone when only its details change', async () => {
    await setDashboard(owner, 'Work', 'deadlines', 'tasks');
    const page = (await owner.api('POST', '/pages', { title: 'Template', initialBlocks: [block('Checklist', 'heading', { level: 1 }), block('step', 'checklist', { checked: false })] })).body.page;
    const blueprint = await create(owner, { content_page_ids: [page.id] });
    const before = await get(owner, blueprint.id);

    await setDashboard(owner, 'Work', 'pinned_pages'); // the live setup moves on
    const res = await owner.api('PATCH', `/blueprints/${blueprint.id}`, { name: 'Renamed', description: 'New words' });
    expect(res.status).toBe(200);
    const after = await get(owner, blueprint.id);
    expect(after).toMatchObject({ name: 'Renamed', description: 'New words' });
    expect(after.config).toEqual(before.config);
    expect(after.content_bundle).toEqual(before.content_bundle);
    expect(layout(after)).toEqual(['deadlines', 'tasks']);
    expect(after.content_bundle.pages[0].blocks.map((b) => b.type)).toEqual(['heading', 'checklist']);
  });

  it('ignores a full config sent by an older client', async () => {
    await setDashboard(owner, 'Work', 'tasks');
    const blueprint = await create(owner);
    await owner.api('PATCH', `/blueprints/${blueprint.id}`, { name: 'x', config: { dashboard_layout: { widgets: [] } }, content_bundle: {} });
    expect(layout(await get(owner, blueprint.id))).toEqual(['tasks']);
  });

  it('replaces the saved setup only when asked to', async () => {
    await setDashboard(owner, 'Work', 'tasks');
    const blueprint = await create(owner);
    await setDashboard(owner, 'Work', 'recent_pages');
    await owner.api('PATCH', `/blueprints/${blueprint.id}`, { replace_setup: true });
    const after = await get(owner, blueprint.id);
    expect(layout(after)).toEqual(['recent_pages']);
    expect(after.version).toBe(blueprint.version + 1);
  });

  it('notices when two people edit the same version', async () => {
    const blueprint = await create(owner);
    expect((await owner.api('PATCH', `/blueprints/${blueprint.id}`, { name: 'one', base_version: blueprint.version })).status).toBe(200);
    expect((await owner.api('PATCH', `/blueprints/${blueprint.id}`, { name: 'two', base_version: blueprint.version })).status).toBe(409);
    expect((await get(owner, blueprint.id)).name).toBe('one');
  });
});

describe('applying a blueprint', () => {
  it('changes only its own mode, switches to it, and can be undone', async () => {
    await setDashboard(owner, 'Work', 'tasks', 'deadlines');
    const blueprint = await create(owner);
    await setDashboard(owner, 'Work', 'pinned_pages');
    await setDashboard(owner, 'Study', 'recent_pages');
    await owner.api('PATCH', '/mode', { active_mode: 'Study' });

    const res = (await owner.api('POST', `/blueprints/${blueprint.id}/apply`, {})).body;
    expect(res.settings.active_mode).toBe('Work');
    expect(widgets(res.settings, 'Work')).toEqual(['tasks', 'deadlines']);
    expect(widgets(res.settings, 'Study')).toEqual(['recent_pages']);
    expect(res.pages).toEqual([]);

    const undone = (await owner.api('POST', '/interface/undo')).body.settings;
    expect(undone.active_mode).toBe('Study');
    expect(widgets(undone, 'Work')).toEqual(['pinned_pages']);
    expect(layout(await get(owner, blueprint.id))).toEqual(['tasks', 'deadlines']);
  });

  it('changing the dashboard afterwards does not change the blueprint', async () => {
    await setDashboard(owner, 'Work', 'tasks');
    const blueprint = await create(owner);
    await owner.api('POST', `/blueprints/${blueprint.id}/apply`, {});
    await setDashboard(owner, 'Work', 'deadlines');
    expect(layout(await get(owner, blueprint.id))).toEqual(['tasks']);
  });

  it('copies page structure when content is included', async () => {
    const page = (await owner.api('POST', '/pages', { title: 'Guide', initialBlocks: [block('Title', 'heading', { level: 2 }), block('do it', 'checklist', { checked: true })] })).body.page;
    const blueprint = await create(owner, { content_page_ids: [page.id] });
    const { pages } = (await owner.api('POST', `/blueprints/${blueprint.id}/apply`, { apply_content: true })).body;
    expect(pages).toHaveLength(1);
    const { blocks } = (await owner.api('GET', `/pages/${pages[0].id}/blocks`)).body;
    expect(blocks.map((b) => [b.type, b.content])).toEqual([['heading', 'Title'], ['checklist', 'do it']]);
  });
});

describe('sharing', () => {
  it('lets a viewer use but not change, and an editor change but not share', async () => {
    const blueprint = await create(owner);
    const { share } = (await owner.api('POST', `/blueprints/${blueprint.id}/shares`, { email: friend.email.toUpperCase(), permission: 'view' })).body;
    expect((await friend.api('GET', '/blueprints')).body.blueprints.map((b) => b.id)).toContain(blueprint.id);
    expect((await friend.api('POST', `/blueprints/${blueprint.id}/apply`, {})).status).toBe(200);
    expect((await friend.api('PATCH', `/blueprints/${blueprint.id}`, { name: 'x' })).status).toBe(403);
    expect((await friend.api('DELETE', `/blueprints/${blueprint.id}`)).status).toBe(403);
    expect((await friend.api('POST', `/blueprints/${blueprint.id}/shares`, { email: 'z@example.com' })).status).toBe(403);
    expect((await friend.api('GET', `/blueprints/${blueprint.id}`)).body.shares).toEqual([]);

    await owner.api('POST', `/blueprints/${blueprint.id}/shares`, { email: friend.email, permission: 'edit' });
    expect((await friend.api('PATCH', `/blueprints/${blueprint.id}`, { name: 'By friend' })).status).toBe(200);

    await owner.api('DELETE', `/blueprints/${blueprint.id}/shares/${share.id}`);
    expect((await friend.api('GET', `/blueprints/${blueprint.id}`)).status).toBe(404);
  });

  it('does not open a shared blueprint to someone who has not confirmed the address', async () => {
    const blueprint = await create(owner);
    await owner.api('POST', `/blueprints/${blueprint.id}/shares`, { email: 'target@example.com' });
    const impostor = await h.signUp({ email: 'target@example.com' });
    expect((await impostor.api('GET', '/blueprints')).body.blueprints).toEqual([]);
    expect((await impostor.api('GET', `/blueprints/${blueprint.id}`)).status).toBe(404);
    await h.pg.query('UPDATE neon_auth."user" SET "emailVerified" = TRUE WHERE id = $1', [impostor.id]);
    expect((await impostor.api('GET', `/blueprints/${blueprint.id}`)).status).toBe(200);
  });

  it('does not reveal whether an address has an account', async () => {
    const blueprint = await create(owner);
    const known = (await owner.api('POST', `/blueprints/${blueprint.id}/shares`, { email: friend.email })).body;
    const unknown = (await owner.api('POST', `/blueprints/${blueprint.id}/shares`, { email: 'nobody@example.com' })).body;
    expect(Object.keys(known.share).sort()).toEqual(Object.keys(unknown.share).sort());
    expect(JSON.stringify(known)).not.toContain(friend.id);
  });
});

describe('importing', () => {
  it('accepts an exported blueprint and cleans hostile content', async () => {
    const body = {
      format: 'orbyt-blueprint',
      blueprint: {
        name: 'Imported', target_mode: 'Work',
        config: { dashboard_layout: { widgets: [{ type: 'tasks' }, null, { type: '<script>' }] }, sidebar_preferences: 'broken', mode_preferences: [] },
        content_bundle: { pages: [{ title: 'P', blocks: [{ type: 'evil', content: 5 }, { type: 'paragraph', content: 'ok' }] }] },
      },
    };
    const res = await friend.api('POST', '/blueprints/import', body);
    expect(res.status).toBe(201);
    expect(layout(res.body.blueprint)).toEqual(['tasks']);
    expect((await friend.api('POST', `/blueprints/${res.body.blueprint.id}/apply`, { apply_content: true })).status).toBe(200);
    expect((await friend.api('GET', '/bootstrap')).status).toBe(200);
  });

  it('rejects files that are not blueprints', async () => {
    for (const body of [{}, { format: 'other' }, { format: 'orbyt-blueprint', blueprint: { name: 'x' } }]) {
      expect((await friend.api('POST', '/blueprints/import', body)).status).toBe(400);
    }
  });
});

describe('a ready-made setup', () => {
  const setup = {
    target_mode: 'Study',
    config: { dashboard_layout: { widgets: [{ id: 'w', type: 'pinned_pages', title: 'Core references', enabled: true, settings: { limit: 5 } }] }, sidebar_preferences: { sections: [{ id: 'home', label: 'Home', visible: true }] } },
  };

  it('changes only that mode, can leave the sidebar alone, and can be undone', async () => {
    const user = await h.signUp();
    await setDashboard(user, 'Study', 'tasks');
    await setDashboard(user, 'Work', 'deadlines');
    const before = (await user.api('GET', '/bootstrap')).body.settings;
    const res = await user.api('POST', '/blueprints/apply', { ...setup, apply_sidebar: false });
    expect(res.status).toBe(200);
    expect(widgets(res.body.settings, 'Study')).toEqual(['pinned_pages']);
    expect(widgets(res.body.settings, 'Work')).toEqual(['deadlines']);
    expect(res.body.settings.active_mode).toBe('Study');
    expect(res.body.settings.sidebar_preferences).toEqual(before.sidebar_preferences);
    const undone = (await user.api('POST', '/interface/undo')).body.settings;
    expect(widgets(undone, 'Study')).toEqual(['tasks']);
  });

  it('is refused when it is empty or malformed', async () => {
    const user = await h.signUp();
    for (const body of [{}, { target_mode: 'Study', config: {} }, { target_mode: 'Nowhere', config: setup.config }]) {
      expect((await user.api('POST', '/blueprints/apply', body)).status).toBe(400);
    }
  });
});
