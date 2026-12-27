import { HttpError, badRequest, describeError, isUuid, notFound } from '../lib/http.js';
import { blocks as validBlocks, icon, mode, text, url } from '../lib/validate.js';
import { refuseIfNewer } from '../lib/operations.js';
import { IS_SHARED, modeAccess, pageAccess } from '../services/sharing.js';
import { noteEdited, noteModeOpened, noteOpened } from '../services/notifications.js';
import {
  PAGE_COLUMNS, createPage, createSnapshot, editBlocks, previewOf, purgePage, readBlocks, renamePage, restorePage, saveBlocks, trashPage,
} from '../services/pages.js';

const LINK_COLUMNS = 'id, page_id, title, url, position, created_at, updated_at';

async function requirePage(db, userId, pageId) {
  const [page] = await db.query(
    `SELECT ${PAGE_COLUMNS} FROM public.workspace_pages WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
    [pageId, userId]
  );
  if (!page) throw notFound('Page');
  return page;
}

function baseRevision(value) {
  if (!Number.isInteger(value) || value < 0) {
    throw new HttpError(400, 'reload_required', 'Orbyt has been updated. Reload the page to continue; your text is kept on this device.');
  }
  return value;
}

export function pageRoutes(router) {
  router.add('GET', '/api/workspace/pages', async ({ db, user, query }) => {
    const filter = query.get('mode') ? mode(query.get('mode')) : null;
    return {
      pages: await db.query(
        `SELECT ${PAGE_COLUMNS}, ${IS_SHARED} FROM public.workspace_pages
         WHERE user_id = $1 AND deleted_at IS NULL AND ($2::text IS NULL OR mode = $2) ORDER BY created_at, id`,
        [user.id, filter]
      ),
    };
  });

  router.add('POST', '/api/workspace/pages', async ({ db, user, body }) => {
    const b = await body();
    const initial = b.initialBlocks ?? (b.content ? [{ type: 'paragraph', content: b.content }] : []);
    // A friend who may edit a shared mode can add pages to it. Those belong to the mode’s owner.
    const place = b.mode_share_id === undefined ? null : await modeAccess(db, user, isUuid(b.mode_share_id) ? b.mode_share_id : null);
    if (place && b.parent_page_id) await pageAccess(db, user, isUuid(b.parent_page_id) ? b.parent_page_id : null, 'edit');
    const page = await createPage(db, {
      userId: place?.ownerId ?? user.id,
      ...(isUuid(b.id) ? { id: b.id } : {}),
      title: b.title === undefined || !String(b.title).trim() ? 'Untitled' : text(b.title, 'Title'),
      icon: icon(b.icon),
      mode: place?.mode ?? mode(b.mode, 'Personal'),
      parentId: b.parent_page_id ? (isUuid(b.parent_page_id) ? b.parent_page_id : (() => { throw badRequest('The parent page is not valid.'); })()) : null,
      pinned: b.pinned === true && !place,
      blocks: validBlocks(initial),
    });
    return { status: 201, page: place ? { id: page.id } : page };
  });

  router.add('GET', '/api/workspace/trash', async ({ db, user }) => ({
    pages: await db.query(
      `SELECT p.id, p.title, p.icon, p.mode, p.deleted_at,
         (SELECT COUNT(*)::int FROM public.workspace_pages c WHERE c.parent_page_id = p.id AND c.deleted_at = p.deleted_at) AS child_count
       FROM public.workspace_pages p
       WHERE p.user_id = $1 AND p.deleted_at IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM public.workspace_pages parent WHERE parent.id = p.parent_page_id AND parent.deleted_at = p.deleted_at)
       ORDER BY p.deleted_at DESC LIMIT 200`,
      [user.id]
    ),
  }));

  router.add('POST', '/api/workspace/trash/:id/restore', async ({ db, user, params }) => ({ pages: await restorePage(db, user.id, params.id) }));

  router.add('DELETE', '/api/workspace/trash/:id', async ({ db, user, params }) => {
    await purgePage(db, user.id, params.id);
    return { deletedId: params.id };
  });

  router.add('PATCH', '/api/workspace/pages/:id/pin', async ({ db, user, params, body }) => {
    const { pinned } = await body();
    const [page] = await db.query(
      `UPDATE public.workspace_pages SET pinned = COALESCE($3::boolean, NOT COALESCE(pinned, FALSE))
       WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL RETURNING ${PAGE_COLUMNS}`,
      [params.id, user.id, typeof pinned === 'boolean' ? pinned : null]
    );
    if (!page) throw notFound('Page');
    return { page };
  });

  router.add('PATCH', '/api/workspace/pages/:id', async ({ db, user, params, body }) => {
    const { base, ...b } = await body();
    // Someone who may edit the page can name it, but where it is filed is up to its owner.
    const access = await pageAccess(db, user, params.id, Object.keys(b).every((k) => k === 'title' || k === 'icon') ? 'edit' : 'owner');
    const userId = access.ownerId;
    let page = await requirePage(db, userId, params.id);
    refuseIfNewer(base, b, page);
    let alsoMoved = [];

    if (b.parent_page_id !== undefined || b.icon !== undefined || b.mode !== undefined || b.pinned !== undefined) {
      const moving = b.parent_page_id !== undefined;
      const parentId = b.parent_page_id || null;
      if (parentId) {
        if (!isUuid(parentId)) throw badRequest('The parent page is not valid.', 'invalid_parent');
        if (parentId === page.id) throw badRequest('A page cannot be inside itself.', 'invalid_parent');
        const [check] = await db.query(
          `WITH RECURSIVE below AS (
             SELECT id FROM public.workspace_pages WHERE id = $1 AND user_id = $2
             UNION SELECT p.id FROM public.workspace_pages p JOIN below b ON p.parent_page_id = b.id WHERE p.user_id = $2)
           SELECT EXISTS (SELECT 1 FROM public.workspace_pages WHERE id = $3 AND user_id = $2 AND deleted_at IS NULL) AS found,
                  EXISTS (SELECT 1 FROM below WHERE id = $3) AS cycle`,
          [page.id, userId, parentId]
        );
        if (!check.found) throw badRequest('The parent page no longer exists.', 'invalid_parent');
        if (check.cycle) throw badRequest('A page cannot be moved inside one of its own sub-pages.', 'invalid_parent');
      }
      // The sub-pages filed with it go along to another mode. Left behind, they would stay shared with friends of the old one.
      const [row] = await db.query(
        `WITH RECURSIVE below AS (
           SELECT id, mode FROM public.workspace_pages WHERE id = $1 AND user_id = $2
           UNION SELECT p.id, p.mode FROM public.workspace_pages p JOIN below b ON p.parent_page_id = b.id AND p.mode = b.mode WHERE p.user_id = $2),
         moved AS (
           UPDATE public.workspace_pages SET mode = $4::text
           WHERE $4::text IS NOT NULL AND user_id = $2 AND id <> $1 AND mode <> $4::text AND id IN (SELECT id FROM below) RETURNING id)
         UPDATE public.workspace_pages SET
           icon = COALESCE($3, icon), mode = COALESCE($4::text, mode), pinned = COALESCE($5::boolean, pinned),
           parent_page_id = CASE WHEN $6::boolean THEN $7::uuid ELSE parent_page_id END, updated_at = NOW()
         WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL RETURNING ${PAGE_COLUMNS}, ARRAY(SELECT id FROM moved) AS also_moved`,
        [
          page.id, userId, b.icon === undefined ? null : icon(b.icon), b.mode === undefined ? null : mode(b.mode),
          typeof b.pinned === 'boolean' ? b.pinned : null, moving, parentId,
        ]
      );
      if (!row) throw notFound('Page');
      const { also_moved, ...rest } = row;
      page = rest;
      alsoMoved = also_moved;
    }
    if (b.title !== undefined) {
      const title = typeof b.title === 'string' && !b.title.trim() ? 'Untitled' : text(b.title, 'Title');
      if (title !== page.title) page = await renamePage(db, userId, page.id, title);
    }
    if (access.role === 'owner') return { page, alsoMoved };
    const { id, title, content, icon: emoji, updated_at } = page;
    return { page: { id, title, content, icon: emoji, updated_at } };
  });

  // Moves the page to the trash. It can be restored for 30 days.
  router.add('DELETE', '/api/workspace/pages/:id', async ({ db, user, params }) => {
    const ids = await trashPage(db, user.id, params.id);
    return { deletedId: params.id, deletedIds: ids };
  });

  router.add('GET', '/api/workspace/pages/:id/blocks', async ({ db, user, params, query }) => {
    const { ownerId, role } = await pageAccess(db, user, params.id);
    if (role !== 'owner' && !query.has('since')) await Promise.all([noteOpened(db, user, params.id, ownerId), noteModeOpened(db, user, params.id, ownerId)]);
    const { blocks, revision, title } = await readBlocks(db, ownerId, params.id);
    // A page open on someone else's screen asks often, and usually nothing has changed.
    return query.get('since') === String(revision) ? { revision, title } : { blocks, revision, title };
  });

  router.add('PUT', '/api/workspace/pages/:id/blocks', async ({ db, user, params, body, now, logger }) => {
    const b = await body();
    const blocks = validBlocks(b.blocks);
    const { ownerId, role } = await pageAccess(db, user, params.id, 'edit');
    const saved = await saveBlocks(db, {
      userId: ownerId, pageId: params.id, baseRevision: baseRevision(b.base_revision), blocks,
      ...(b.replace_conflict === true ? { backupSummary: 'Version replaced after a conflict' } : {}),
    });
    // The text is safe by now, so this must not turn the save into a failure.
    if (role !== 'owner') await noteEdited(db, user, params.id, ownerId, now()).catch((err) => logger.error('notice not stored', describeError(err)));
    return { ...saved, preview: previewOf(blocks), savedAt: new Date().toISOString() };
  });

  // Adds a task without replacing the rest of the page.
  router.add('POST', '/api/workspace/pages/:id/tasks', async ({ db, user, params, body }) => {
    const b = await body();
    const content = text(b.content, 'Task', 500);
    const id = isUuid(b.id) ? b.id : crypto.randomUUID();
    const saved = await editBlocks(db, user.id, params.id, (list) =>
      list.some((x) => x.id === id) ? null : [...list, { id, type: 'checklist', content, properties: { checked: false } }]
    );
    return { status: 201, ...saved, blockId: id };
  });

  router.add('GET', '/api/workspace/pages/:id/revisions', async ({ db, user, params }) => {
    await requirePage(db, user.id, params.id);
    return {
      revisions: await db.query(
        `SELECT id, page_id, title, summary, kind, jsonb_array_length(blocks) AS block_count, created_at
         FROM public.workspace_page_revisions WHERE page_id = $1 AND user_id = $2 ORDER BY created_at DESC LIMIT 100`,
        [params.id, user.id]
      ),
    };
  });

  router.add('POST', '/api/workspace/pages/:id/revisions', async ({ db, user, params, body }) => {
    const b = await body();
    const summary = b.summary === undefined || !String(b.summary).trim() ? 'Checkpoint' : text(b.summary, 'Name', 200);
    if (b.blocks === undefined) {
      return { status: 201, revision: await createSnapshot(db, user.id, params.id, { kind: 'manual', summary }) };
    }
    // Stores text that never became the current version, so choosing the other side of a conflict loses nothing.
    const { ownerId } = await pageAccess(db, user, params.id, 'edit');
    const page = await requirePage(db, ownerId, params.id);
    const [revision] = await db.query(
      `INSERT INTO public.workspace_page_revisions (page_id, user_id, title, blocks, summary, kind)
       VALUES ($1, $2, $3, $4::jsonb, $5, 'manual')
       RETURNING id, page_id, title, summary, kind, jsonb_array_length(blocks) AS block_count, created_at`,
      [page.id, ownerId, page.title, JSON.stringify(validBlocks(b.blocks)), summary]
    );
    return { status: 201, revision };
  });

  router.add('GET', '/api/workspace/pages/:id/revisions/:revisionId', async ({ db, user, params }) => {
    const [revision] = await db.query(
      `SELECT id, page_id, title, summary, kind, blocks, jsonb_array_length(blocks) AS block_count, created_at
       FROM public.workspace_page_revisions WHERE id = $1 AND page_id = $2 AND user_id = $3`,
      [params.revisionId, params.id, user.id]
    );
    if (!revision) throw notFound('Version');
    return { revision };
  });

  router.add('POST', '/api/workspace/pages/:id/revisions/:revisionId/restore', async ({ db, user, params }) => {
    const [revision] = await db.query(
      'SELECT blocks FROM public.workspace_page_revisions WHERE id = $1 AND page_id = $2 AND user_id = $3',
      [params.revisionId, params.id, user.id]
    );
    if (!revision) throw notFound('Version');
    const { revision: current } = await readBlocks(db, user.id, params.id);
    const raw = (Array.isArray(revision.blocks) ? revision.blocks : []).map((b) => ({ ...b, type: b?.type ?? 'paragraph' }));
    const saved = await saveBlocks(db, {
      userId: user.id, pageId: params.id, baseRevision: current, blocks: validBlocks(raw), backupSummary: 'Before restoring an earlier version',
    });
    return { ...saved, restoredRevisionId: params.revisionId, restoredAt: new Date().toISOString() };
  });

  // `linked` pages contain [[This title]]; `mentions` contain the title as plain words.
  router.add('GET', '/api/workspace/pages/:id/backlinks', async ({ db, user, params }) => {
    const page = await requirePage(db, user.id, params.id);
    const title = page.title.trim();
    const escaped = title.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
    const rows = await db.query(
      `SELECT p.id AS page_id, p.title, p.icon, p.mode, p.updated_at, b.content, b.content ~* $3 AS linked
       FROM public.workspace_page_blocks b JOIN public.workspace_pages p ON p.id = b.page_id
       WHERE b.user_id = $1 AND p.user_id = $1 AND p.deleted_at IS NULL AND p.id <> $2
         AND (b.content ~* $3 OR ($4::boolean AND b.content ~* $5))
       ORDER BY p.updated_at DESC, b.position LIMIT 200`,
      [
        user.id, page.id, `\\[\\[\\s*${escaped}\\s*\\]\\]`, title.length >= 4 && title !== 'Untitled',
        `(^|[^[:alnum:]])${escaped}($|[^[:alnum:]])`,
      ]
    );
    const byPage = new Map();
    for (const r of rows) {
      const entry = byPage.get(r.page_id) ?? {
        pageId: r.page_id, title: r.title, icon: r.icon || '📄', mode: r.mode, updatedAt: r.updated_at, linked: false, mentionCount: 0, snippets: [],
      };
      entry.linked ||= r.linked;
      entry.mentionCount++;
      if (entry.snippets.length < 3) entry.snippets.push(r.content.slice(0, 240));
      byPage.set(r.page_id, entry);
    }
    return { pageId: page.id, targetTitle: title, backlinks: [...byPage.values()].sort((a, b) => Number(b.linked) - Number(a.linked)) };
  });

  router.add('GET', '/api/workspace/pages/:id/links', async ({ db, user, params }) => {
    await requirePage(db, user.id, params.id);
    return {
      links: await db.query(
        `SELECT ${LINK_COLUMNS} FROM public.workspace_page_links WHERE page_id = $1 AND user_id = $2 ORDER BY position, created_at`,
        [params.id, user.id]
      ),
    };
  });

  router.add('POST', '/api/workspace/pages/:id/links', async ({ db, user, params, body }) => {
    const b = await body();
    const title = text(b.title, 'Link name');
    const href = url(b.url);
    await requirePage(db, user.id, params.id);
    const [link] = await db.query(
      `INSERT INTO public.workspace_page_links (page_id, user_id, title, url, position)
       VALUES ($1, $2, $3, $4, (SELECT COALESCE(MAX(position), -1) + 1 FROM public.workspace_page_links WHERE page_id = $1))
       RETURNING ${LINK_COLUMNS}`,
      [params.id, user.id, title, href]
    );
    return { status: 201, link };
  });

  router.add('PATCH', '/api/workspace/links/:id', async ({ db, user, params, body }) => {
    const b = await body();
    const [link] = await db.query(
      `UPDATE public.workspace_page_links SET title = COALESCE($3, title), url = COALESCE($4, url), updated_at = NOW()
       WHERE id = $1 AND user_id = $2 RETURNING ${LINK_COLUMNS}`,
      [params.id, user.id, b.title === undefined ? null : text(b.title, 'Link name'), b.url === undefined ? null : url(b.url)]
    );
    if (!link) throw notFound('Link');
    return { link };
  });

  router.add('DELETE', '/api/workspace/links/:id', async ({ db, user, params }) => {
    const rows = await db.query('DELETE FROM public.workspace_page_links WHERE id = $1 AND user_id = $2 RETURNING id', [params.id, user.id]);
    if (!rows.length) throw notFound('Link');
    return { deletedId: params.id };
  });
}
