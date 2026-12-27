import { createHash } from 'node:crypto';
import { DatabaseUnavailableError } from '../lib/db.js';
import { HttpError, badRequest, isUuid } from '../lib/http.js';
import { WEEKDAYS, addDays, isDate, todayIn, weekdayOf } from '../lib/dates.js';
import { nextOccurrence, parseSchedule } from '../lib/schedule.js';
import { blocks as validBlocks, icon, isPlainObject, mode, oneOf, optionalText, text } from '../lib/validate.js';
import { modeOrHome } from './modes.js';
import { createPage, editBlocks } from './pages.js';
import { deliver } from './connections.js';
import { notify } from './notifications.js';
import { DeliveryError, TemporaryError } from '../lib/outbound.js';

export const EXTERNAL_TOOLS = ['tool:github', 'tool:neon-console', 'tool:google-calendar', 'tool:documentation'];
/** For each way of starting without a person. */
export const MAX_UNATTENDED_RECIPES = 20;
const MAX_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [60_000, 5 * 60_000];
/** A run that has not reported progress for this long was interrupted. */
export const STALE_RUN = `INTERVAL '2 minutes'`;

/** A step that cannot succeed by trying again. */
class StepError extends Error {}

/** Same run and step always give the same id, so repeating a step cannot create a second item. */
function stepId(runId, index) {
  const hex = createHash('sha256').update(`${runId}:${index}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Puts today's date, the weekday, and whatever another website sent into a step's text. */
const fillTokens = (c, value) =>
  value.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (whole, raw) => {
    const name = raw.toLowerCase();
    if (name === 'date') return c.today;
    if (name === 'weekday') return WEEKDAYS[weekdayOf(c.today)];
    // A recipe that waits for a call has nothing to fill in when it is run by hand.
    if (!c.input) return c.recipe.trigger_type === 'webhook' ? '' : whole;
    return Object.hasOwn(c.input, name) ? String(c.input[name]) : '';
  });
const oneLine = (value, max, fallback) => value.replace(/\s+/g, ' ').trim().slice(0, max) || fallback;

/** Where a step puts what it makes. */
const targetMode = async (c, p) => (p.mode && p.mode !== c.recipe.mode ? await modeOrHome(c.db, c.userId, p.mode) : c.recipe.mode);

/** Every mode a recipe mentions. */
export const modesIn = (recipe) => [
  recipe.mode, ...recipe.actions.flatMap((a) => [a.params.mode, a.params.target_mode]),
  ...recipe.conditions.filter((c) => c.field === 'mode').map((c) => c.value),
];

/** Every website a recipe sends to. */
export const connectionsIn = (recipe) => [...new Set(recipe.actions.filter((a) => a.action_id === 'web:send').map((a) => a.params.connection_id))];

/** Turns "today", "+7d" and similar into a date in the user's time zone. */
export function resolveDueDate(value, today) {
  if (value === undefined || value === null || value === '' || value === 'today') return today;
  if (value === 'tomorrow') return addDays(today, 1);
  if (value === 'next_week') return addDays(today, 7);
  const offset = /^\+(\d{1,4})d$/.exec(value);
  if (offset) return addDays(today, Number(offset[1]));
  if (isDate(value)) return value;
  return null;
}

/**
 * Every action a recipe can take: `check` validates saved parameters, `run` performs the step.
 * @type {Record<string, { label: string, manualOnly?: boolean, check: (p: any) => object, run: (c: any, p: any) => Promise<object> }>}
 */
const ACTIONS = {
  'page:create': {
    label: 'Create page',
    check: (p) => ({
      title: text(p.title, 'Page title'),
      mode: mode(p.mode, null),
      icon: icon(p.icon),
      initial_content: optionalText(p.initial_content, 'Page content', 5000) ?? '',
      ...(p.parent_page_id ? { parent_page_id: requireId(p.parent_page_id, 'Parent page') } : {}),
    }),
    async run(c, p) {
      const lines = fillTokens(c, p.initial_content || '').split(/\r?\n/);
      let parentId = p.parent_page_id ?? null;
      if (parentId) {
        const found = await c.db.query('SELECT 1 FROM public.workspace_pages WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL', [parentId, c.userId]);
        if (!found.length) parentId = null;
      }
      const page = await createPage(c.db, {
        userId: c.userId, id: c.stepId, title: oneLine(fillTokens(c, p.title), 200, 'Untitled'), icon: icon(p.icon),
        mode: await targetMode(c, p), parentId,
        blocks: validBlocks(lines.map((content) => ({ type: 'paragraph', content }))),
      });
      return { message: `Created “${page.title}” in ${page.mode}`, pageId: page.id, title: page.title };
    },
  },
  'page:pin': {
    label: 'Pin page',
    check: (p) => ({ page_id: requireId(p.page_id, 'Page'), pinned: p.pinned !== false }),
    async run(c, p) {
      const pinned = p.pinned !== false;
      const [page] = await c.db.query(
        `UPDATE public.workspace_pages SET pinned = $3 WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL RETURNING id, title`,
        [p.page_id, c.userId, pinned]
      );
      if (!page) throw new StepError('The page to pin no longer exists.');
      return { message: `${pinned ? 'Pinned' : 'Unpinned'} “${page.title}”`, pageId: page.id };
    },
  },
  'task:create-deadline': {
    label: 'Create deadline',
    check: (p) => {
      const due = p.due_date ?? 'today';
      if (resolveDueDate(due, '2000-01-01') === null) throw badRequest('Choose a valid due date.');
      return { title: text(p.title, 'Deadline title'), due_date: due, mode: mode(p.mode, null) };
    },
    async run(c, p) {
      const due = resolveDueDate(p.due_date, c.today);
      if (!due) throw new StepError('The due date is not valid.');
      const title = oneLine(fillTokens(c, p.title), 200, 'Untitled');
      const target = await targetMode(c, p);
      await c.db.query(
        `INSERT INTO public.workspace_deadlines (id, workspace_id, user_id, title, due_date, mode, status)
         VALUES ($1, $2, $3, $4, $5::date, $6, 'pending') ON CONFLICT (id) DO NOTHING`,
        [c.stepId, c.recipe.workspace_id, c.userId, title, due, target]
      );
      return { message: `Created deadline “${title}” for ${due}`, deadlineId: c.stepId, dueDate: due };
    },
  },
  'task:add-checklist-item': {
    label: 'Add task to page',
    check: (p) => ({ page_id: requireId(p.page_id, 'Page'), content: text(p.content, 'Task', 500) }),
    async run(c, p) {
      const content = oneLine(fillTokens(c, p.content), 500, 'New task');
      await editBlocks(c.db, c.userId, p.page_id, (list) =>
        list.some((b) => b.id === c.stepId)
          ? null
          : [...list, { id: c.stepId, type: 'checklist', content, properties: { checked: false } }]
      );
      return { message: `Added task “${content}”`, blockId: c.stepId, pageId: p.page_id };
    },
  },
  'page:append': {
    label: 'Add text to page',
    check: (p) => ({ page_id: requireId(p.page_id, 'Page'), content: text(p.content, 'Text', 5000) }),
    async run(c, p) {
      const lines = fillTokens(c, p.content).split(/\r?\n/).slice(0, 200);
      await editBlocks(c.db, c.userId, p.page_id, (list) =>
        list.some((b) => b.id === c.stepId)
          ? null
          : [...list, ...lines.map((content, i) => ({ id: i ? null : c.stepId, type: 'paragraph', content, properties: {} }))]
      );
      return { message: `Added ${lines.length === 1 ? 'a line' : `${lines.length} lines`} to a page`, blockId: c.stepId, pageId: p.page_id };
    },
  },
  'web:send': {
    label: 'Send to a website',
    check: (p) => ({ connection_id: requireId(p.connection_id, 'Connection'), message: text(p.message, 'Message', 2000) }),
    async run(c, p) {
      const target = await deliver(c.db, c.send, c.userId, p.connection_id, {
        text: fillTokens(c, p.message).slice(0, 4000) || '(empty)', recipe: c.recipe.name, mode: c.recipe.mode, date: c.today,
      });
      return { message: `Sent a message to ${target.name}` };
    },
  },
  'task:toggle-status': {
    label: 'Update deadline',
    check: (p) => ({ deadline_id: requireId(p.deadline_id, 'Deadline'), status: oneOf(p.status ?? 'completed', ['pending', 'completed'], 'Status') }),
    async run(c, p) {
      const [d] = await c.db.query(
        `UPDATE public.workspace_deadlines SET status = $3, updated_at = NOW() WHERE id = $1 AND user_id = $2 RETURNING title, status`,
        [p.deadline_id, c.userId, p.status === 'pending' ? 'pending' : 'completed']
      );
      if (!d) throw new StepError('The deadline to update no longer exists.');
      return { message: `Marked “${d.title}” as ${d.status}`, deadlineId: p.deadline_id };
    },
  },
  'mode:switch': {
    label: 'Switch mode',
    check: (p) => ({ target_mode: mode(p.target_mode) }),
    async run(c, p) {
      const rows = await c.db.query(
        `UPDATE public.workspace_interface_settings SET active_mode = $2, updated_at = NOW()
         WHERE user_id = $1 AND EXISTS (SELECT 1 FROM public.workspace_modes WHERE user_id = $1 AND name = $2) RETURNING 1`,
        [c.userId, p.target_mode]
      );
      if (!rows.length) throw new StepError(`There is no mode called “${p.target_mode}” any more.`);
      return { message: `Switched to ${p.target_mode}`, activeMode: p.target_mode };
    },
  },
  'tool:open': {
    label: 'Open link',
    manualOnly: true,
    check: (p) => ({ tool_id: oneOf(p.tool_id, EXTERNAL_TOOLS, 'Tool') }),
    async run(c, p) {
      if (!EXTERNAL_TOOLS.includes(p.tool_id)) throw new StepError('That tool is not available.');
      return { message: 'Opened in your browser', toolId: p.tool_id, clientDispatch: 'open_external_tool' };
    },
  },
};

function requireId(value, label) {
  if (!isUuid(value)) throw badRequest(`${label}: choose one from the list.`);
  return value;
}

const CONDITION_FIELDS = ['always', 'mode', 'page_count', 'pending_deadlines', 'day_of_week'];

function checkConditions(raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw badRequest('Conditions are not valid.');
  if (raw.length > 5) throw badRequest('A recipe can have up to 5 conditions.');
  return raw.map((c) => {
    if (!isPlainObject(c)) throw badRequest('A condition is not valid.');
    oneOf(c.field, CONDITION_FIELDS, 'Condition');
    if (c.field === 'always') return { field: 'always', operator: 'is' };
    if (c.field === 'mode') return { field: 'mode', operator: 'equals', value: mode(c.value) };
    if (c.field === 'day_of_week') return { field: 'day_of_week', operator: 'equals', value: oneOf(c.value, WEEKDAYS, 'Day') };
    const n = Number(c.value ?? 0);
    if (!Number.isInteger(n) || n < 0 || n > 100_000) throw badRequest('A condition needs a whole number.');
    return { field: c.field, operator: c.operator === 'gte' ? 'gte' : 'gt', value: n };
  });
}

/** Validates a complete recipe definition. The same rules apply when creating and when editing. */
export function validateRecipe(raw) {
  const trigger = oneOf(raw.trigger_type ?? 'manual', ['manual', 'scheduled', 'webhook'], 'Trigger');
  const steps = raw.actions;
  if (!Array.isArray(steps) || !steps.length) throw badRequest('Add at least one step.');
  if (steps.length > 10) throw badRequest('A recipe can have up to 10 steps.');
  const actions = steps.map((s, i) => {
    const id = isPlainObject(s) ? s.action_id ?? s.id : null;
    const action = Object.hasOwn(ACTIONS, id ?? '') ? ACTIONS[id] : null;
    if (!action) throw badRequest(`Step ${i + 1}: this action is not available.`);
    if (trigger !== 'manual' && action.manualOnly) {
      throw badRequest(`Step ${i + 1}: “${action.label}” needs your browser, so it cannot run on its own.`);
    }
    try {
      const params = action.check(isPlainObject(s.params) ? s.params : {});
      return { action_id: id, params: dropNulls(params), ...(s.continue_on_error ? { continue_on_error: true } : {}) };
    } catch (err) {
      if (err instanceof HttpError) throw badRequest(`Step ${i + 1}: ${err.message}`);
      throw err;
    }
  });
  return {
    name: text(raw.name, 'Name', 100),
    description: optionalText(raw.description, 'Description', 500) ?? '',
    mode: mode(raw.mode, 'Personal'),
    enabled: raw.enabled !== false,
    trigger_type: trigger,
    trigger_config: trigger === 'scheduled' ? parseSchedule(raw.trigger_config) : {},
    conditions: checkConditions(raw.conditions),
    actions,
    failure_policy: oneOf(raw.failure_policy ?? 'stop', ['stop', 'continue'], 'When a step fails'),
  };
}

const dropNulls = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null));

/** When a recipe should next run on its own, or null. */
export function nextRunFor(recipe, tz, now = new Date()) {
  if (!recipe.enabled || recipe.trigger_type !== 'scheduled') return null;
  return nextOccurrence(parseSchedule(recipe.trigger_config), tz, now);
}

async function unmetCondition(db, recipe, today) {
  for (const c of Array.isArray(recipe.conditions) ? recipe.conditions : []) {
    if (!c?.field || c.field === 'always') continue;
    if (c.field === 'mode' && recipe.mode !== c.value) return `This recipe only runs in ${c.value}.`;
    if (c.field === 'day_of_week') {
      const day = WEEKDAYS[weekdayOf(today)];
      if (day.toLowerCase() !== String(c.value).toLowerCase()) return `Runs only on ${c.value}. Today is ${day}.`;
    }
    if (c.field === 'page_count' || c.field === 'pending_deadlines') {
      const [{ n }] = await db.query(
        c.field === 'page_count'
          ? 'SELECT COUNT(*)::int AS n FROM public.workspace_pages WHERE user_id = $1 AND mode = $2 AND deleted_at IS NULL'
          : `SELECT COUNT(*)::int AS n FROM public.workspace_deadlines WHERE user_id = $1 AND mode = $2 AND status = 'pending'`,
        [recipe.user_id, recipe.mode]
      );
      const need = Number.parseInt(c.value, 10) || 0;
      if (c.operator === 'gte' ? n < need : n <= need) {
        const what = c.field === 'page_count' ? 'pages' : 'open deadlines';
        return `Needs ${c.operator === 'gte' ? 'at least' : 'more than'} ${need} ${what} in ${recipe.mode}. There ${n === 1 ? 'is' : 'are'} ${n}.`;
      }
    }
  }
  return null;
}

/** Marks runs that stopped reporting progress as failed. Those nobody is waiting for are queued to resume. */
export const recoverStaleRuns = (db, recipeId = null) =>
  db.query(
    `UPDATE public.workspace_recipe_runs
     SET status = 'failed', finished_at = NOW(), error_message = 'Interrupted before it finished.',
         retry_at = CASE WHEN trigger_type <> 'manual' AND attempt < ${MAX_ATTEMPTS} THEN NOW() END
     WHERE status = 'running' AND COALESCE(heartbeat_at, started_at) < NOW() - ${STALE_RUN}
       AND ($1::uuid IS NULL OR recipe_id = $1::uuid)
     RETURNING id`,
    [recipeId]
  );

/** Starts a run the user asked for. Only one run per recipe can be active; the database enforces it. */
export async function startManualRun(db, recipe) {
  await recoverStaleRuns(db, recipe.id);
  const rows = await db.query(
    `INSERT INTO public.workspace_recipe_runs (recipe_id, workspace_id, user_id, status, trigger_type, mode, started_at, heartbeat_at)
     VALUES ($1, $2, $3, 'running', 'manual', $4, NOW(), NOW()) ON CONFLICT DO NOTHING RETURNING *`,
    [recipe.id, recipe.workspace_id, recipe.user_id, recipe.mode]
  );
  if (!rows.length) throw new HttpError(409, 'already_running', 'This recipe is already running.');
  return rows[0];
}

/**
 * Performs a run's steps in order, recording progress after each one. A resumed run skips the
 * steps that already succeeded.
 *
 * @param {import('../lib/db.js').Db} db
 * @param {{ run: any, recipe: any, timezone: string, now?: () => Date, send?: (url: string, body: object) => Promise<void> }} input
 */
export async function executeRun(db, { run, recipe, timezone, now = () => new Date(), send }) {
  const startedAt = now().getTime();
  const today = todayIn(timezone, now());
  const unattended = run.trigger_type !== 'manual';
  const done = (Array.isArray(run.step_results) ? run.step_results : []).filter((s) => s.status !== 'failed');
  const results = [...done];

  const finish = async (status, message, retryAt = null) => {
    const [row] = await db.query(
      `UPDATE public.workspace_recipe_runs
       SET status = $2, error_message = $3, step_results = $4::jsonb, finished_at = NOW(),
           duration_ms = duration_ms + $5, heartbeat_at = NULL, retry_at = $6
       WHERE id = $1 RETURNING *`,
      [run.id, status, message, JSON.stringify(results), Math.max(0, now().getTime() - startedAt), retryAt]
    );
    // Nobody was watching, so say it. Once a day is enough for a recipe that keeps failing.
    if (status === 'failed' && !retryAt && unattended) {
      await notify(db, recipe.user_id, 'run_failed', { recipe_id: recipe.id, name: recipe.name, message }, `failed:${recipe.id}:${today}`);
    }
    return row;
  };

  if (!done.length) {
    const unmet = await unmetCondition(db, recipe, today);
    if (unmet) return finish('stopped', unmet);
  }

  const steps = Array.isArray(recipe.actions) ? recipe.actions : [];
  let failure = null;
  for (let i = done.length; i < steps.length; i++) {
    const step = steps[i];
    const id = step?.action_id ?? step?.id;
    const t0 = now().getTime();
    const record = (fields) => results.push({ stepIndex: i + 1, actionId: id, durationMs: Math.max(0, now().getTime() - t0), ...fields });
    try {
      const action = Object.hasOwn(ACTIONS, id ?? '') ? ACTIONS[id] : null;
      if (!action) throw new StepError('This action is no longer available.');
      if (unattended && action.manualOnly) {
        record({ status: 'skipped', message: 'Skipped: this step needs your browser.' });
      } else {
        const params = isPlainObject(step.params) ? step.params : {};
        const result = await action.run({ db, send, userId: recipe.user_id, recipe, today, input: run.input, stepId: stepId(run.id, i) }, params);
        record({ status: 'success', result });
      }
    } catch (err) {
      const away = err instanceof TemporaryError;
      const transient = err instanceof DatabaseUnavailableError || away;
      if (transient && unattended) {
        const canRetry = run.attempt < MAX_ATTEMPTS;
        const what = away ? err.message : 'Orbyt was temporarily unavailable.';
        record({ status: 'failed', error: what });
        return finish(
          'failed',
          `${what} ${canRetry ? 'Orbyt will try again.' : 'Orbyt stopped trying.'}`,
          canRetry ? new Date(now().getTime() + RETRY_DELAYS_MS[run.attempt - 1]).toISOString() : null
        );
      }
      if (transient && !away) throw err;
      const message = away || err instanceof StepError || err instanceof HttpError || err instanceof DeliveryError ? err.message : 'This step could not be completed.';
      record({ status: 'failed', error: message });
      failure ??= `Step ${i + 1} failed: ${message}`;
      if (!step?.continue_on_error && recipe.failure_policy !== 'continue') break;
    }
    await db.query(
      `UPDATE public.workspace_recipe_runs SET step_results = $2::jsonb, heartbeat_at = NOW() WHERE id = $1`,
      [run.id, JSON.stringify(results)]
    );
  }
  return finish(failure ? 'failed' : 'success', failure);
}

