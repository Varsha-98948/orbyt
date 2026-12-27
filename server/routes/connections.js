import { badRequest } from '../lib/http.js';
import { todayIn } from '../lib/dates.js';
import { addConnection, listConnections, newToken, removeConnection, testConnection, updateConnection } from '../services/connections.js';
import { collectNotifications } from '../services/notifications.js';
import { getWorkspace } from '../services/workspace.js';

export function connectionRoutes(router) {
  router.add('GET', '/api/workspace/connections', async ({ db, user }) => {
    const [feed] = await db.query('SELECT token FROM public.workspace_calendar_feeds WHERE user_id = $1', [user.id]);
    return { connections: await listConnections(db, user.id), calendar: feed?.token ?? null };
  });
  router.add('POST', '/api/workspace/connections', async ({ db, user, body }) => ({ status: 201, connection: await addConnection(db, user.id, await body()) }));
  router.add('PATCH', '/api/workspace/connections/:id', async ({ db, user, params, body }) => ({ connection: await updateConnection(db, user.id, params.id, await body()) }));
  router.add('DELETE', '/api/workspace/connections/:id', async ({ db, user, params }) => {
    await removeConnection(db, user.id, params.id);
    return {};
  });
  router.add('POST', '/api/workspace/connections/:id/test', async ({ db, user, params, send, now }) => ({ connections: await testConnection(db, send, user.id, params.id, todayIn('UTC', now())) }));

  // Asking again makes a new address, and the old one stops working.
  router.add('POST', '/api/workspace/calendar', async ({ db, user }) => {
    const [{ token }] = await db.query(
      `INSERT INTO public.workspace_calendar_feeds (user_id, token) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET token = EXCLUDED.token, created_at = NOW() RETURNING token`,
      [user.id, newToken()]
    );
    return { calendar: token };
  });
  router.add('DELETE', '/api/workspace/calendar', async ({ db, user }) => {
    await db.query('DELETE FROM public.workspace_calendar_feeds WHERE user_id = $1', [user.id]);
    return { calendar: null };
  });

  router.add('GET', '/api/workspace/notifications', async ({ db, user, now }) => {
    const { timezone } = await getWorkspace(db, user.id);
    return { notifications: (await db.transaction(collectNotifications(user.id, timezone, now()))).at(-1) };
  });
  // Marks the given ones as read, or all of them.
  router.add('POST', '/api/workspace/notifications/read', async ({ db, user, body }) => {
    const { ids } = await body();
    if (ids !== undefined && (!Array.isArray(ids) || ids.length > 100 || ids.some((id) => typeof id !== 'string'))) throw badRequest('The list is not valid.');
    await db.query('UPDATE public.workspace_notifications SET read_at = NOW() WHERE user_id = $1 AND read_at IS NULL AND ($2::text[] IS NULL OR id::text = ANY($2::text[]))', [user.id, ids ?? null]);
    return {};
  });
  router.add('DELETE', '/api/workspace/notifications', async ({ db, user }) => {
    await db.query('UPDATE public.workspace_notifications SET cleared = TRUE WHERE user_id = $1 AND read_at IS NOT NULL', [user.id]);
    return {};
  });
}
