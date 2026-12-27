import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { block, startHarness } from '../support/harness.js';

let h;
beforeAll(async () => { h = await startHarness(); });
afterAll(() => h.close());

const college = { name: 'College', tone: 'teal', symbol: 'star' };
const names = (res) => res.body.modes.map((m) => m.name);
const layout = (type) => ({ widgets: [{ id: 'w', type, enabled: true }] });

/** Someone who uses one mode everywhere it can be used. */
async function heavyUser(name = 'College') {
  const user = await h.signUp({ modes: false });
  expect((await user.api('POST', '/modes', { ...college, name })).status).toBe(201);
  const tricky = `He wrote "mode": "${name}" and {"field": "mode", "value": "${name}"}`;
  const page = (await user.api('POST', '/pages', { title: tricky, mode: name, initialBlocks: [block(tricky)] })).body.page;
  await user.api('POST', '/deadlines', { title: 'Essay', due_date: '2030-01-01', mode: name });
  await user.api('PUT', '/interface', { mode: name, dashboard_layout: layout('tasks') });
  await h.pg.query('UPDATE public.workspace_interface_settings SET custom_shortcuts = $2::jsonb WHERE user_id = $1', [user.id, JSON.stringify([{ title: 'Portal', url: 'https://example.com', mode: name }])]);
  const recipe = (await user.api('POST', '/recipes', {
    name: tricky, mode: name, trigger_type: 'manual', conditions: [{ field: 'mode', operator: 'equals', value: name }],
    actions: [
      { action_id: 'task:create-deadline', params: { title: tricky, due_date: 'today', mode: name } },
      { action_id: 'mode:switch', params: { target_mode: name } },
    ],
  })).body.recipe;
  await user.api('PATCH', '/mode', { active_mode: name });
  return { user, page, recipe, tricky };
}
const stored = async (id) => JSON.stringify([
  (await h.pg.query('SELECT active_mode, dashboard_layout, custom_shortcuts, mode_preferences, previous_settings FROM public.workspace_interface_settings WHERE user_id = $1', [id])).rows,
  (await h.pg.query('SELECT mode, conditions, actions FROM public.workspace_recipes WHERE user_id = $1', [id])).rows.map((r) => ({ ...r, actions: r.actions.map((a) => ({ ...a, params: { ...a.params, title: '' } })) })),
]);

describe('making modes', () => {
  it('adds, reorders and restyles them', async () => {
    const user = await h.signUp({ modes: false });
    expect(names(await user.api('POST', '/modes', { ...college, name: '  My   Office ' }))).toEqual(['Personal', 'My Office']);
    expect(names(await user.api('POST', '/modes', { ...college, name: 'कॉलेज' }))).toEqual(['Personal', 'My Office', 'कॉलेज']);
    expect(names(await user.api('PUT', '/modes', { order: ['कॉलेज', 'Personal', 'My Office'] }))).toEqual(['कॉलेज', 'Personal', 'My Office']);
    const styled = await user.api('PATCH', `/modes/${encodeURIComponent('कॉलेज')}`, { tone: 'violet' });
    expect(styled.body.modes[0]).toEqual({ name: 'कॉलेज', tone: 'violet', symbol: 'star', shared: false });
    expect((await user.api('PATCH', '/modes/Personal', { tone: 'silver', symbol: 'comet' })).body.modes[1]).toEqual({ name: 'Personal', tone: 'silver', symbol: 'comet', shared: false });
  });

  it.each([
    [{ ...college, name: '' }], [{ ...college, name: 'All' }], [{ ...college, name: 'x'.repeat(25) }], [{ ...college, name: '"quote"' }], [{ ...college, name: 'a\\b' }], [{ ...college, name: 'a/b' }],
    [{ ...college, name: 5 }], [{ ...college, tone: 'url(x)' }], [{ ...college, symbol: 'nope' }], [{ ...college, symbol: '🎓🎓' }], [{ ...college, tone: '#12345' }], [{ ...college, tone: '#12345678' }], [{ ...college, name: 'personal' }],
  ])('refuses %j', async (body) => {
    const user = await h.signUp({ modes: false });
    expect((await user.api('POST', '/modes', body)).status).toBe(400);
  });

  it('stops at twelve', async () => {
    const user = await h.signUp({ modes: false });
    for (let i = 2; i <= 12; i++) expect((await user.api('POST', '/modes', { ...college, name: `M${i}` })).status).toBe(201);
    expect((await user.api('POST', '/modes', { ...college, name: 'M13' })).body.code).toBe('mode_limit');
  });

  it('refuses to file anything under a mode that is not there', async () => {
    const user = await h.signUp({ modes: false });
    const step = { action_id: 'mode:switch', params: { target_mode: 'College' } };
    const tries = [
      ['POST', '/pages', { title: 'x', mode: 'College' }], ['POST', '/deadlines', { title: 'x', due_date: '2030-01-01', mode: 'College' }],
      ['PATCH', '/mode', { active_mode: 'College' }], ['PUT', '/interface', { mode: 'College', dashboard_layout: layout('tasks') }],
      ['POST', '/interface/reset', { target: 'dashboard', mode: 'College' }],
      ['POST', '/recipes', { name: 'r', trigger_type: 'manual', actions: [step] }],
    ];
    for (const [method, path, body] of tries) expect(await user.api(method, path, body), path).toMatchObject({ status: 400, body: { code: 'unknown_mode' } });
  });
});

