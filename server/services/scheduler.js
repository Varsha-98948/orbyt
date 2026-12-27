import { describeError } from '../lib/http.js';
import { createSender } from '../lib/outbound.js';
import { REMEMBER_DAYS } from '../lib/operations.js';
import { isTimeZone } from '../lib/dates.js';
import { executeRun, nextRunFor, recoverStaleRuns } from './recipes.js';
import { purgeExpiredTrash } from './pages.js';

const LATE_LIMIT_MS = 24 * 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/**
 * Runs scheduled recipes. The database holds the schedule, so restarts lose nothing, and each
 * occurrence is claimed with a single conditional update, so several instances can run safely.
 * The in-process timer is only a hint about when to look next. Sleeping until the next due time,
 * instead of polling, lets the database go idle.
 *
 * @param {object} options
 * @param {import('../lib/db.js').Db} options.db
 * @param {ReturnType<typeof import('../lib/http.js').createLogger>} options.logger
 * @param {() => Date} [options.now]
 * @param {ReturnType<typeof createSender>} [options.send] Posts to other websites.
 * @param {number} [options.maxSleepMs] Longest wait before looking again, for changes made by other instances.
 */
export function createScheduler({ db, logger, now = () => new Date(), send = createSender(), maxSleepMs = 30 * 60_000 }) {
  let timer = null;
  let running = null;
  let again = false;
  let stopped = true;
  let lastCleanup = 0;

  async function runOne(run, recipe) {
    const timezone = isTimeZone(recipe.timezone) ? recipe.timezone : 'UTC';
    try {
      const result = await executeRun(db, { run, recipe, timezone, now, send });
      logger.info('scheduled run finished', { runId: run.id, recipeId: recipe.id, status: result.status, attempt: run.attempt });
    } catch (err) {
      // The run keeps its "running" state and is recovered once its heartbeat goes stale.
      logger.error('scheduled run interrupted', { runId: run.id, recipeId: recipe.id, ...describeError(err) });
    }
  }

  /** Takes runs that wait for another try, and calls from other websites, one per recipe in the order they came. */
  async function resumeWaiting() {
    const runs = await db.query(
      `UPDATE public.workspace_recipe_runs
       SET status = 'running', attempt = CASE WHEN status = 'queued' THEN attempt ELSE attempt + 1 END, retry_at = NULL, finished_at = NULL, error_message = NULL, heartbeat_at = NOW()
       WHERE id IN (
         SELECT r.id FROM public.workspace_recipe_runs r
         WHERE (r.retry_at <= $1 OR r.status = 'queued') AND NOT EXISTS (
           SELECT 1 FROM public.workspace_recipe_runs a WHERE a.recipe_id = r.recipe_id AND a.status = 'running')
           AND r.id = (SELECT f.id FROM public.workspace_recipe_runs f WHERE f.recipe_id = r.recipe_id AND (f.retry_at <= $1 OR f.status = 'queued')
                       ORDER BY f.created_at, f.id LIMIT 1)
         LIMIT 10 FOR UPDATE SKIP LOCKED)
       RETURNING *`,
      [now().toISOString()]
    );
    for (const run of runs) {
      const [recipe] = await db.query(
        `SELECT r.*, w.timezone FROM public.workspace_recipes r JOIN public.workspaces w ON w.id = r.workspace_id WHERE r.id = $1`,
        [run.recipe_id]
      );
      if (recipe) await runOne(run, recipe);
    }
    return runs.length;
  }

  async function runDue() {
    const due = await db.query(
      `SELECT r.*, r.next_run_at::text AS due_key, w.timezone
       FROM public.workspace_recipes r JOIN public.workspaces w ON w.id = r.workspace_id
       WHERE r.enabled AND r.trigger_type = 'scheduled' AND r.next_run_at <= $1
         AND NOT EXISTS (SELECT 1 FROM public.workspace_recipe_runs a WHERE a.recipe_id = r.id AND a.status = 'running')
       ORDER BY r.next_run_at LIMIT 20`,
      [now().toISOString()]
    );
    let claimed = 0;
    for (const recipe of due) {
      const timezone = isTimeZone(recipe.timezone) ? recipe.timezone : 'UTC';
      let next = null;
      try {
        next = nextRunFor(recipe, timezone, now());
      } catch (err) {
        logger.warn('recipe has an invalid schedule and was paused', { recipeId: recipe.id, ...describeError(err) });
        await db.query('UPDATE public.workspace_recipes SET next_run_at = NULL, enabled = FALSE WHERE id = $1', [recipe.id]);
        continue;
      }
      const missed = now().getTime() - new Date(recipe.due_key).getTime() > LATE_LIMIT_MS;
      const [run] = await db.query(
        `WITH claimed AS (
           UPDATE public.workspace_recipes SET next_run_at = $3
           WHERE id = $1 AND next_run_at = $2::timestamptz AND enabled AND trigger_type = 'scheduled'
           RETURNING id, workspace_id, user_id, mode
         )
         INSERT INTO public.workspace_recipe_runs
           (recipe_id, workspace_id, user_id, status, trigger_type, mode, started_at, heartbeat_at, finished_at, scheduled_for, error_message)
         SELECT id, workspace_id, user_id, $4, 'scheduled', mode, NOW(), CASE WHEN $4 = 'running' THEN NOW() END,
                CASE WHEN $4 <> 'running' THEN NOW() END, $2::timestamptz, $5
         FROM claimed ON CONFLICT DO NOTHING RETURNING *`,
        [
          recipe.id, recipe.due_key, next?.toISOString() ?? null, missed ? 'stopped' : 'running',
          missed ? 'Missed: Orbyt was not running at the scheduled time.' : null,
        ]
      );
      if (!run) continue; // Another instance took it.
      claimed++;
      if (!missed) await runOne(run, recipe);
    }
    return claimed;
  }

  async function nextWake() {
    const [row] = await db.query(
      `SELECT LEAST(
         (SELECT MIN(next_run_at) FROM public.workspace_recipes WHERE enabled AND trigger_type = 'scheduled'),
         (SELECT MIN(retry_at) FROM public.workspace_recipe_runs WHERE retry_at IS NOT NULL),
         (SELECT MIN(COALESCE(heartbeat_at, started_at)) + INTERVAL '130 seconds' FROM public.workspace_recipe_runs WHERE status = 'running')
       ) AS at`
    );
    return row?.at ? new Date(row.at) : null;
  }

  /** One full pass. Returns how many runs were started. */
  async function tick() {
    await recoverStaleRuns(db);
    let started = 0;
    for (let pass = 0; pass < 10; pass++) {
      const n = (await resumeWaiting()) + (await runDue());
      started += n;
      if (!n) break;
    }
    if (now().getTime() - lastCleanup > DAY_MS) {
      lastCleanup = now().getTime();
      const removed = await purgeExpiredTrash(db);
      await db.query(`DELETE FROM public.workspace_recipe_runs WHERE trigger_type = 'webhook' AND finished_at < NOW() - INTERVAL '30 days' AND retry_at IS NULL`);
      await db.query('DELETE FROM public.workspace_operations WHERE created_at < NOW() - make_interval(days => $1::int)', [REMEMBER_DAYS]);
      if (removed.length) logger.info('expired trash removed', { pages: removed.length });
    }
    return started;
  }

  async function loop() {
    clearTimeout(timer);
    let sleep = maxSleepMs;
    try {
      await tick();
      const at = await nextWake();
      if (at) sleep = Math.min(maxSleepMs, Math.max(1000, at.getTime() - now().getTime()));
    } catch (err) {
      sleep = 60_000;
      logger.error('scheduler pass failed', describeError(err));
    }
    if (stopped) return;
    timer = setTimeout(wake, sleep);
    timer.unref?.();
  }

  /** Looks for work now. Call after a schedule changes. */
  function wake() {
    if (stopped) return;
    if (running) {
      again = true;
      return;
    }
    running = loop().finally(() => {
      running = null;
      if (again) {
        again = false;
        wake();
      }
    });
  }

  return {
    tick,
    wake,
    start() {
      stopped = false;
      wake();
    },
    /** Stops scheduling and waits for the current run to finish. */
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await running;
    },
  };
}
