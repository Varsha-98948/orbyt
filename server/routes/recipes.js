import { HttpError, badRequest, notFound } from '../lib/http.js';
import { getWorkspace } from '../services/workspace.js';
import { requireModes } from '../services/modes.js';
import { newToken } from '../services/connections.js';
import { MAX_UNATTENDED_RECIPES, connectionsIn, executeRun, modesIn, nextRunFor, startManualRun, validateRecipe } from '../services/recipes.js';

export const RECIPES_QUERY = `
  SELECT r.*, CASE WHEN r.trigger_type = 'webhook' THEN h.token END AS hook_token, run.id AS last_run_id, run.status AS last_run_status, run.started_at AS last_run_started_at,
         run.finished_at AS last_run_finished_at, run.duration_ms AS last_run_duration_ms, run.error_message AS last_run_error
  FROM public.workspace_recipes r
  LEFT JOIN public.workspace_recipe_hooks h ON h.recipe_id = r.id
  LEFT JOIN LATERAL (
    SELECT * FROM public.workspace_recipe_runs x WHERE x.recipe_id = r.id ORDER BY x.started_at DESC LIMIT 1
  ) run ON TRUE
  WHERE r.user_id = $1 ORDER BY r.created_at DESC`;

const RUN_COLUMNS = `run.id, run.recipe_id, run.status, run.trigger_type, run.mode, run.started_at, run.finished_at, run.duration_ms,
  run.step_results, run.error_message, run.scheduled_for, run.attempt, run.retry_at, run.created_at, r.name AS recipe_name`;

async function requireRecipe(db, userId, id) {
  const [recipe] = await db.query('SELECT * FROM public.workspace_recipes WHERE id = $1 AND user_id = $2', [id, userId]);
  if (!recipe) throw notFound('Recipe');
  return recipe;
}

/** A step can only send to a website the user has connected. */
async function requireConnections(db, userId, recipe) {
  const wanted = connectionsIn(recipe);
  if (!wanted.length) return;
  const rows = await db.query('SELECT id FROM public.workspace_connections WHERE user_id = $1 AND id = ANY($2::uuid[])', [userId, wanted]);
  if (wanted.some((id) => !rows.some((r) => r.id === id))) throw badRequest('That connection isn’t there any more. Choose another one.', 'unknown_connection');
}

/** Gives a recipe that other websites start its private address. */
async function withHook(db, recipe) {
  if (recipe.trigger_type !== 'webhook') return recipe;
  const [{ token }] = await db.query(
    `INSERT INTO public.workspace_recipe_hooks (recipe_id, token) VALUES ($1, $2)
     ON CONFLICT (recipe_id) DO UPDATE SET token = public.workspace_recipe_hooks.token RETURNING token`,
    [recipe.id, newToken()]
  );
  return { ...recipe, hook_token: token };
}

async function checkLimit(db, userId, recipe, exceptId = null) {
  if (!recipe.enabled || recipe.trigger_type === 'manual') return;
  const [{ n }] = await db.query(
    `SELECT COUNT(*)::int AS n FROM public.workspace_recipes
     WHERE user_id = $1 AND enabled AND trigger_type = $3 AND ($2::uuid IS NULL OR id <> $2::uuid)`,
    [userId, exceptId, recipe.trigger_type]
  );
  if (n >= MAX_UNATTENDED_RECIPES) throw new HttpError(400, 'schedule_limit', `You can have up to ${MAX_UNATTENDED_RECIPES} active recipes that ${recipe.trigger_type === 'scheduled' ? 'run on a schedule' : 'are started by other websites'}.`);
}

/** Recalculates every upcoming run after the user's time zone changes. */
export async function rescheduleAll(db, userId, timezone) {
  const recipes = await db.query(`SELECT * FROM public.workspace_recipes WHERE user_id = $1 AND enabled AND trigger_type = 'scheduled'`, [userId]);
  if (!recipes.length) return;
  await db.transaction(
    recipes.map((r) => ({
      text: 'UPDATE public.workspace_recipes SET next_run_at = $2 WHERE id = $1',
      params: [r.id, nextRunFor(r, timezone)?.toISOString() ?? null],
    }))
  );
}

