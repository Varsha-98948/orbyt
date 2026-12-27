import { badRequest, forbidden, notFound } from '../lib/http.js';
import { oneOf, text } from '../lib/validate.js';

/**
 * Who may open a page. A page belongs to one person, who can invite others by email address, to one page or
 * to a whole mode, and can make a private link. An invitation counts only for someone who has confirmed that address.
 */

const INVITED = `JOIN neon_auth."user" me ON me."emailVerified" AND lower(me.email) = m.email`;

/**
 * Checks what someone may do with a page, and says whose page it is. Everything else then runs on the owner's data.
 * @param {'view' | 'edit' | 'owner'} need
 * @returns {Promise<{ ownerId: string, role: 'owner' | 'edit' | 'view' }>}
 */
export async function pageAccess(db, user, pageId, need = 'view') {
  const [found] = await db.query(
    `SELECT p.user_id, CASE WHEN p.user_id = $2 THEN 'owner' ELSE (
       SELECT r.role FROM (
         SELECT m.role FROM public.workspace_page_members m ${INVITED} WHERE m.page_id = p.id AND me.id = $2
         UNION ALL
         SELECT m.role FROM public.workspace_mode_members m ${INVITED} WHERE m.user_id = p.user_id AND m.mode = p.mode AND me.id = $2
       ) r ORDER BY (r.role = 'edit') DESC LIMIT 1) END AS role
     FROM public.workspace_pages p WHERE p.id = $1 AND p.deleted_at IS NULL`,
    [pageId, user.id]
  );
  if (!found?.role) throw notFound('Page');
  if (need !== 'view' && found.role !== 'owner' && found.role !== need) {
    throw forbidden(need === 'edit' ? 'You can read this page, but not change it.' : 'Only the owner of this page can do this.');
  }
  return { ownerId: found.user_id, role: found.role };
}

/** Lets someone who may edit a shared mode add a page to it. The page belongs to the mode's owner. */
export async function modeAccess(db, user, shareId) {
  const [found] = await db.query(
    `SELECT m.user_id, m.mode, m.role FROM public.workspace_mode_members m ${INVITED} WHERE m.id = $1 AND me.id = $2`,
    [shareId, user.id]
  );
  if (!found) throw notFound('Mode');
  if (found.role !== 'edit') throw forbidden('You can read this mode, but not add to it.');
  return { ownerId: found.user_id, mode: found.mode };
}

const OWNER = `COALESCE(NULLIF(o.name, ''), split_part(o.email, '@', 1))`;

/**
 * Pages other people have shared with this user. How the owner files a single page stays the owner's business;
 * a page that came with a mode says which mode, and where it sits in it.
 */
export const SHARED_WITH_ME = `
  WITH reach AS (
    SELECT m.page_id AS id, m.role, m.created_at AS shared_at, m.opened_at IS NULL AS unopened, NULL::uuid AS mode_share_id
    FROM public.workspace_page_members m ${INVITED} WHERE me.id = $1
    UNION ALL
    SELECT p.id, m.role, m.created_at, FALSE, m.id
    FROM public.workspace_mode_members m ${INVITED} JOIN public.workspace_pages p ON p.user_id = m.user_id AND p.mode = m.mode WHERE me.id = $1
  ), one AS (
    SELECT id, bool_or(role = 'edit') AS edits, MIN(shared_at) AS shared_at, bool_or(unopened) AS unopened, (array_agg(mode_share_id) FILTER (WHERE mode_share_id IS NOT NULL))[1] AS mode_share_id
    FROM reach GROUP BY id
  )
  SELECT p.id, p.title, LEFT(p.content, 200) AS content, p.icon, p.created_at, p.updated_at, CASE WHEN one.edits THEN 'edit' ELSE 'view' END AS role,
    one.shared_at, one.unopened, one.mode_share_id, CASE WHEN one.mode_share_id IS NULL THEN NULL ELSE p.parent_page_id END AS parent_page_id, ${OWNER} AS owner_name
  FROM one JOIN public.workspace_pages p ON p.id = one.id AND p.deleted_at IS NULL
  JOIN neon_auth."user" o ON o.id = p.user_id
  ORDER BY one.shared_at DESC, p.title`;

/** Whole modes other people have shared with this user. */
export const MODES_WITH_ME = `
  SELECT m.id, m.mode AS name, w.tone, w.symbol, m.role, m.created_at AS shared_at, m.opened_at IS NULL AS unopened, ${OWNER} AS owner_name
  FROM public.workspace_mode_members m ${INVITED}
  JOIN public.workspace_modes w ON w.user_id = m.user_id AND w.name = m.mode
  JOIN neon_auth."user" o ON o.id = m.user_id
  WHERE me.id = $1 ORDER BY m.created_at DESC`;

