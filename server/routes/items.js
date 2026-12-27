import { badRequest, isUuid, notFound } from '../lib/http.js';
import { date, mode, oneOf, text } from '../lib/validate.js';
import { refuseIfNewer } from '../lib/operations.js';
import { todayIn } from '../lib/dates.js';
import { getWorkspace } from '../services/workspace.js';
import { interpretCommand } from '../services/assistant.js';
import { MODES_QUERY } from '../services/modes.js';

export const TASK_LIMIT = 200;
export const TASKS_QUERY = `
  SELECT b.id, b.page_id, b.content, b.properties, b.position, b.updated_at,
         p.title AS page_title, p.icon AS page_icon, p.mode AS page_mode
  FROM public.workspace_page_blocks b JOIN public.workspace_pages p ON p.id = b.page_id
  WHERE b.user_id = $1 AND b.type = 'checklist' AND p.deleted_at IS NULL AND btrim(b.content) <> ''
  ORDER BY (COALESCE(b.properties->>'checked', 'false'))::boolean, b.updated_at DESC, b.position LIMIT ${TASK_LIMIT}`;

export const DEADLINE_COLUMNS = `id, workspace_id, title, to_char(due_date, 'YYYY-MM-DD') AS due_date, mode, status, created_at, updated_at`;

const findDeadline = async (db, userId, id) =>
  (await db.query(`SELECT ${DEADLINE_COLUMNS} FROM public.workspace_deadlines WHERE id = $1 AND user_id = $2`, [id, userId]))[0];