export function recipeRoutes(router) {
  router.add('GET', '/api/workspace/recipes', async ({ db, user }) => ({ recipes: await db.query(RECIPES_QUERY, [user.id]) }));

  const insert = async ({ db, user, scheduler, now }, recipe) => {
    const ws = await getWorkspace(db, user.id);
    await checkLimit(db, user.id, recipe);
    const [row] = await db.query(
      `INSERT INTO public.workspace_recipes
         (workspace_id, user_id, name, description, mode, enabled, trigger_type, trigger_config, conditions, actions, failure_policy, next_run_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11, $12) RETURNING *`,
      [
        ws.id, user.id, recipe.name, recipe.description, recipe.mode, recipe.enabled, recipe.trigger_type, JSON.stringify(recipe.trigger_config),
        JSON.stringify(recipe.conditions), JSON.stringify(recipe.actions), recipe.failure_policy, nextRunFor(recipe, ws.timezone, now())?.toISOString() ?? null,
      ]
    );
    scheduler?.wake();
    return { status: 201, recipe: await withHook(db, row) };
  };

  router.add('POST', '/api/workspace/recipes', async (ctx) => {
    const recipe = validateRecipe(await ctx.body());
    await requireModes(ctx.db, ctx.user.id, modesIn(recipe));
    await requireConnections(ctx.db, ctx.user.id, recipe);
    return insert(ctx, recipe);
  });

  router.add('POST', '/api/workspace/recipes/:id/duplicate', async (ctx) => {
    const original = await requireRecipe(ctx.db, ctx.user.id, ctx.params.id);
    // Starts off, so a copied schedule does not run before it has been reviewed.
    return insert(ctx, { ...original, name: `Copy of ${original.name}`.slice(0, 100), description: original.description ?? '', enabled: false });
  });

  router.add('PATCH', '/api/workspace/recipes/:id', async ({ db, user, params, body, scheduler, now }) => {
    const b = await body();
    const current = await requireRecipe(db, user.id, params.id);
    const keys = Object.keys(b);
    // Switching a recipe off must always work, even if its steps no longer pass validation.
    const off = keys.length === 1 && b.enabled === false;
    const recipe = off ? { ...current, enabled: false } : validateRecipe({ ...current, ...b });
    if (!off) {
      await requireModes(db, user.id, modesIn(recipe));
      await requireConnections(db, user.id, recipe);
    }
    await checkLimit(db, user.id, recipe, current.id);
    const { timezone } = await getWorkspace(db, user.id);
    const [row] = await db.query(
      `UPDATE public.workspace_recipes SET name = $3, description = $4, mode = $5, enabled = $6, trigger_type = $7, trigger_config = $8::jsonb,
         conditions = $9::jsonb, actions = $10::jsonb, failure_policy = $11, next_run_at = $12, updated_at = NOW()
       WHERE id = $1 AND user_id = $2 RETURNING *`,
      [
        params.id, user.id, recipe.name, recipe.description ?? '', recipe.mode, recipe.enabled, recipe.trigger_type, JSON.stringify(recipe.trigger_config),
        JSON.stringify(recipe.conditions), JSON.stringify(recipe.actions), recipe.failure_policy, nextRunFor(recipe, timezone, now())?.toISOString() ?? null,
      ]
    );
    if (!row) throw notFound('Recipe');
    if (!recipe.enabled) await db.query('UPDATE public.workspace_recipe_runs SET retry_at = NULL WHERE recipe_id = $1 AND retry_at IS NOT NULL', [params.id]);
    if (!recipe.enabled || recipe.trigger_type !== 'webhook') {
      await db.query(
        `UPDATE public.workspace_recipe_runs SET status = 'stopped', finished_at = NOW(), error_message = 'Turned off before it could run.' WHERE recipe_id = $1 AND status = 'queued'`,
        [params.id]
      );
    }
    scheduler?.wake();
    return { recipe: await withHook(db, row) };
  });

  // A new address, for when the old one has got into the wrong hands.
  router.add('POST', '/api/workspace/recipes/:id/hook', async ({ db, user, params }) => {
    const recipe = await requireRecipe(db, user.id, params.id);
    if (recipe.trigger_type !== 'webhook') throw badRequest('This recipe isn’t started by another website.');
    const [{ token }] = await db.query(
      'INSERT INTO public.workspace_recipe_hooks (recipe_id, token) VALUES ($1, $2) ON CONFLICT (recipe_id) DO UPDATE SET token = EXCLUDED.token RETURNING token',
      [recipe.id, newToken()]
    );
    return { hook_token: token };
  });

  router.add('DELETE', '/api/workspace/recipes/:id', async ({ db, user, params }) => {
    const rows = await db.query('DELETE FROM public.workspace_recipes WHERE id = $1 AND user_id = $2 RETURNING id', [params.id, user.id]);
    if (!rows.length) throw notFound('Recipe');
    return { deletedId: params.id };
  });

  router.add('POST', '/api/workspace/recipes/:id/run', async ({ db, user, params, now, send, scheduler }) => {
    const recipe = await requireRecipe(db, user.id, params.id);
    if (!recipe.enabled) throw new HttpError(400, 'recipe_disabled', 'Turn this recipe on before running it.');
    const { timezone } = await getWorkspace(db, user.id);
    const run = await executeRun(db, { run: await startManualRun(db, recipe), recipe, timezone, now, send });
    // Calls that arrived meanwhile were waiting for this run.
    if (recipe.trigger_type === 'webhook') scheduler?.wake();
    return {
      run, success: run.status === 'success', stopped: run.status === 'stopped', message: run.error_message ?? undefined, stepResults: run.step_results,
    };
  });

  router.add('GET', '/api/workspace/recipes/:id/runs', async ({ db, user, params }) => {
    await requireRecipe(db, user.id, params.id);
    return {
      runs: await db.query(
        `SELECT ${RUN_COLUMNS} FROM public.workspace_recipe_runs run JOIN public.workspace_recipes r ON r.id = run.recipe_id
         WHERE run.recipe_id = $1 AND run.user_id = $2 ORDER BY run.started_at DESC LIMIT 50`,
        [params.id, user.id]
      ),
    };
  });

  router.add('GET', '/api/workspace/recipe-runs', async ({ db, user }) => ({
    runs: await db.query(
      `SELECT ${RUN_COLUMNS} FROM public.workspace_recipe_runs run JOIN public.workspace_recipes r ON r.id = run.recipe_id
       WHERE run.user_id = $1 ORDER BY run.started_at DESC LIMIT 50`,
      [user.id]
    ),
  }));
}
