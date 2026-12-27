import { randomBytes } from 'node:crypto';
import { notFound } from '../lib/http.js';
import { MODES_WITH_ME, SHARED_WITH_ME, invite, leave, listPeople, pageAccess, uninvite } from '../services/sharing.js';

/** A mode of one's own. Other people's are never found. */
async function ownMode(db, user, name) {
  const [found] = await db.query('SELECT 1 FROM public.workspace_modes WHERE user_id = $1 AND name = $2', [user.id, name]);
  if (!found) throw notFound('Mode');
}

export function sharingRoutes(router) {
  router.add('GET', '/api/workspace/shared', async ({ db, user }) => {
    const [shared, sharedModes] = await db.transaction([{ text: SHARED_WITH_ME, params: [user.id] }, { text: MODES_WITH_ME, params: [user.id] }]);
    return { shared, sharedModes };
  });

  router.add('GET', '/api/workspace/pages/:id/share', async ({ db, user, params }) => {
    await pageAccess(db, user, params.id, 'owner');
    const [link] = await db.query('SELECT token FROM public.workspace_page_shares WHERE page_id = $1', [params.id]);
    return { token: link?.token ?? null, people: await listPeople(db, user.id, 'page', params.id) };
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

  router.add('POST', '/api/workspace/pages/:id/share/people', async ({ db, user, params, body }) => {
    await pageAccess(db, user, params.id, 'owner');
    return { people: await invite(db, user, 'page', params.id, await body()) };
  });
  router.add('DELETE', '/api/workspace/pages/:id/share/people/:personId', async ({ db, user, params }) => {
    await pageAccess(db, user, params.id, 'owner');
    return { people: await uninvite(db, user.id, 'page', params.id, params.personId) };
  });
  router.add('DELETE', '/api/workspace/shared/:id', async ({ db, user, params }) => {
    await leave(db, user.id, 'page', params.id);
    return {};
  });

  // A whole mode, with every page in it now and later.
  router.add('GET', '/api/workspace/modes/:name/share', async ({ db, user, params }) => {
    await ownMode(db, user, params.name);
    return { people: await listPeople(db, user.id, 'mode', params.name) };
  });
  router.add('POST', '/api/workspace/modes/:name/share/people', async ({ db, user, params, body }) => {
    await ownMode(db, user, params.name);
    return { people: await invite(db, user, 'mode', params.name, await body()) };
  });
  router.add('DELETE', '/api/workspace/modes/:name/share/people/:personId', async ({ db, user, params }) => {
    await ownMode(db, user, params.name);
    return { people: await uninvite(db, user.id, 'mode', params.name, params.personId) };
  });
  router.add('DELETE', '/api/workspace/shared-modes/:id', async ({ db, user, params }) => {
    await leave(db, user.id, 'mode', params.id);
    return {};
  });
}
