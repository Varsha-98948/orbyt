import { forbidden, notFound } from '../lib/http.js';

/**
 * Who may open a page. A page belongs to one person, who can invite others by email address and can
 * make a private link. An invitation counts only for someone who has confirmed that address.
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
       SELECT m.role FROM public.workspace_page_members m ${INVITED} WHERE m.page_id = p.id AND me.id = $2) END AS role
     FROM public.workspace_pages p WHERE p.id = $1 AND p.deleted_at IS NULL`,
    [pageId, user.id]
  );
  if (!found?.role) throw notFound('Page');
  if (need !== 'view' && found.role !== 'owner' && found.role !== need) {
    throw forbidden(need === 'edit' ? 'You can read this page, but not change it.' : 'Only the owner of this page can do this.');
  }
  return { ownerId: found.user_id, role: found.role };
}

/** Pages other people have shared with this user. How the owner files them stays the owner's business. */
export const SHARED_WITH_ME = `
  SELECT p.id, p.title, LEFT(p.content, 200) AS content, p.icon, p.created_at, p.updated_at, m.role, COALESCE(NULLIF(o.name, ''), split_part(o.email, '@', 1)) AS owner_name
  FROM public.workspace_page_members m ${INVITED}
  JOIN public.workspace_pages p ON p.id = m.page_id AND p.deleted_at IS NULL
  JOIN neon_auth."user" o ON o.id = p.user_id
  WHERE me.id = $1 ORDER BY m.created_at DESC`;

/** Whether the owner has invited anyone to a page. */
export const IS_SHARED = 'EXISTS (SELECT 1 FROM public.workspace_page_members m WHERE m.page_id = workspace_pages.id) AS shared';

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
