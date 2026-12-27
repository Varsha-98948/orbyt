import { randomUUID } from 'node:crypto';
import { HttpError, notFound } from '../lib/http.js';

/** Lists need only the start of the text. */
export const PAGE_COLUMNS = `id, workspace_id, title, LEFT(content, 200) AS content, icon, mode, parent_page_id,
  COALESCE(pinned, FALSE) AS pinned, revision, created_at, updated_at`;
const BLOCK_JSON = `jsonb_build_object('id', id, 'page_id', page_id, 'type', type, 'content', content,
  'properties', properties, 'position', position, 'created_at', created_at, 'updated_at', updated_at)`;

/** Preview text kept on the page row for lists. */
export function previewOf(blocks) {
  let out = '';
  for (const b of blocks) {
    // No further than needed, because a page can be very long.
    if (out.length >= 1000) break;
    const start = b.content.slice(0, 2000);
    const text = (b.type === 'code' ? start : plain(start)).trim();
    if (text) out += (out && ' ') + text;
  }
  return out.slice(0, 1000);
}

/** Text without the signs that make it bold, struck through and so on. */
const plain = (s) => s.replace(/\t/g, ' ').replace(/(\*\*|~~|==|`)(?=\S)(.+?)(?<=\S)\1/g, '$2').replace(/(\*\*|~~|==)(?=\S)(.+?)(?<=\S)\1/g, '$2').replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '$1');

/** Keeps automatic history useful without letting it grow forever. Named checkpoints are never removed here. */
const PRUNE_HISTORY = `
  DELETE FROM public.workspace_page_revisions r
  WHERE r.page_id = $1 AND r.user_id = $2 AND r.kind <> 'manual' AND (
    r.created_at < NOW() - INTERVAL '30 days'
    OR (r.created_at < NOW() - INTERVAL '1 day' AND EXISTS (
      SELECT 1 FROM public.workspace_page_revisions newer
      WHERE newer.page_id = r.page_id AND newer.kind <> 'manual' AND newer.id <> r.id
        AND newer.created_at > r.created_at
        AND date_trunc('day', newer.created_at) = date_trunc('day', r.created_at))))`;

/** Reads a page's blocks together with the version they belong to. */
export async function readBlocks(db, userId, pageId) {
  const rows = await db.query(
    `SELECT p.revision, p.title, COALESCE((
       SELECT jsonb_agg(${BLOCK_JSON} ORDER BY position) FROM public.workspace_page_blocks b WHERE b.page_id = p.id
     ), '[]'::jsonb) AS blocks
     FROM public.workspace_pages p WHERE p.id = $1 AND p.user_id = $2 AND p.deleted_at IS NULL`,
    [pageId, userId]
  );
  if (!rows.length) throw notFound('Page');
  return rows[0];
}

/** One statement: either the whole new version is stored, or nothing changes. */
const SAVE_BLOCKS = `
  WITH page AS (
    UPDATE public.workspace_pages
    SET content = $5, revision = revision + 1, updated_at = NOW()
    WHERE id = $1 AND user_id = $2 AND revision = $3 AND deleted_at IS NULL
    RETURNING id, revision
  ),
  input AS MATERIALIZED (
    SELECT CASE WHEN x.id IS NULL OR EXISTS (
             SELECT 1 FROM public.workspace_page_blocks o WHERE o.id = x.id AND o.page_id <> $1
           ) THEN gen_random_uuid() ELSE x.id END AS id,
           x.type, x.content, x.properties, x.position
    FROM jsonb_to_recordset($4::jsonb) AS x(id uuid, type text, content text, properties jsonb, position int)
  ),
  removed AS (
    DELETE FROM public.workspace_page_blocks b USING page
    WHERE b.page_id = page.id AND NOT EXISTS (SELECT 1 FROM input i WHERE i.id = b.id)
  ),
  saved AS (
    INSERT INTO public.workspace_page_blocks (id, page_id, user_id, type, content, properties, position)
    SELECT i.id, page.id, $2, i.type, i.content, i.properties, i.position FROM input i CROSS JOIN page
    ON CONFLICT (id) DO UPDATE
    SET type = EXCLUDED.type, content = EXCLUDED.content, properties = EXCLUDED.properties, position = EXCLUDED.position,
        updated_at = CASE WHEN (workspace_page_blocks.type, workspace_page_blocks.content, workspace_page_blocks.properties)
          IS DISTINCT FROM (EXCLUDED.type, EXCLUDED.content, EXCLUDED.properties)
          THEN NOW() ELSE workspace_page_blocks.updated_at END
    RETURNING id, page_id, type, content, properties, position, created_at, updated_at
  )
  SELECT page.revision, COALESCE((SELECT jsonb_agg(${BLOCK_JSON} ORDER BY position) FROM saved), '[]'::jsonb) AS blocks
  FROM page`;

/** Statement that copies the stored version of a page into its history. */
const snapshotStatement = (userId, pageId, kind, summary, guard = '') => ({
  text: `INSERT INTO public.workspace_page_revisions (page_id, user_id, title, blocks, summary, kind)
    SELECT p.id, p.user_id, p.title, COALESCE((
      SELECT jsonb_agg(${BLOCK_JSON} ORDER BY position) FROM public.workspace_page_blocks b WHERE b.page_id = p.id
    ), '[]'::jsonb), $3, $4
    FROM public.workspace_pages p
    WHERE p.id = $1 AND p.user_id = $2 AND p.deleted_at IS NULL ${guard}
    RETURNING id, page_id, title, summary, kind, jsonb_array_length(blocks) AS block_count, created_at`,
  params: [pageId, userId, summary, kind],
});

export async function createSnapshot(db, userId, pageId, { kind, summary }) {
  const rows = await db.query(...Object.values(snapshotStatement(userId, pageId, kind, summary)));
  if (!rows.length) throw notFound('Page');
  return rows[0];
}

/**
 * Replaces a page's blocks, provided `baseRevision` is still the current version.
 *
 * @param {import('../lib/db.js').Db} db
 * @param {object} input
 * @param {string} input.userId
 * @param {string} input.pageId
 * @param {number} input.baseRevision Version the caller's edits are based on.
 * @param {ReturnType<typeof import('../lib/validate.js').blocks>} input.blocks
 * @param {string} [input.backupSummary] When set, the version being replaced is kept in history first.
 */
export async function saveBlocks(db, { userId, pageId, baseRevision, blocks, backupSummary }) {
  const statements = [];
  if (backupSummary) {
    const backup = snapshotStatement(userId, pageId, 'backup', backupSummary, 'AND p.revision = $5');
    backup.params.push(baseRevision);
    statements.push(backup);
  }
  statements.push(
    { text: SAVE_BLOCKS, params: [pageId, userId, baseRevision, JSON.stringify(blocks), previewOf(blocks)] },
    snapshotStatement(
      userId, pageId, 'auto', 'Autosave checkpoint',
      `AND NOT EXISTS (SELECT 1 FROM public.workspace_page_revisions r
         WHERE r.page_id = p.id AND r.kind = 'auto' AND r.created_at > NOW() - INTERVAL '60 seconds')`
    ),
    { text: PRUNE_HISTORY, params: [pageId, userId] }
  );

  const results = await db.transaction(statements);
  const saved = results[backupSummary ? 1 : 0][0];
  if (saved) return { blocks: saved.blocks, revision: saved.revision };

  const current = await readBlocks(db, userId, pageId);
  throw new HttpError(409, 'page_conflict', 'This page was changed somewhere else since you opened it.', {
    current: { blocks: current.blocks, revision: current.revision, title: current.title },
  });
}

/**
 * Changes a page's blocks on the server (automations, quick add) without racing the editor.
 * @param {(blocks: any[]) => any[] | null} change Returns the new list, or null for no change.
 */
export async function editBlocks(db, userId, pageId, change) {
  for (let attempt = 0; ; attempt++) {
    const current = await readBlocks(db, userId, pageId);
    const next = change(current.blocks);
    if (!next) return { blocks: current.blocks, revision: current.revision };
    try {
      return await saveBlocks(db, {
        userId, pageId, baseRevision: current.revision, blocks: next.map((b, position) => ({ ...b, position })),
      });
    } catch (err) {
      if (err.code !== 'page_conflict' || attempt >= 14) throw err;
      // A random pause, so that changes arriving together stop colliding.
      await new Promise((done) => setTimeout(done, Math.random() * 40 * (attempt + 1)));
    }
  }
}

/**
 * Creates a page and its blocks together. With a caller-supplied `id`, repeating the call has no effect.
 * @returns {Promise<any>} the page row
 */
export async function createPage(db, { userId, id = randomUUID(), title, icon, mode, parentId = null, pinned = false, blocks }) {
  const content = blocks.length ? blocks : [{ id: null, type: 'paragraph', content: '', properties: {}, position: 0 }];
  const rows = await db.query(
    `WITH page AS (
       INSERT INTO public.workspace_pages (id, workspace_id, user_id, title, content, icon, mode, parent_page_id, pinned)
       SELECT $2, w.id, $1, $3, $4, $5, $6, $7::uuid, $8 FROM public.workspaces w
       WHERE w.user_id = $1 AND ($7::uuid IS NULL OR EXISTS (
         SELECT 1 FROM public.workspace_pages p WHERE p.id = $7::uuid AND p.user_id = $1 AND p.deleted_at IS NULL))
       ON CONFLICT (id) DO NOTHING
       RETURNING ${PAGE_COLUMNS}
     ), added AS (
       -- Ids chosen by the device are kept, so that tasks can be ticked before the page has arrived here.
       INSERT INTO public.workspace_page_blocks (id, page_id, user_id, type, content, properties, position)
       SELECT CASE WHEN x.id IS NULL OR EXISTS (SELECT 1 FROM public.workspace_page_blocks b WHERE b.id = x.id) THEN gen_random_uuid() ELSE x.id END,
              page.id, $1, x.type, x.content, x.properties, x.position
       FROM page CROSS JOIN jsonb_to_recordset($9::jsonb) AS x(id uuid, type text, content text, properties jsonb, position int)
     )
     SELECT * FROM page`,
    [userId, id, title, previewOf(content), icon, mode, parentId, pinned, JSON.stringify(content)]
  );
  if (rows.length) return rows[0];

  const existing = await db.query(`SELECT ${PAGE_COLUMNS} FROM public.workspace_pages WHERE id = $1 AND user_id = $2`, [id, userId]);
  if (existing.length) return existing[0];
  if (parentId) throw new HttpError(400, 'invalid_parent', 'The parent page no longer exists.');
  throw notFound('Workspace');
}

const escapeRegex = (s) => s.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

/** Renames a page, and keeps `[[Old title]]` links elsewhere pointing at it. */
export async function renamePage(db, userId, pageId, title) {
  const [before] = await db.query(
    `SELECT p.title, EXISTS (
       SELECT 1 FROM public.workspace_pages o
       WHERE o.user_id = p.user_id AND o.id <> p.id AND o.deleted_at IS NULL AND lower(btrim(o.title)) = lower(btrim(p.title))
     ) AS ambiguous
     FROM public.workspace_pages p WHERE p.id = $1 AND p.user_id = $2 AND p.deleted_at IS NULL`,
    [pageId, userId]
  );
  if (!before) throw notFound('Page');

  const statements = [
    {
      text: `UPDATE public.workspace_pages SET title = $3, updated_at = NOW()
             WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL RETURNING ${PAGE_COLUMNS}`,
      params: [pageId, userId, title],
    },
  ];
  const linkable = !/[[\]]/.test(title) && before.title.trim();
  // If two pages share the old title, the links are ambiguous and are left alone.
  if (linkable && !before.ambiguous && before.title !== title) {
    statements.push({
      text: `WITH changed AS (
               UPDATE public.workspace_page_blocks b
               SET content = regexp_replace(b.content, $2, $3, 'gi'), updated_at = NOW()
               FROM public.workspace_pages p
               WHERE p.id = b.page_id AND p.user_id = $1 AND b.user_id = $1 AND b.content ~* $2
               RETURNING b.page_id
             )
             UPDATE public.workspace_pages SET revision = revision + 1 WHERE user_id = $1 AND id IN (SELECT page_id FROM changed)`,
      params: [userId, `\\[\\[\\s*${escapeRegex(before.title.trim())}\\s*\\]\\]`, `[[${title.replace(/\\/g, '\\\\')}]]`],
    });
  }
  const [updated] = await db.transaction(statements);
  if (!updated.length) throw notFound('Page');
  return updated[0];
}

const SUBTREE = `WITH RECURSIVE tree AS (
    SELECT id FROM public.workspace_pages WHERE id = $1 AND user_id = $2
    UNION
    SELECT p.id FROM public.workspace_pages p JOIN tree t ON p.parent_page_id = t.id WHERE p.user_id = $2
  )`;

/** Moves a page and everything under it to the trash. */
export async function trashPage(db, userId, pageId) {
  const rows = await db.query(
    `${SUBTREE}
     UPDATE public.workspace_pages SET deleted_at = NOW()
     WHERE id IN (SELECT id FROM tree) AND deleted_at IS NULL
       AND EXISTS (SELECT 1 FROM public.workspace_pages r WHERE r.id = $1 AND r.deleted_at IS NULL)
     RETURNING id`,
    [pageId, userId]
  );
  if (!rows.length) throw notFound('Page');
  return rows.map((r) => r.id);
}

/** Restores a page and whatever was trashed with it. */
export async function restorePage(db, userId, pageId) {
  const rows = await db.query(
    `${SUBTREE}, target AS (SELECT deleted_at FROM public.workspace_pages WHERE id = $1 AND user_id = $2)
     UPDATE public.workspace_pages p
     SET deleted_at = NULL, updated_at = NOW(),
         parent_page_id = CASE WHEN p.id = $1 AND EXISTS (
           SELECT 1 FROM public.workspace_pages parent WHERE parent.id = p.parent_page_id AND parent.deleted_at IS NOT NULL
         ) THEN NULL ELSE p.parent_page_id END
     WHERE p.id IN (SELECT id FROM tree) AND p.deleted_at = (SELECT deleted_at FROM target)
     RETURNING ${PAGE_COLUMNS}`,
    [pageId, userId]
  );
  if (!rows.length) throw notFound('Page');
  return rows;
}

/** Permanently removes a page that is already in the trash. */
export async function purgePage(db, userId, pageId) {
  const rows = await db.query(
    `DELETE FROM public.workspace_pages WHERE id = $1 AND user_id = $2 AND deleted_at IS NOT NULL RETURNING id`,
    [pageId, userId]
  );
  if (!rows.length) throw notFound('Page');
}

export const TRASH_DAYS = 30;
export const purgeExpiredTrash = (db) =>
  db.query(`DELETE FROM public.workspace_pages WHERE deleted_at < NOW() - INTERVAL '${TRASH_DAYS} days' RETURNING id`);
