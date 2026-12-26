import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { block, startHarness } from '../support/harness.js';
import { createScheduler } from '../../server/services/scheduler.js';
import { DatabaseUnavailableError } from '../../server/lib/db.js';
import { nextOccurrence, parseSchedule } from '../../server/lib/schedule.js';

let h, user, other, outage;
const quiet = { info() {}, warn() {}, error() {} };
beforeAll(async () => {
  h = await startHarness();
  user = await h.signUp();
  other = await h.signUp();
});
afterAll(() => h.close());
beforeEach(async () => {
  outage = null;
  h.clock.now = null;
  await h.pg.exec('DELETE FROM public.workspace_recipes');
});

const everyDay = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const deadlineStep = (title) => ({ action_id: 'task:create-deadline', params: { title, due_date: 'today' } });
const scheduled = (extra = {}) => ({
  name: 'Daily', trigger_type: 'scheduled', trigger_config: { schedule_time: '09:00', days: everyDay }, actions: [deadlineStep(`made ${crypto.randomUUID()}`)], ...extra,
});
const create = async (body, who = user) => {
  const res = await who.api('POST', '/recipes', body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.recipe;
};
const runsOf = async (recipe, who = user) => (await who.api('GET', `/recipes/${recipe.id}/runs`)).body.runs;
const deadlineTitles = async () => (await user.api('GET', '/deadlines')).body.deadlines.map((d) => d.title);
const makeDue = (recipe, ago = '1 second') => h.pg.query(`UPDATE public.workspace_recipes SET next_run_at = NOW() - $2::interval WHERE id = $1`, [recipe.id, ago]);
const flakyDb = {
  query: (text, params) => (outage?.(text) ? Promise.reject(new DatabaseUnavailableError()) : h.db.query(text, params)),
  transaction: (s) => h.db.transaction(s),
};
const scheduler = (options = {}) => createScheduler({ db: flakyDb, logger: quiet, ...options });

describe('schedules', () => {
  const at = (iso, tz, time = '09:00', days = everyDay) => nextOccurrence(parseSchedule({ schedule_time: time, days }), tz, new Date(iso)).toISOString();

  it('uses the time zone of the user', () => {
    expect(at('2026-03-10T00:00:00Z', 'Asia/Kolkata')).toBe('2026-03-10T03:30:00.000Z');
    expect(at('2026-03-10T04:00:00Z', 'Asia/Kolkata')).toBe('2026-03-11T03:30:00.000Z');
    expect(at('2026-03-10T00:00:00Z', 'America/New_York')).toBe('2026-03-10T13:00:00.000Z');
  });

  it('handles clock changes', () => {
    // 02:30 does not exist on 8 March 2026 in New York.
    expect(at('2026-03-08T05:00:00Z', 'America/New_York', '02:30')).toBe('2026-03-08T07:30:00.000Z');
    // 01:30 happens twice on 1 November 2026; it runs once.
    const first = at('2026-11-01T04:00:00Z', 'America/New_York', '01:30');
    expect(first).toBe('2026-11-01T05:30:00.000Z');
    expect(at(first, 'America/New_York', '01:30')).toBe('2026-11-02T06:30:00.000Z');
  });

  it('respects the chosen days', () => {
    expect(at('2026-03-10T00:00:00Z', 'UTC', '09:00', ['Mon'])).toBe('2026-03-16T09:00:00.000Z');
  });

  it.each([
    [{}], [{ schedule_time: '9:00', days: ['Mon'] }], [{ schedule_time: '24:00', days: ['Mon'] }], [{ schedule_time: '09:00', days: [] }], [{ schedule_time: '09:00', days: ['Someday'] }],
  ])('rejects %j', async (trigger_config) => {
    expect((await user.api('POST', '/recipes', scheduled({ trigger_config }))).status).toBe(400);
  });
});

describe('scheduled runs', () => {
  it('runs a due recipe once, records it and plans the next run', async () => {
    const recipe = await create(scheduled());
    expect(new Date(recipe.next_run_at).getTime()).toBeGreaterThan(Date.now());
    await makeDue(recipe);
    expect(await scheduler().tick()).toBe(1);
    expect(await scheduler().tick()).toBe(0);
    const runs = await runsOf(recipe);
    expect(runs).toMatchObject([{ status: 'success', trigger_type: 'scheduled' }]);
    expect((await deadlineTitles()).filter((t) => t === recipe.actions[0].params.title)).toHaveLength(1);
    const { rows } = await h.pg.query('SELECT next_run_at > NOW() AS future FROM public.workspace_recipes WHERE id = $1', [recipe.id]);
    expect(rows[0].future).toBe(true);
  });

  it('runs once even with several servers', async () => {
    const recipe = await create(scheduled());
    await makeDue(recipe);
    const started = await Promise.all(Array.from({ length: 5 }, () => scheduler().tick()));
    expect(started.reduce((a, b) => a + b)).toBe(1);
    expect(await runsOf(recipe)).toHaveLength(1);
  });

  it('runs by itself on a real clock, and survives a restart', async () => {
    const recipe = await create(scheduled());
    const first = scheduler();
    first.start();
    await first.stop(); // the process goes away before the recipe is due
    await h.pg.query(`UPDATE public.workspace_recipes SET next_run_at = NOW() + INTERVAL '1500 milliseconds' WHERE id = $1`, [recipe.id]);
    const second = scheduler();
    second.start();
    expect(await runsOf(recipe)).toHaveLength(0);
    await expect.poll(() => runsOf(recipe).then((r) => r[0]?.status), { timeout: 8000, interval: 200 }).toBe('success');
    await second.stop();
  });

  it('catches up after a short outage and records, but does not run, one missed long ago', async () => {
    const late = await create(scheduled());
    const missed = await create(scheduled());
    await makeDue(late, '3 hours');
    await makeDue(missed, '3 days');
    await scheduler().tick();
    expect((await runsOf(late))[0].status).toBe('success');
    expect((await runsOf(missed))[0]).toMatchObject({ status: 'stopped', error_message: expect.stringContaining('Missed') });
    expect(await deadlineTitles()).not.toContain(missed.actions[0].params.title);
  });

  it('ignores recipes that are off, and does not run them when turned back on', async () => {
    const recipe = await create(scheduled());
    await makeDue(recipe);
    await user.api('PATCH', `/recipes/${recipe.id}`, { enabled: false });
    expect(await scheduler().tick()).toBe(0);
    const on = (await user.api('PATCH', `/recipes/${recipe.id}`, { enabled: true })).body.recipe;
    expect(new Date(on.next_run_at).getTime()).toBeGreaterThan(Date.now());
    expect(await scheduler().tick()).toBe(0);
  });

  it('retries after a temporary failure without repeating finished steps', async () => {
    const recipe = await create(scheduled({ actions: [deadlineStep('retry-a'), deadlineStep('retry-b')] }));
    await makeDue(recipe);
    let inserts = 0;
    outage = (text) => /INSERT INTO public.workspace_deadlines/.test(text) && ++inserts === 2;
    await scheduler().tick();
    let [run] = await runsOf(recipe);
    expect(run).toMatchObject({ status: 'failed', attempt: 1 });
    expect(run.retry_at).toBeTruthy();
    outage = null;
    await h.pg.query('UPDATE public.workspace_recipe_runs SET retry_at = NOW() WHERE id = $1', [run.id]);
    await scheduler().tick();
    [run] = await runsOf(recipe);
    expect(run).toMatchObject({ status: 'success', attempt: 2 });
    expect((await deadlineTitles()).filter((t) => t.startsWith('retry-')).sort()).toEqual(['retry-a', 'retry-b']);
  });

  it('gives up after three attempts', async () => {
    const recipe = await create(scheduled());
    await makeDue(recipe);
    outage = (text) => /INSERT INTO public.workspace_deadlines/.test(text);
    for (let i = 0; i < 4; i++) {
      await scheduler().tick();
      await h.pg.query('UPDATE public.workspace_recipe_runs SET retry_at = NOW() WHERE retry_at IS NOT NULL');
    }
    const [run] = await runsOf(recipe);
    expect(run).toMatchObject({ status: 'failed', attempt: 3, retry_at: null });
  });

  it('resumes a run whose server crashed', async () => {
    const recipe = await create(scheduled());
    await h.pg.query(
      `INSERT INTO public.workspace_recipe_runs (recipe_id, workspace_id, user_id, status, trigger_type, started_at, heartbeat_at)
       VALUES ($1, $2, $3, 'running', 'scheduled', NOW() - INTERVAL '10 minutes', NOW() - INTERVAL '10 minutes')`,
      [recipe.id, recipe.workspace_id, user.id]
    );
    await scheduler().tick();
    expect((await runsOf(recipe))[0]).toMatchObject({ status: 'success', attempt: 2 });
  });

  it('moves with the user when their time zone changes', async () => {
    const recipe = await create(scheduled({ trigger_config: { schedule_time: '09:00', days: everyDay } }));
    await user.api('PATCH', '', { timezone: 'America/New_York' });
    const [after] = (await user.api('GET', '/recipes')).body.recipes;
    await user.api('PATCH', '', { timezone: 'Asia/Kolkata' });
    expect(new Date(recipe.next_run_at).getUTCHours()).toBe(3);
    expect([13, 14]).toContain(new Date(after.next_run_at).getUTCHours());
    expect((await user.api('PATCH', '', { timezone: 'Mars/Base' })).status).toBe(400);
  });
});

describe('manual runs', () => {
  it('performs every kind of step', async () => {
    const page = (await user.api('POST', '/pages', { title: 'Log', initialBlocks: [block('start')] })).body.page;
    const deadline = (await user.api('POST', '/deadlines', { title: 'finish', due_date: '2030-01-01' })).body.deadline;
    const recipe = await create({
      name: 'All', actions: [
        { action_id: 'page:create', params: { title: 'Notes {{date}}', initial_content: 'line 1\nline 2' } },
        { action_id: 'page:pin', params: { page_id: page.id } },
        deadlineStep('from recipe'),
        { action_id: 'task:add-checklist-item', params: { page_id: page.id, content: 'added' } },
        { action_id: 'task:toggle-status', params: { deadline_id: deadline.id, status: 'completed' } },
        { action_id: 'mode:switch', params: { target_mode: 'Study' } },
        { action_id: 'tool:open', params: { tool_id: 'tool:github' } },
      ],
    });
    const res = (await user.api('POST', `/recipes/${recipe.id}/run`)).body;
    expect(res.stepResults.map((s) => s.status)).toEqual(Array(7).fill('success'));
    const boot = (await user.api('GET', '/bootstrap')).body;
    const made = boot.pages.find((p) => /^Notes \d{4}-\d\d-\d\d$/.test(p.title));
    expect((await user.api('GET', `/pages/${made.id}/blocks`)).body.blocks.map((b) => b.content)).toEqual(['line 1', 'line 2']);
    expect(boot.pages.find((p) => p.id === page.id).pinned).toBe(true);
    expect((await user.api('GET', `/pages/${page.id}/blocks`)).body.blocks.at(-1)).toMatchObject({ type: 'checklist', content: 'added' });
    expect(boot.deadlines.find((d) => d.id === deadline.id).status).toBe('completed');
    expect(boot.settings.active_mode).toBe('Study');
    expect((await user.api('GET', '/analytics')).body.analytics.automations).toMatchObject({ successfulRuns: 1, successRate: 100 });
  });

  it('stops or continues after a failed step, as chosen', async () => {
    const bad = { action_id: 'page:pin', params: { page_id: crypto.randomUUID() } };
    const stop = await create({ name: 'stop', actions: [bad, deadlineStep('x')], failure_policy: 'stop' });
    const go = await create({ name: 'go', actions: [bad, deadlineStep('y')], failure_policy: 'continue' });
    expect((await user.api('POST', `/recipes/${stop.id}/run`)).body.stepResults.map((s) => s.status)).toEqual(['failed']);
    const res = (await user.api('POST', `/recipes/${go.id}/run`)).body;
    expect(res.stepResults.map((s) => s.status)).toEqual(['failed', 'success']);
    expect(res.success).toBe(false);
  });

  it('explains when a condition is not met', async () => {
    const recipe = await create({ name: 'c', actions: [deadlineStep('z')], conditions: [{ field: 'page_count', operator: 'gt', value: 500 }] });
    const res = (await user.api('POST', `/recipes/${recipe.id}/run`)).body;
    expect(res).toMatchObject({ success: false, stopped: true, message: expect.stringContaining('more than 500') });
  });

  it('refuses to run when switched off', async () => {
    const recipe = await create({ name: 'off', enabled: false, actions: [deadlineStep('z')] });
    expect((await user.api('POST', `/recipes/${recipe.id}/run`)).status).toBe(400);
  });

  it("a step cannot reach another user's page", async () => {
    const recipe = await create({ name: 'reach', actions: [{ action_id: 'task:add-checklist-item', params: { page_id: other.boot.pages[0].id, content: 'intruder' } }] });
    expect((await user.api('POST', `/recipes/${recipe.id}/run`)).body.success).toBe(false);
    expect(JSON.stringify((await other.api('GET', '/tasks')).body)).not.toContain('intruder');
  });

  it('duplicates as switched off', async () => {
    const recipe = await create(scheduled());
    expect((await user.api('POST', `/recipes/${recipe.id}/duplicate`)).body.recipe).toMatchObject({ enabled: false, next_run_at: null, name: 'Copy of Daily' });
  });

  it('validates steps, and limits active schedules', async () => {
    for (const actions of [[], [{ action_id: 'rm -rf' }], [{ action_id: '__proto__' }], [{ action_id: 'page:create', params: {} }]]) {
      expect((await user.api('POST', '/recipes', { name: 'x', actions })).status).toBe(400);
    }
    expect((await user.api('POST', '/recipes', scheduled({ actions: [{ action_id: 'tool:open', params: { tool_id: 'tool:github' } }] }))).status).toBe(400);
    for (let i = 0; i < 20; i++) await create(scheduled());
    expect((await user.api('POST', '/recipes', scheduled())).body.code).toBe('schedule_limit');
  });
});
