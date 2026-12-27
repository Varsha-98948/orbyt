import { randomBytes } from 'node:crypto';
import { badRequest, notFound } from '../lib/http.js';
import { oneOf, text } from '../lib/validate.js';
import { SHARED_WITH_ME, pageAccess } from '../services/sharing.js';

const MAX_PEOPLE = 50;
const PEOPLE = 'SELECT id, email, role FROM public.workspace_page_members WHERE page_id = $1 ORDER BY created_at, email';

export function sharingRoutes(router) {
  router.add('GET', '/api/workspace/shared', async ({ db, user }) => ({ shared: await db.query(SHARED_WITH_ME, [user.id]) }));

  router.add('GET', '/api/workspace/pages/:id/share', async ({ db, user, params }) => {
    await pageAccess(db, user, params.id, 'owner');
    const [[link], people] = await db.transaction([
      { text: 'SELECT token FROM public.workspace_page_shares WHERE page_id = $1', params: [params.id] },
      { text: PEOPLE, params: [params.id] },
    ]);
    return { token: link?.token ?? null, people };
  });

  // The link is the only key to the page, so it is long, random and can be withdrawn.
  router.add('POST', '/api/workspace/pages/:id/share/link', async ({ db, user, params }) => {
    await pageAccess(db, user, params.id, 'owner');
    const [{ token }] = await db.query(
      `INSERT INTO public.workspace_page_shares (page_id, user_id, token) VALUES ($1, $2, $3)
       ON CONFLICT (page_id) DO UPDATE SET token = public.workspace_page_shares.token RETURNING token`,
      [params.id, user.id, randomBytes(24).toString('base64url')]
    );
    return { token };
  });
  // Stops working at once. Turning it on again makes a new one.
  router.add('DELETE', '/api/workspace/pages/:id/share/link', async ({ db, user, params }) => {
    await pageAccess(db, user, params.id, 'owner');
    await db.query('DELETE FROM public.workspace_page_shares WHERE page_id = $1', [params.id]);
    return { token: null };
  });

  // Invites someone, or changes what they may do. The answer is the same whether or not the address has an account.
  router.add('POST', '/api/workspace/pages/:id/share/people', async ({ db, user, params, body }) => {
    await pageAccess(db, user, params.id, 'owner');
    const b = await body();
    const email = text(b.email, 'Email address', 254).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('Enter a valid email address.');
    if (email === user.email.toLowerCase()) throw badRequest('This page is already yours.');
    const added = await db.query(
      `INSERT INTO public.workspace_page_members (page_id, email, role)
       SELECT $1, $2, $3 WHERE (SELECT COUNT(*) FROM public.workspace_page_members WHERE page_id = $1 AND email <> $2) < ${MAX_PEOPLE}
       ON CONFLICT (page_id, email) DO UPDATE SET role = EXCLUDED.role RETURNING id`,
      [params.id, email, oneOf(b.role ?? 'view', ['view', 'edit'], 'Role')]
    );
    if (!added.length) throw badRequest(`A page can be shared with up to ${MAX_PEOPLE} people.`);
    return { people: await db.query(PEOPLE, [params.id]) };
  });
  router.add('DELETE', '/api/workspace/pages/:id/share/people/:personId', async ({ db, user, params }) => {
    await pageAccess(db, user, params.id, 'owner');
    await db.query('DELETE FROM public.workspace_page_members WHERE id = $1 AND page_id = $2', [params.personId, params.id]);
    return { people: await db.query(PEOPLE, [params.id]) };
  });

  // Takes a page someone else shared off one's own list.
  router.add('DELETE', '/api/workspace/shared/:id', async ({ db, user, params }) => {
    const rows = await db.query(
      `DELETE FROM public.workspace_page_members m USING neon_auth."user" me
       WHERE m.page_id = $1 AND me.id = $2 AND me."emailVerified" AND m.email = lower(me.email) RETURNING m.id`,
      [params.id, user.id]
    );
    if (!rows.length) throw notFound('Page');
    return {};
  });
}
