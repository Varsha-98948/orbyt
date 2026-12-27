import { badRequest, notFound } from '../lib/http.js';
import { isTimeZone } from '../lib/dates.js';
import { isPlainObject, mode, optionalText, text } from '../lib/validate.js';
import {
  DEFAULT_WIDGETS, INTERFACE_COLUMNS, SIDEBAR_SECTIONS, cleanDashboard, cleanSidebar, presentInterface, readInterface, undoInterface, updateInterface,
} from '../services/interface.js';
import { collectNotifications } from '../services/notifications.js';
import { MODES_QUERY, requireModes } from '../services/modes.js';
import { IS_SHARED, MODES_WITH_ME, SHARED_WITH_ME } from '../services/sharing.js';
import { PAGE_COLUMNS } from '../services/pages.js';
import { WORKSPACE_COLUMNS, ensureWorkspace, getWorkspace } from '../services/workspace.js';
import { DEADLINE_COLUMNS, TASKS_QUERY } from './items.js';
import { RECIPES_QUERY, rescheduleAll } from './recipes.js';

export function workspaceRoutes(router, holidays) {
  // Everything the app needs to start, after making sure the workspace exists.
  router.add('GET', '/api/workspace/bootstrap', async ({ db, user, query, now }) => {
    let [workspace] = await db.query(
      `SELECT ${WORKSPACE_COLUMNS}, EXISTS (SELECT 1 FROM public.workspace_interface_settings i WHERE i.user_id = $1) AS complete
       FROM public.workspaces WHERE user_id = $1`,
      [user.id]
    );
    const created = !workspace;
    if (!workspace?.complete || !workspace.timezone) workspace = await ensureWorkspace(db, user, query.get('tz'));
    delete workspace.complete;

    const batch = await db.transaction([
      { text: `SELECT ${INTERFACE_COLUMNS} FROM public.workspace_interface_settings WHERE user_id = $1`, params: [user.id] },
      { text: `SELECT ${PAGE_COLUMNS}, ${IS_SHARED} FROM public.workspace_pages WHERE user_id = $1 AND deleted_at IS NULL ORDER BY created_at, id`, params: [user.id] },
      { text: TASKS_QUERY, params: [user.id] },
      { text: `SELECT ${DEADLINE_COLUMNS} FROM public.workspace_deadlines WHERE user_id = $1 ORDER BY due_date, created_at`, params: [user.id] },
      { text: RECIPES_QUERY, params: [user.id] },
      { text: MODES_QUERY, params: [user.id] },
      { text: SHARED_WITH_ME, params: [user.id] },
      { text: MODES_WITH_ME, params: [user.id] },
      ...collectNotifications(user.id, workspace.timezone, now()),
    ]);
    const [[settings], pages, tasks, deadlines, recipes, modes, shared, sharedModes] = batch;
    return { user, workspace, created, settings: presentInterface(settings), modes, pages, tasks, deadlines, recipes, shared, sharedModes, notifications: batch.at(-1) };
  });

  router.add('GET', '/api/workspace', async ({ db, user, query }) => ({ workspace: await ensureWorkspace(db, user, query.get('tz')), user }));

  router.add('PATCH', '/api/workspace', async ({ db, user, body, scheduler }) => {
    const b = await body();
    const name = b.name === undefined ? null : text(b.name, 'Workspace name', 100);
    const description = optionalText(b.description, 'Description', 500) ?? null;
    if (b.timezone !== undefined && !isTimeZone(b.timezone)) throw badRequest('Choose a time zone from the list.');
    const [workspace] = await db.query(
      `UPDATE public.workspaces SET name = COALESCE($2, name), description = COALESCE($3, description),
         timezone = COALESCE($4, timezone), onboarded_at = CASE WHEN $5 THEN COALESCE(onboarded_at, NOW()) ELSE onboarded_at END, updated_at = NOW()
       WHERE user_id = $1 RETURNING ${WORKSPACE_COLUMNS}`,
      [user.id, name, description, b.timezone ?? null, b.onboarded === true]
    );
    if (!workspace) throw notFound('Workspace');
    if (b.timezone !== undefined) {
      await rescheduleAll(db, user.id, b.timezone);
      scheduler?.wake();
    }
    return { workspace };
  });

  // Removes everything Orbyt stores for the caller. The sign-in account itself belongs to Neon Auth.
  router.add('DELETE', '/api/workspace', async ({ db, user, body }) => {
    const { confirm } = await body();
    const ws = await getWorkspace(db, user.id);
    if (confirm !== ws.name) throw badRequest('Type the workspace name exactly to confirm.', 'confirmation_mismatch');
    await db.transaction([
      { text: 'DELETE FROM public.workspace_blueprint_shares WHERE shared_with_user_id = $1', params: [user.id] },
      { text: 'DELETE FROM public.workspace_page_members m USING neon_auth."user" me WHERE me.id = $1 AND me."emailVerified" AND m.email = lower(me.email)', params: [user.id] },
      { text: 'DELETE FROM public.workspace_mode_members m USING neon_auth."user" me WHERE me.id = $1 AND me."emailVerified" AND m.email = lower(me.email)', params: [user.id] },
      // Invitations in other people's news name the caller and their pages.
      { text: "DELETE FROM public.workspace_notifications n USING public.workspace_page_members m JOIN public.workspace_pages p ON p.id = m.page_id WHERE p.user_id = $1 AND n.once = 'invite:' || m.id", params: [user.id] },
      { text: "DELETE FROM public.workspace_notifications n USING public.workspace_mode_members m WHERE m.user_id = $1 AND n.once = 'mode_invite:' || m.id", params: [user.id] },
      { text: 'DELETE FROM public.workspaces WHERE user_id = $1', params: [user.id] },
    ]);
    return {};
  });

  // Without a country, the one the person's time zone belongs to.
  router.add('GET', '/api/workspace/holidays', async ({ db, user, query }) => holidays.read({
    country: query.get('country') || null, timezone: (await getWorkspace(db, user.id)).timezone, year: Number(query.get('year')),
  }));

  // A copy of all the caller's content in a readable format.
  router.add('GET', '/api/workspace/export', async ({ db, user }) => {
    const [workspace, modes, pages, deadlines, recipes, blueprints, connections] = await db.transaction([
      { text: 'SELECT name, description, timezone, created_at FROM public.workspaces WHERE user_id = $1', params: [user.id] },
      { text: MODES_QUERY, params: [user.id] },
      {
        text: `SELECT p.id, p.title, p.icon, p.mode, p.parent_page_id, p.pinned, p.created_at, p.updated_at, p.deleted_at,
          COALESCE((SELECT jsonb_agg(jsonb_build_object('type', b.type, 'content', b.content, 'properties', b.properties) ORDER BY b.position)
                    FROM public.workspace_page_blocks b WHERE b.page_id = p.id), '[]'::jsonb) AS blocks,
          COALESCE((SELECT jsonb_agg(jsonb_build_object('title', l.title, 'url', l.url) ORDER BY l.position)
                    FROM public.workspace_page_links l WHERE l.page_id = p.id), '[]'::jsonb) AS links
          FROM public.workspace_pages p WHERE p.user_id = $1 ORDER BY p.created_at`,
        params: [user.id],
      },
      { text: `SELECT title, to_char(due_date, 'YYYY-MM-DD') AS due_date, mode, status FROM public.workspace_deadlines WHERE user_id = $1 ORDER BY due_date`, params: [user.id] },
      { text: 'SELECT name, description, mode, enabled, trigger_type, trigger_config, conditions, actions, failure_policy FROM public.workspace_recipes WHERE user_id = $1', params: [user.id] },
      // No longer part of the app, but still the user's own data.
      { text: 'SELECT name, description, target_mode, config, content_bundle FROM public.workspace_blueprints WHERE user_id = $1', params: [user.id] },
      // Without the address, which would let anyone holding the file post there.
      { text: 'SELECT kind, name FROM public.workspace_connections WHERE user_id = $1 ORDER BY created_at', params: [user.id] },
    ]);
    return { format: 'orbyt-export', exported_at: new Date().toISOString(), workspace: workspace[0], modes, pages, deadlines, recipes, blueprints, connections };
  });

  router.add('PATCH', '/api/workspace/mode', async ({ db, user, body }) => {
    const settings = await updateInterface(db, user.id, { activeMode: mode((await body()).active_mode) });
    return { active_mode: settings.active_mode };
  });

  router.add('GET', '/api/workspace/interface', async ({ db, user }) => ({ settings: await readInterface(db, user.id) }));

  router.add('PUT', '/api/workspace/interface', async ({ db, user, body }) => {
    const b = await body();
    const change = {};
    if (b.active_mode !== undefined) change.activeMode = mode(b.active_mode);
    if (b.sidebar_preferences !== undefined) {
      if (!Array.isArray(b.sidebar_preferences?.sections)) throw badRequest('The sidebar settings are not valid.');
      change.sidebar = cleanSidebar(b.sidebar_preferences);
    }
    if (b.dashboard_layout !== undefined) {
      if (!isPlainObject(b.dashboard_layout) || !Array.isArray(b.dashboard_layout.widgets)) throw badRequest('The dashboard layout is not valid.');
      change.dashboard = { mode: mode(b.mode), layout: cleanDashboard(b.dashboard_layout) };
      await requireModes(db, user.id, [change.dashboard.mode]);
    }
    return { settings: await updateInterface(db, user.id, change), savedAt: new Date().toISOString() };
  });

  router.add('POST', '/api/workspace/interface/reset', async ({ db, user, body }) => {
    const b = await body();
    if (b.target !== 'dashboard' && b.target !== 'sidebar') throw badRequest('Choose what to reset.');
    const change = b.target === 'sidebar'
      ? { sidebar: { sections: SIDEBAR_SECTIONS } }
      : { dashboard: { mode: mode(b.mode), layout: { widgets: DEFAULT_WIDGETS } } };
    if (change.dashboard) await requireModes(db, user.id, [change.dashboard.mode]);
    return { settings: await updateInterface(db, user.id, { ...change, keepPrevious: true }) };
  });

  router.add('POST', '/api/workspace/interface/undo', async ({ db, user }) => ({ settings: await undoInterface(db, user.id) }));
}
