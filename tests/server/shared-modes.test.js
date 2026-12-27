import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { block, startHarness } from '../support/harness.js';

let h, owner, friend, stranger, page, child, elsewhere, share;
const shared = async (who) => (await who.api('GET', '/shared')).body;
beforeAll(async () => {
  h = await startHarness();
  owner = await h.signUp({ email: 'asha@example.com', name: 'Asha' });
  friend = await h.signUp({ email: 'ravi@example.com', name: 'Ravi', verified: true });
  stranger = await h.signUp({ email: 'sam@example.com', name: 'Sam', verified: true });
  await owner.api('POST', '/modes', { name: 'College', tone: '#ff00aa', symbol: '🎓' });
  page = (await owner.api('POST', '/pages', { title: 'Lectures', mode: 'College', initialBlocks: [block('One')] })).body.page;
  child = (await owner.api('POST', '/pages', { title: 'Week 1', mode: 'College', parent_page_id: page.id })).body.page;
  elsewhere = (await owner.api('POST', '/pages', { title: 'Diary', mode: 'Personal' })).body.page;
});
afterAll(() => h.close());

describe('moving a page to another mode', () => {
  it('takes the sub-pages filed with it, and leaves the rest', async () => {
    const mina = await h.signUp({ email: 'mover@example.com' });
    const pal = await h.signUp({ email: 'pal@example.com', verified: true });
    const add = async (title, mode, parent) => (await mina.api('POST', '/pages', { title, mode, parent_page_id: parent })).body.page;
    const top = await add('Top', 'Study');
    const inside = await add('Inside', 'Study', top.id);
    const deeper = await add('Deeper', 'Study', inside.id);
    const other = await add('Filed elsewhere', 'Work', top.id);
    const beside = await add('Beside', 'Study');
    await mina.api('POST', '/modes/Study/share/people', { email: 'pal@example.com', role: 'view' });
    expect((await pal.api('GET', `/pages/${deeper.id}/blocks`)).status).toBe(200);

    const { body } = await mina.api('PATCH', `/pages/${top.id}`, { mode: 'Personal' });
    expect(body.page).toMatchObject({ id: top.id, mode: 'Personal' });
    expect(body.page).not.toHaveProperty('also_moved');
    expect(body.alsoMoved.sort()).toEqual([inside.id, deeper.id].sort());
    const modes = Object.fromEntries((await mina.api('GET', '/pages')).body.pages.map((p) => [p.id, p.mode]));
    expect([top, inside, deeper, other, beside].map((p) => modes[p.id])).toEqual(['Personal', 'Personal', 'Personal', 'Work', 'Study']);
    for (const p of [top, inside, deeper]) expect((await pal.api('GET', `/pages/${p.id}/blocks`)).status).toBe(404);
    expect((await pal.api('GET', `/pages/${beside.id}/blocks`)).status).toBe(200);
    expect((await mina.api('PATCH', `/pages/${top.id}`, { icon: '🌱' })).body.alsoMoved).toEqual([]);
  });
});

