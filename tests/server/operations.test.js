import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DESKTOP_ORIGINS } from '../../server/app.js';
import { block, startHarness } from '../support/harness.js';

let h, user, other;
beforeAll(async () => {
  h = await startHarness();
  [user, other] = await Promise.all([h.signUp(), h.signUp()]);
});
afterAll(() => h.close());

const send = (who, method, path, body, operation, again) =>
  h.call(who.token, method, `/api/workspace${path}`, body, { 'x-operation-id': operation, ...(again ? { 'x-operation-again': '1' } : {}) });
const deadlines = async (who = user) => (await who.api('GET', '/deadlines')).body.deadlines;

describe('a change sent more than once', () => {
  it('adds a deadline once, whether or not the first try was remembered', async () => {
    const [id, operation] = [randomUUID(), randomUUID()];
    const body = { id, title: 'Essay', due_date: '2027-02-01', mode: 'Personal' };
    expect((await send(user, 'POST', '/deadlines', body, operation)).body.deadline.id).toBe(id);
    expect((await send(user, 'POST', '/deadlines', body, operation, true)).body).toMatchObject({ ok: true, repeated: true });
    expect((await user.api('POST', '/deadlines', body)).body.deadline.id).toBe(id);
    expect((await deadlines()).filter((d) => d.title === 'Essay')).toHaveLength(1);
  });

  it('does not undo what happened after the first try', async () => {
    const page = (await user.api('POST', '/pages', { title: 'List', initialBlocks: [block('Buy milk', 'checklist', { checked: false })] })).body.page;
    const task = (await user.api('GET', '/tasks')).body.tasks.find((t) => t.page_id === page.id);
    const operation = randomUUID();
    await send(user, 'PATCH', `/tasks/${task.id}`, { checked: true }, operation);
    await user.api('PATCH', `/tasks/${task.id}`, { checked: false });
    expect((await send(user, 'PATCH', `/tasks/${task.id}`, { checked: true }, operation, true)).body.repeated).toBe(true);
    expect((await user.api('GET', '/tasks')).body.tasks.find((t) => t.id === task.id).properties.checked).toBe(false);
  });

  it('is tried again when the first try failed', async () => {
    const operation = randomUUID();
    const id = randomUUID();
    expect((await send(user, 'POST', '/deadlines', { id, title: '', due_date: '2027-02-01' }, operation)).status).toBe(400);
    expect((await send(user, 'POST', '/deadlines', { id, title: 'Now named', due_date: '2027-02-01' }, operation, true)).status).toBe(201);
  });

  it('keeps each person’s changes apart', async () => {
    const [id, operation] = [randomUUID(), randomUUID()];
    await send(user, 'POST', '/deadlines', { id, title: 'Mine', due_date: '2027-02-01' }, operation);
    const theirs = await send(other, 'POST', '/deadlines', { id: randomUUID(), title: 'Theirs', due_date: '2027-02-01' }, operation, true);
    expect(theirs.body).toMatchObject({ deadline: { title: 'Theirs' } });
    // An id someone else already uses gives nothing away.
    expect((await other.api('POST', '/deadlines', { id, title: 'Guess', due_date: '2027-02-01' })).status).toBe(404);
    expect((await deadlines()).find((d) => d.id === id).title).toBe('Mine');
  });
});

describe('a change made from an older copy', () => {
  it('is refused when the same part of a deadline is newer', async () => {
    const d = (await user.api('POST', '/deadlines', { title: 'Draft', due_date: '2027-03-01', mode: 'Personal' })).body.deadline;
    await user.api('PATCH', `/deadlines/${d.id}`, { title: 'Newer' });
    const late = await user.api('PATCH', `/deadlines/${d.id}`, { title: 'Older', base: { title: 'Draft' } });
    expect(late).toMatchObject({ status: 409, body: { code: 'changed_elsewhere', current: { title: 'Newer' } } });
    // Another part of it does not get in the way, and neither does a change that already arrived.
    expect((await user.api('PATCH', `/deadlines/${d.id}`, { status: 'completed', base: { status: 'pending' } })).status).toBe(200);
    expect((await user.api('PATCH', `/deadlines/${d.id}`, { title: 'Newer', base: { title: 'Draft' } })).status).toBe(200);
    expect((await user.api('DELETE', `/deadlines/${d.id}`, { base: { title: 'Draft' } })).status).toBe(409);
    expect((await user.api('DELETE', `/deadlines/${d.id}`, { base: { title: 'Newer', due_date: '2027-03-01' } })).status).toBe(200);
  });

  it('is refused when a page has another name now', async () => {
    const { page } = (await user.api('POST', '/pages', { title: 'Tides' })).body;
    await user.api('PATCH', `/pages/${page.id}`, { title: 'Tides and moons' });
    expect((await user.api('PATCH', `/pages/${page.id}`, { title: 'Sea', base: { title: 'Tides' } })).body.current).toEqual({ title: 'Tides and moons' });
    expect((await user.api('PATCH', `/pages/${page.id}`, { icon: '🌊', base: { icon: page.icon } })).status).toBe(200);
  });
});

describe('the desktop app', () => {
  it('may call the API from its own origin, and only from there', async () => {
    const ask = (origin) => fetch(`${h.base}/api/workspace/pages`, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'PATCH', 'access-control-request-headers': 'authorization,x-operation-id' } });
    for (const origin of DESKTOP_ORIGINS) {
      const res = await ask(origin);
      expect(res.status).toBe(204);
      expect(res.headers.get('access-control-allow-origin')).toBe(origin);
      expect(res.headers.get('access-control-allow-headers')).toMatch(/x-operation-id/i);
      expect(res.headers.has('access-control-allow-credentials')).toBe(false);
    }
    for (const origin of ['https://evil.example', 'https://tauri.localhost.evil.example', 'http://localhost:5173', 'null']) {
      expect((await ask(origin)).headers.has('access-control-allow-origin')).toBe(false);
    }
    const answer = await h.call(user.token, 'GET', '/api/workspace/pages', undefined, { origin: DESKTOP_ORIGINS[0] });
    expect(answer.headers.get('access-control-allow-origin')).toBe(DESKTOP_ORIGINS[0]);
    expect(answer.headers.get('vary')).toMatch(/Origin/);
    // The origin alone opens nothing.
    expect((await h.call(null, 'GET', '/api/workspace/pages', undefined, { origin: DESKTOP_ORIGINS[0] })).status).toBe(401);
  });
});