export function itemRoutes(router) {
  router.add('GET', '/api/workspace/tasks', async ({ db, user }) => ({ tasks: await db.query(TASKS_QUERY, [user.id]) }));

  router.add('PATCH', '/api/workspace/tasks/:id', async ({ db, user, params, body }) => {
    const { checked } = await body();
    if (typeof checked !== 'boolean') throw badRequest('Say whether the task is done.');
    // The page version moves too, so an editor open elsewhere notices the change.
    const [task] = await db.query(
      `WITH task AS (
         UPDATE public.workspace_page_blocks b
         SET properties = jsonb_set(b.properties, '{checked}', to_jsonb($3::boolean)), updated_at = NOW()
         FROM public.workspace_pages p
         WHERE b.id = $1 AND b.user_id = $2 AND b.type = 'checklist' AND p.id = b.page_id AND p.deleted_at IS NULL
         RETURNING b.id, b.page_id, b.content, b.properties, b.updated_at
       ), page AS (
         UPDATE public.workspace_pages SET revision = revision + 1, updated_at = NOW()
         WHERE id = (SELECT page_id FROM task) RETURNING revision
       )
       SELECT task.*, page.revision AS page_revision FROM task CROSS JOIN page`,
      [params.id, user.id, checked]
    );
    if (!task) throw notFound('Task');
    return { task };
  });

  router.add('GET', '/api/workspace/deadlines', async ({ db, user }) => ({
    deadlines: await db.query(
      `SELECT ${DEADLINE_COLUMNS} FROM public.workspace_deadlines WHERE user_id = $1 ORDER BY due_date, created_at`,
      [user.id]
    ),
  }));

  router.add('POST', '/api/workspace/deadlines', async ({ db, user, body }) => {
    const b = await body();
    // The device chooses the id, so that sending the same deadline twice adds it once.
    const id = isUuid(b.id) ? b.id : crypto.randomUUID();
    const [added] = await db.query(
      `INSERT INTO public.workspace_deadlines (id, workspace_id, user_id, title, due_date, mode, status)
       SELECT $5, w.id, $1, $2, $3::date, $4, 'pending' FROM public.workspaces w WHERE w.user_id = $1
       ON CONFLICT (id) DO NOTHING RETURNING ${DEADLINE_COLUMNS}`,
      [user.id, text(b.title, 'Title'), date(b.due_date, 'Due date'), mode(b.mode, 'Personal'), id]
    );
    const deadline = added ?? (await findDeadline(db, user.id, id));
    if (!deadline) throw notFound('Workspace');
    return { status: 201, deadline };
  });

  router.add('PATCH', '/api/workspace/deadlines/:id', async ({ db, user, params, body }) => {
    const { base, ...b } = await body();
    if (base) refuseIfNewer(base, b, (await findDeadline(db, user.id, params.id)) ?? {});
    const [deadline] = await db.query(
      `UPDATE public.workspace_deadlines SET title = COALESCE($3, title), due_date = COALESCE($4::date, due_date),
         status = COALESCE($5, status), mode = COALESCE($6, mode), updated_at = NOW()
       WHERE id = $1 AND user_id = $2 RETURNING ${DEADLINE_COLUMNS}`,
      [
        params.id, user.id, b.title === undefined ? null : text(b.title, 'Title'), b.due_date === undefined ? null : date(b.due_date, 'Due date'),
        b.status === undefined ? null : oneOf(b.status, ['pending', 'completed'], 'Status'), b.mode === undefined ? null : mode(b.mode),
      ]
    );
    if (!deadline) throw notFound('Deadline');
    return { deadline };
  });

  router.add('DELETE', '/api/workspace/deadlines/:id', async ({ db, user, params, body }) => {
    const { base } = await body();
    const current = base && (await findDeadline(db, user.id, params.id));
    // Deleting is a change to all of it. A value that nothing equals makes any difference count.
    if (current) refuseIfNewer(base, Object.fromEntries(Object.keys(base).map((k) => [k, NaN])), current);
    const rows = await db.query('DELETE FROM public.workspace_deadlines WHERE id = $1 AND user_id = $2 RETURNING id', [params.id, user.id]);
    if (!rows.length) throw notFound('Deadline');
    return { deletedId: params.id };
  });

  router.add('GET', '/api/workspace/search', async ({ db, user, query }) => {
    const q = (query.get('q') ?? '').trim().slice(0, 200);
    if (!q) return { query: '', results: [], total: 0 };
    const rawMode = query.get('mode');
    const filter = rawMode && rawMode !== 'all' ? mode(rawMode) : null;
    const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
    const params = [user.id, like, filter];
    const [pages, blocks, deadlines, links] = await db.transaction([
      {
        text: `SELECT id, title, icon, mode, COALESCE(pinned, FALSE) AS pinned, updated_at FROM public.workspace_pages
               WHERE user_id = $1 AND deleted_at IS NULL AND title ILIKE $2 AND ($3::text IS NULL OR mode = $3)
               ORDER BY (lower(title) = lower($4)) DESC, (title ILIKE $5) DESC, updated_at DESC LIMIT 12`,
        params: [...params, q, like.slice(1)],
      },
      {
        text: `SELECT b.id, b.page_id, b.type, b.content, b.properties, b.updated_at, p.title AS page_title, p.icon AS page_icon, p.mode AS page_mode
               FROM public.workspace_page_blocks b JOIN public.workspace_pages p ON p.id = b.page_id
               WHERE b.user_id = $1 AND p.user_id = $1 AND p.deleted_at IS NULL AND b.content ILIKE $2 AND ($3::text IS NULL OR p.mode = $3)
               ORDER BY b.updated_at DESC, b.position LIMIT 20`,
        params,
      },
      {
        text: `SELECT ${DEADLINE_COLUMNS} FROM public.workspace_deadlines
               WHERE user_id = $1 AND title ILIKE $2 AND ($3::text IS NULL OR mode = $3) ORDER BY status DESC, due_date LIMIT 10`,
        params,
      },
      {
        text: `SELECT l.id, l.page_id, l.title, l.url, l.updated_at, p.title AS page_title, p.mode AS page_mode
               FROM public.workspace_page_links l JOIN public.workspace_pages p ON p.id = l.page_id
               WHERE l.user_id = $1 AND p.user_id = $1 AND p.deleted_at IS NULL AND (l.title ILIKE $2 OR l.url ILIKE $2)
                 AND ($3::text IS NULL OR p.mode = $3) ORDER BY l.updated_at DESC LIMIT 10`,
        params,
      },
    ]);
    const snippet = (content) => {
      if (content.length <= 120) return content;
      const at = Math.max(0, content.toLowerCase().indexOf(q.toLowerCase()));
      const start = Math.max(0, at - 40);
      const end = Math.min(content.length, at + q.length + 70);
      return `${start ? '…' : ''}${content.slice(start, end)}${end < content.length ? '…' : ''}`;
    };
    const results = [
      ...pages.map((p) => ({ id: `page-${p.id}`, rawId: p.id, type: 'page', title: p.title, subtitle: p.mode, mode: p.mode, pageId: p.id, icon: p.icon || '📄', updatedAt: p.updated_at })),
      ...blocks.map((b) => {
        const task = b.type === 'checklist';
        return {
          id: `block-${b.id}`, rawId: b.id, type: task ? 'task' : 'content', title: task ? b.content : b.page_title,
          subtitle: task ? b.page_title : b.page_mode, snippet: task ? undefined : snippet(b.content), mode: b.page_mode, pageId: b.page_id,
          icon: b.page_icon || '📄', checked: task ? b.properties?.checked === true : undefined, updatedAt: b.updated_at,
        };
      }),
      ...deadlines.map((d) => ({
        id: `deadline-${d.id}`, rawId: d.id, type: 'deadline', title: d.title, subtitle: d.mode, mode: d.mode, dueDate: d.due_date, status: d.status, updatedAt: d.updated_at,
      })),
      ...links.map((l) => ({
        id: `link-${l.id}`, rawId: l.id, type: 'link', title: l.title, subtitle: l.page_title, snippet: l.url, mode: l.page_mode, pageId: l.page_id, url: l.url, updatedAt: l.updated_at,
      })),
    ];
    return { query: q, results, total: results.length };
  });

  router.add('GET', '/api/workspace/graph', async ({ db, user }) => {
    const [nodes, links] = await db.transaction([
      {
        text: `SELECT p.id, p.title, p.icon, p.mode, (SELECT COUNT(*)::int FROM public.workspace_page_blocks b WHERE b.page_id = p.id) AS "blockCount"
               FROM public.workspace_pages p WHERE p.user_id = $1 AND p.deleted_at IS NULL ORDER BY p.updated_at DESC LIMIT 500`,
        params: [user.id],
      },
      {
        text: `SELECT DISTINCT b.page_id AS source, t.id AS target
               FROM public.workspace_page_blocks b
               JOIN public.workspace_pages s ON s.id = b.page_id AND s.deleted_at IS NULL
               CROSS JOIN LATERAL regexp_matches(b.content, '\\[\\[([^\\[\\]]+)\\]\\]', 'g') AS m
               JOIN public.workspace_pages t ON t.user_id = $1 AND t.deleted_at IS NULL AND lower(btrim(t.title)) = lower(btrim(m[1]))
               WHERE b.user_id = $1 AND b.content LIKE '%[[%' AND t.id <> b.page_id LIMIT 2000`,
        params: [user.id],
      },
    ]);
    return { nodes, links };
  });

  router.add('GET', '/api/workspace/analytics', async ({ db, user, now }) => {
    const { timezone } = await getWorkspace(db, user.id);
    const today = todayIn(timezone, now());
    const [[pages], [blocks], [deadlines], [recipes], [runs], modes] = await db.transaction([
      {
        text: `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE pinned)::int AS pinned,
                 COUNT(*) FILTER (WHERE updated_at > NOW() - INTERVAL '7 days')::int AS active_week
               FROM public.workspace_pages WHERE user_id = $1 AND deleted_at IS NULL`,
        params: [user.id],
      },
      {
        text: `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE b.type = 'paragraph')::int AS paragraphs,
                 COUNT(*) FILTER (WHERE b.type = 'heading')::int AS headings, COUNT(*) FILTER (WHERE b.type = 'code')::int AS code,
                 COUNT(*) FILTER (WHERE b.type IN ('bulleted_list', 'numbered_list'))::int AS lists,
                 COUNT(*) FILTER (WHERE b.type = 'checklist')::int AS tasks,
                 COUNT(*) FILTER (WHERE b.type = 'checklist' AND b.properties->>'checked' = 'true')::int AS tasks_done
               FROM public.workspace_page_blocks b JOIN public.workspace_pages p ON p.id = b.page_id
               WHERE b.user_id = $1 AND p.deleted_at IS NULL AND btrim(b.content) <> ''`,
        params: [user.id],
      },
      {
        text: `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
                 COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
                 COUNT(*) FILTER (WHERE status = 'pending' AND due_date < $2::date)::int AS overdue,
                 COUNT(*) FILTER (WHERE status = 'pending' AND due_date BETWEEN $2::date AND $2::date + 7)::int AS due_soon
               FROM public.workspace_deadlines WHERE user_id = $1`,
        params: [user.id, today],
      },
      { text: 'SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE enabled)::int AS active FROM public.workspace_recipes WHERE user_id = $1', params: [user.id] },
      {
        text: `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status = 'success')::int AS success,
                 COUNT(*) FILTER (WHERE status = 'failed')::int AS failed
               FROM public.workspace_recipe_runs WHERE user_id = $1 AND status IN ('success', 'failed')`,
        params: [user.id],
      },
      {
        text: `SELECT m.name, COUNT(p.id)::int AS n FROM public.workspace_modes m
               LEFT JOIN public.workspace_pages p ON p.user_id = m.user_id AND p.mode = m.name AND p.deleted_at IS NULL
               WHERE m.user_id = $1 GROUP BY m.name`,
        params: [user.id],
      },
    ]);
    /** Null means there is nothing to measure yet. */
    const percent = (part, whole) => (whole ? Math.round((part / whole) * 100) : null);
    return {
      analytics: {
        pages: { total: pages.total, pinned: pages.pinned, activeThisWeek: pages.active_week, byMode: Object.fromEntries(modes.map((m) => [m.name, m.n])) },
        content: {
          totalBlocks: blocks.total, paragraphs: blocks.paragraphs, headings: blocks.headings, codeBlocks: blocks.code, lists: blocks.lists,
          checklists: blocks.tasks, completedChecklists: blocks.tasks_done, checklistCompletionRate: percent(blocks.tasks_done, blocks.tasks),
        },
        deadlines: { total: deadlines.total, completed: deadlines.completed, pending: deadlines.pending, overdue: deadlines.overdue, dueSoon: deadlines.due_soon },
        automations: {
          totalRecipes: recipes.total, activeRecipes: recipes.active, totalRuns: runs.total, successfulRuns: runs.success, failedRuns: runs.failed,
          successRate: percent(runs.success, runs.total),
        },
        generatedAt: now().toISOString(),
      },
    };
  });

  router.add('POST', '/api/workspace/nlp/interpret', async ({ db, user, body, now }) => {
    const b = await body();
    const input = typeof b.text === 'string' ? b.text.slice(0, 500) : '';
    const { timezone } = await getWorkspace(db, user.id);
    const [recipes, pages, deadlines, modes] = await db.transaction([
      { text: 'SELECT id, name, mode FROM public.workspace_recipes WHERE user_id = $1 AND enabled ORDER BY name', params: [user.id] },
      { text: 'SELECT id, title, mode FROM public.workspace_pages WHERE user_id = $1 AND deleted_at IS NULL ORDER BY updated_at DESC', params: [user.id] },
      { text: `SELECT ${DEADLINE_COLUMNS} FROM public.workspace_deadlines WHERE user_id = $1 ORDER BY due_date`, params: [user.id] },
      { text: MODES_QUERY, params: [user.id] },
    ]);
    return interpretCommand(input, { activeMode: mode(b.activeMode, 'Personal'), today: todayIn(timezone, now()), modes: modes.map((m) => m.name), recipes, pages, deadlines });
  });
}