describe('a shared mode', () => {
  it('opens every page in it, and none outside it', async () => {
    const { people } = (await owner.api('POST', '/modes/College/share/people', { email: 'Ravi@Example.com', role: 'view' })).body;
    expect(people).toMatchObject([{ email: 'ravi@example.com', role: 'view', opened_at: null }]);
    const got = await shared(friend);
    [share] = got.sharedModes;
    expect(share).toMatchObject({ name: 'College', tone: '#ff00aa', symbol: '🎓', role: 'view', owner_name: 'Asha', unopened: true });
    expect(got.shared.map((p) => [p.title, p.role, p.mode_share_id])).toEqual(expect.arrayContaining([['Lectures', 'view', share.id], ['Week 1', 'view', share.id]]));
    expect(got.shared).toHaveLength(2);
    expect(got.shared.find((p) => p.title === 'Week 1').parent_page_id).toBe(page.id);
    expect((await friend.api('GET', `/pages/${child.id}/blocks`)).status).toBe(200);
    expect((await friend.api('GET', `/pages/${elsewhere.id}/blocks`)).status).toBe(404);
    expect((await stranger.api('GET', `/pages/${page.id}/blocks`)).status).toBe(404);
    expect((await shared(stranger))).toMatchObject({ shared: [], sharedModes: [] });
  });

  it('tells the friend once, and the owner when it is first opened', async () => {
    const news = async (who) => (await who.api('GET', '/notifications')).body.notifications;
    await news(friend);
    expect((await news(friend)).filter((n) => n.kind === 'mode_invite')).toMatchObject([{ data: { title: 'College', person: 'Asha', symbol: '🎓', share_id: share.id } }]);
    expect((await news(owner)).filter((n) => n.kind === 'mode_opened')).toMatchObject([{ data: { title: 'College', person: 'Ravi' } }]);
    expect((await shared(friend)).sharedModes[0].unopened).toBe(false);
  });

  it('lets a reader read only, and an editor write and add pages', async () => {
    const write = () => friend.api('PATCH', `/pages/${page.id}`, { title: 'Lecture notes' });
    const add = (body = {}) => friend.api('POST', '/pages', { title: 'From Ravi', mode_share_id: share.id, parent_page_id: page.id, ...body });
    expect((await write()).status).toBe(403);
    expect((await add()).status).toBe(403);
    await owner.api('POST', '/modes/College/share/people', { email: 'ravi@example.com', role: 'edit' });
    expect((await write()).status).toBe(200);
    const made = await add();
    expect(made.status).toBe(201);
    expect(Object.keys(made.body.page)).toEqual(['id']);
    // It is the owner’s page, in the shared mode.
    expect((await owner.api('GET', '/pages')).body.pages.find((p) => p.id === made.body.page.id)).toMatchObject({ title: 'From Ravi', mode: 'College', parent_page_id: page.id });
    expect((await add({ parent_page_id: elsewhere.id })).status).toBe(404);
    expect((await add({ mode_share_id: page.id })).status).toBe(404);
    expect((await stranger.api('POST', '/pages', { title: 'x', mode_share_id: share.id })).status).toBe(404);
    // Filing, deleting and sharing stay with the owner.
    expect((await friend.api('PATCH', `/pages/${page.id}`, { mode: 'Personal' })).status).toBe(403);
    expect((await friend.api('DELETE', `/pages/${page.id}`)).status).not.toBe(200);
    expect((await friend.api('GET', '/modes/College/share')).status).toBe(404);
  });

  it('gives the stronger of two invitations, and lists a page once', async () => {
    await owner.api('POST', '/modes/College/share/people', { email: 'ravi@example.com', role: 'view' });
    await owner.api('POST', `/pages/${page.id}/share/people`, { email: 'ravi@example.com', role: 'edit' });
    const mine = (await shared(friend)).shared.filter((p) => p.id === page.id);
    expect(mine).toMatchObject([{ role: 'edit', mode_share_id: share.id }]);
    expect((await friend.api('PATCH', `/pages/${page.id}`, { title: 'Again' })).status).toBe(200);
    expect((await friend.api('PATCH', `/pages/${child.id}`, { title: 'Again' })).status).toBe(403);
    await owner.api('DELETE', `/pages/${page.id}/share/people/${(await owner.api('GET', `/pages/${page.id}/share`)).body.people[0].id}`);
  });

  it('follows a rename, and stops for pages that move out', async () => {
    await owner.api('PATCH', '/modes/College', { name: 'Uni' });
    expect((await shared(friend)).sharedModes[0].name).toBe('Uni');
    expect((await friend.api('GET', `/pages/${child.id}/blocks`)).status).toBe(200);
    await owner.api('PATCH', `/pages/${child.id}`, { mode: 'Personal', parent_page_id: null });
    expect((await friend.api('GET', `/pages/${child.id}/blocks`)).status).toBe(404);
  });

  it('needs a confirmed address', async () => {
    const early = await h.signUp({ email: 'lee@example.com', name: 'Lee' });
    await owner.api('POST', '/modes/Uni/share/people', { email: 'lee@example.com', role: 'edit' });
    expect((await shared(early))).toMatchObject({ shared: [], sharedModes: [] });
    expect((await early.api('GET', `/pages/${page.id}/blocks`)).status).toBe(404);
  });

  it('ends when the friend leaves, is removed, or the mode is deleted', async () => {
    expect((await stranger.api('DELETE', `/shared-modes/${share.id}`)).status).toBe(404);
    expect((await friend.api('DELETE', `/shared-modes/${share.id}`)).status).toBe(200);
    expect((await friend.api('GET', `/pages/${page.id}/blocks`)).status).toBe(404);
    const { people } = (await owner.api('POST', '/modes/Uni/share/people', { email: 'ravi@example.com' })).body;
    expect((await friend.api('GET', `/pages/${page.id}/blocks`)).status).toBe(200);
    await owner.api('DELETE', `/modes/Uni/share/people/${people.find((p) => p.email === 'ravi@example.com').id}`);
    expect((await friend.api('GET', `/pages/${page.id}/blocks`)).status).toBe(404);
    await owner.api('POST', '/modes/Uni/share/people', { email: 'ravi@example.com' });
    await owner.api('DELETE', '/modes/Uni');
    expect((await shared(friend)).sharedModes).toEqual([]);
    expect((await friend.api('GET', `/pages/${page.id}/blocks`)).status).toBe(404);
  });

  it('takes the invitation out of the news when the mode or its owner goes, and leaves other people’s alone', async () => {
    const host = await h.signUp({ email: 'mina@example.com', name: 'Mina' });
    const titles = async () => (await friend.api('GET', '/notifications')).body.notifications.map((n) => n.data.title);
    const { people: [person] } = (await host.api('POST', '/modes/Study/share/people', { email: 'ravi@example.com' })).body;
    await host.api('POST', '/modes/Work/share/people', { email: 'ravi@example.com' });
    const plan = (await host.api('POST', '/pages', { title: 'Mina’s plan', mode: 'Projects' })).body.page;
    await host.api('POST', `/pages/${plan.id}/share/people`, { email: 'ravi@example.com' });
    expect(await titles()).toEqual(expect.arrayContaining(['Study', 'Work', 'Mina’s plan']));
    // Somebody else’s invitation can’t be named through a mode of one’s own.
    expect((await stranger.api('DELETE', `/modes/Study/share/people/${person.id}`)).body.people).toEqual([]);
    expect(await titles()).toContain('Study');
    await host.api('DELETE', '/modes/Study');
    expect(await titles()).not.toContain('Study');
    expect(await titles()).toContain('Work');
    expect((await host.api('DELETE', '', { confirm: 'Mina\'s workspace' })).status).toBe(200);
    expect(await titles()).not.toContain('Work');
    expect(await titles()).not.toContain('Mina’s plan');
  });
});