/** Whether the owner has invited anyone to a page, and whether it has a private link. */
export const IS_SHARED = 'EXISTS (SELECT 1 FROM public.workspace_page_members m WHERE m.page_id = workspace_pages.id) AS shared, EXISTS (SELECT 1 FROM public.workspace_page_shares s WHERE s.page_id = workspace_pages.id) AS linked';

const MAX_PEOPLE = 50;
/** Where invitations to a page and to a mode are kept. Both work the same way. */
const LISTS = {
  page: { table: 'workspace_page_members', columns: 'page_id', values: '$1::uuid', where: 'page_id = $1', keys: (_userId, id) => [id], news: 'invite' },
  mode: { table: 'workspace_mode_members', columns: 'user_id, mode', values: '$1::uuid, $2::text', where: 'user_id = $1 AND mode = $2', keys: (userId, name) => [userId, name], news: 'mode_invite' },
};
/** @param {'page' | 'mode'} kind */
export function listPeople(db, userId, kind, id) {
  const { table, where, keys } = LISTS[kind];
  return db.query(`SELECT id, email, role, opened_at FROM public.${table} WHERE ${where} ORDER BY created_at, email`, keys(userId, id));
}
/** Invites someone, or changes what they may do. The answer is the same whether or not the address has an account. */
export async function invite(db, user, kind, id, body) {
  const { table, columns, values, where, keys } = LISTS[kind];
  const email = text(body.email, 'Email address', 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('Enter a valid email address.');
  if (email === user.email.toLowerCase()) throw badRequest(`This ${kind} is already yours.`);
  const own = keys(user.id, id);
  const at = own.length;
  const added = await db.query(
    `INSERT INTO public.${table} (${columns}, email, role)
     SELECT ${values}, $${at + 1}, $${at + 2} WHERE (SELECT COUNT(*) FROM public.${table} WHERE ${where} AND email <> $${at + 1}) < ${MAX_PEOPLE}
     ON CONFLICT (${columns}, email) DO UPDATE SET role = EXCLUDED.role RETURNING id`,
    [...own, email, oneOf(body.role ?? 'view', ['view', 'edit'], 'Role')]
  );
  if (!added.length) throw badRequest(`A ${kind} can be shared with up to ${MAX_PEOPLE} people.`);
  return listPeople(db, user.id, kind, id);
}
/** An invitation that was taken back should not stay in the list of news. */
const forget = (db, kind, id) => db.query('DELETE FROM public.workspace_notifications WHERE once = $1', [`${LISTS[kind].news}:${id}`]);
export async function uninvite(db, userId, kind, id, personId) {
  const { table, where, keys } = LISTS[kind];
  const own = keys(userId, id);
  const gone = await db.query(`DELETE FROM public.${table} WHERE ${where} AND id = $${own.length + 1} RETURNING id`, [...own, personId]);
  if (gone.length) await forget(db, kind, personId);
  return listPeople(db, userId, kind, id);
}
/** Takes something another person shared off one's own list. `id` is a page, or the invitation to a mode. */
export async function leave(db, userId, kind, id) {
  const rows = await db.query(
    `DELETE FROM public.${LISTS[kind].table} m USING neon_auth."user" me
     WHERE m.${kind === 'page' ? 'page_id' : 'id'} = $1 AND me.id = $2 AND me."emailVerified" AND m.email = lower(me.email) RETURNING m.id`,
    [id, userId]
  );
  if (!rows.length) throw notFound(kind === 'page' ? 'Page' : 'Mode');
  await forget(db, kind, rows[0].id);
}

const TOKEN = /^[A-Za-z0-9_-]{32}$/;

/** What anyone with the link gets: the page itself, and nothing about its owner or other pages. */
export async function readLinkedPage(db, token) {
  const [page] = TOKEN.test(token)
    ? await db.query(
      `SELECT p.title, p.icon, p.updated_at, COALESCE((
         SELECT jsonb_agg(jsonb_build_object('type', b.type, 'content', b.content, 'properties', b.properties) ORDER BY b.position)
         FROM public.workspace_page_blocks b WHERE b.page_id = p.id), '[]'::jsonb) AS blocks
       FROM public.workspace_page_shares s JOIN public.workspace_pages p ON p.id = s.page_id
       WHERE s.token = $1 AND p.deleted_at IS NULL`,
      [token]
    )
    : [];
  if (!page) throw notFound('Page');
  return page;
}
