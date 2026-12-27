import { todayIn } from '../lib/dates.js';

/**
 * What a person should hear about. Rows hold facts; the app writes the words. `once` is a key that keeps
 * the same thing from being said twice.
 */

const KEEP = 60;
export const NOTIFICATIONS_QUERY = `SELECT id, kind, data, created_at, read_at FROM public.workspace_notifications WHERE user_id = $1 AND NOT cleared ORDER BY created_at DESC, id LIMIT ${KEEP}`;

const OWNER_NAME = `COALESCE(NULLIF(o.name, ''), split_part(o.email, '@', 1))`;

/** Tells someone about pages they have been invited to, once each. Only a confirmed address counts. */
const ANNOUNCE_INVITES = `
  WITH fresh AS (
    UPDATE public.workspace_page_members m SET notified_at = NOW()
    FROM neon_auth."user" me, public.workspace_pages p, neon_auth."user" o
    WHERE me.id = $1 AND me."emailVerified" AND m.email = lower(me.email) AND m.notified_at IS NULL
      AND p.id = m.page_id AND p.deleted_at IS NULL AND o.id = p.user_id
    RETURNING m.id, m.page_id, m.role, p.title, p.icon, ${OWNER_NAME} AS person
  )
  INSERT INTO public.workspace_notifications (user_id, kind, data, once)
  SELECT $1, 'invite', jsonb_build_object('page_id', page_id, 'title', title, 'icon', icon, 'person', person, 'role', role), 'invite:' || id FROM fresh
  ON CONFLICT DO NOTHING`;

/** The same for whole modes. */
const ANNOUNCE_MODES = `
  WITH fresh AS (
    UPDATE public.workspace_mode_members m SET notified_at = NOW()
    FROM neon_auth."user" me, public.workspace_modes w, neon_auth."user" o
    WHERE me.id = $1 AND me."emailVerified" AND m.email = lower(me.email) AND m.notified_at IS NULL
      AND w.user_id = m.user_id AND w.name = m.mode AND o.id = m.user_id
    RETURNING m.id, m.role, w.name, w.symbol, w.tone, ${OWNER_NAME} AS person
  )
  INSERT INTO public.workspace_notifications (user_id, kind, data, once)
  SELECT $1, 'mode_invite', jsonb_build_object('share_id', id, 'title', name, 'symbol', symbol, 'tone', tone, 'person', person, 'role', role), 'mode_invite:' || id FROM fresh
  ON CONFLICT DO NOTHING`;

/** Deadlines on the day they are due. Changing the date asks for a new reminder. */
const ANNOUNCE_DEADLINES = `
  INSERT INTO public.workspace_notifications (user_id, kind, data, once)
  SELECT user_id, 'deadline', jsonb_build_object('deadline_id', id, 'title', title, 'due_date', to_char(due_date, 'YYYY-MM-DD'), 'mode', mode), 'deadline:' || id || ':' || due_date
  FROM public.workspace_deadlines WHERE user_id = $1 AND status = 'pending' AND due_date = $2::date
  ON CONFLICT DO NOTHING`;

/** Brings the list up to date and reads it. */
export function collectNotifications(userId, timezone, now) {
  return [
    { text: ANNOUNCE_INVITES, params: [userId] },
    { text: ANNOUNCE_MODES, params: [userId] },
    { text: ANNOUNCE_DEADLINES, params: [userId, todayIn(timezone, now)] },
    {
      text: `DELETE FROM public.workspace_notifications WHERE user_id = $1 AND created_at < NOW() - INTERVAL '90 days'`,
      params: [userId],
    },
    { text: NOTIFICATIONS_QUERY, params: [userId] },
  ];
}

const ADD = `INSERT INTO public.workspace_notifications (user_id, kind, data, once) SELECT $1, $2, $3::jsonb, $4
  WHERE EXISTS (SELECT 1 FROM public.workspaces WHERE user_id = $1) ON CONFLICT DO NOTHING`;
export const notify = (db, userId, kind, data, once = null) => db.query(ADD, [userId, kind, JSON.stringify(data), once]);

/** The first time an invited person opens a page, its owner hears of it. */
export async function noteOpened(db, user, pageId, ownerId) {
  const [first] = await db.query(
    `UPDATE public.workspace_page_members m SET opened_at = NOW() FROM neon_auth."user" me, public.workspace_pages p
     WHERE m.page_id = $1 AND m.opened_at IS NULL AND me.id = $2 AND m.email = lower(me.email) AND p.id = m.page_id RETURNING m.id, p.title, p.icon`,
    [pageId, user.id]
  );
  if (first) await notify(db, ownerId, 'opened', { page_id: pageId, title: first.title, icon: first.icon, person: user.name || user.email }, `opened:${first.id}`);
}

/** The same for the first look into a shared mode. */
export async function noteModeOpened(db, user, pageId, ownerId) {
  const [first] = await db.query(
    `UPDATE public.workspace_mode_members m SET opened_at = NOW() FROM neon_auth."user" me, public.workspace_pages p, public.workspace_modes w
     WHERE p.id = $1 AND m.user_id = p.user_id AND m.mode = p.mode AND m.opened_at IS NULL AND me.id = $2 AND m.email = lower(me.email) AND w.user_id = m.user_id AND w.name = m.mode
     RETURNING m.id, w.name, w.symbol, w.tone`,
    [pageId, user.id]
  );
  if (first) await notify(db, ownerId, 'mode_opened', { title: first.name, symbol: first.symbol, tone: first.tone, person: user.name || user.email }, `mode_opened:${first.id}`);
}

/** At most one a day for each person and page. */
export async function noteEdited(db, user, pageId, ownerId, now) {
  const [page] = await db.query('SELECT title, icon FROM public.workspace_pages WHERE id = $1', [pageId]);
  if (page) await notify(db, ownerId, 'edited', { page_id: pageId, title: page.title, icon: page.icon, person: user.name || user.email }, `edited:${pageId}:${user.id}:${now.toISOString().slice(0, 10)}`);
}