describe('changing a mode that is in use', () => {
  it('renames it everywhere, and leaves what people wrote alone', async () => {
    const { user, page, recipe, tricky } = await heavyUser();
    const res = await user.api('PATCH', '/modes/College', { name: 'Campus' });
    expect(res.status).toBe(200);
    expect(res.body.settings.active_mode).toBe('Campus');
    expect(res.body.settings.mode_preferences.Campus.dashboard_layout.widgets[0].type).toBe('tasks');
    expect(res.body.settings.custom_shortcuts[0].mode).toBe('Campus');
    const boot = (await user.api('GET', '/bootstrap')).body;
    expect(boot.pages.find((p) => p.id === page.id)).toMatchObject({ mode: 'Campus', title: tricky });
    expect(boot.deadlines[0].mode).toBe('Campus');
    const kept = boot.recipes.find((r) => r.id === recipe.id);
    expect(kept).toMatchObject({ mode: 'Campus', name: tricky, conditions: [{ value: 'Campus' }] });
    expect(kept.actions[0].params).toMatchObject({ mode: 'Campus', title: tricky });
    expect(kept.actions[1].params.target_mode).toBe('Campus');
    expect((await user.api('GET', `/pages/${page.id}/blocks`)).body.blocks[0].content).toBe(tricky);
    expect(await stored(user.id)).not.toContain('College');
    expect((await user.api('POST', `/recipes/${recipe.id}/run`)).body.stepResults.every((s) => s.status === 'success')).toBe(true);
  });

  it('can change only the capitals, and never takes another mode’s name', async () => {
    const { user } = await heavyUser();
    expect(names(await user.api('PATCH', '/modes/College', { name: 'COLLEGE' }))).toEqual(['Personal', 'COLLEGE']);
    expect((await user.api('PATCH', '/modes/COLLEGE', { name: 'personal' })).body.code).toBe('mode_exists');
    expect((await user.api('GET', '/bootstrap')).body.settings.active_mode).toBe('COLLEGE');
  });

  it('moves everything to Personal when it is deleted, keeping Personal’s own home', async () => {
    const { user, page, recipe } = await heavyUser();
    await user.api('PUT', '/interface', { mode: 'Personal', dashboard_layout: layout('deadlines') });
    await user.api('POST', '/interface/reset', { target: 'sidebar' }); // keeps a copy that mentions College
    const res = await user.api('DELETE', '/modes/College');
    expect(names(res)).toEqual(['Personal']);
    expect(res.body.settings.active_mode).toBe('Personal');
    expect(res.body.settings.mode_preferences.Personal.dashboard_layout.widgets[0].type).toBe('deadlines');
    const boot = (await user.api('GET', '/bootstrap')).body;
    expect(boot.pages.find((p) => p.id === page.id).mode).toBe('Personal');
    expect(boot.recipes.find((r) => r.id === recipe.id).actions[1].params.target_mode).toBe('Personal');
    expect(await stored(user.id)).not.toContain('College');
    expect((await user.api('POST', '/interface/undo')).body.settings.active_mode).toBe('Personal');
  });

  it('never renames or deletes Personal, nor touches someone else’s modes', async () => {
    const { user } = await heavyUser();
    const other = (await heavyUser()).user;
    expect((await user.api('PATCH', '/modes/Personal', { name: 'Home' })).status).toBe(400);
    expect((await user.api('DELETE', '/modes/Personal')).status).toBe(400);
    expect((await user.api('DELETE', '/modes/Nope')).status).toBe(404);
    await user.api('DELETE', '/modes/College');
    const boot = (await other.api('GET', '/bootstrap')).body;
    expect(boot.modes.map((m) => m.name)).toEqual(['Personal', 'College']);
    expect(boot.settings.active_mode).toBe('College');
  });

  it('does not get in the way of deleting a workspace', async () => {
    const { user } = await heavyUser();
    const { workspace } = (await user.api('GET', '/bootstrap')).body;
    expect((await user.api('DELETE', '', { confirm: workspace.name })).status).toBe(200);
    expect((await h.pg.query('SELECT 1 FROM public.workspace_modes WHERE user_id = $1', [user.id])).rows).toEqual([]);
  });

  it('keeps mode names out of the logs', async () => {
    const { user } = await heavyUser('Therapy');
    await user.api('PATCH', '/modes/Therapy', { tone: 'sky' });
    expect(JSON.stringify(h.logs)).not.toContain('Therapy');
  });
});
