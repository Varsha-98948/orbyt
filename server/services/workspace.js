import { randomUUID } from 'node:crypto';
import { notFound } from '../lib/http.js';
import { isTimeZone } from '../lib/dates.js';
import { DEFAULT_INTERFACE } from './interface.js';
import { previewOf } from './pages.js';

const p = (content) => ({ type: 'paragraph', content, properties: {} });
const h = (content, level = 2) => ({ type: 'heading', content, properties: { level } });
const todo = (content) => ({ type: 'checklist', content, properties: { checked: false } });
const li = (content) => ({ type: 'bulleted_list', content, properties: {} });

const STARTER_PAGES = [
  {
    title: 'Start here', icon: '🪐', mode: 'Personal', pinned: true,
    blocks: [
      p('This is a page. Click any line to edit it. Changes save as you type.'),
      h('Try these first'),
      todo('Tick this box. It also appears under Tasks on your home screen'),
      todo('Press Ctrl+K (⌘K on Mac) to jump to any page'),
      todo('Switch to Work, Study or Projects at the top to keep areas apart'),
      todo('Create a page with the New page button'),
      h('Link pages together'),
      p('Write a page title in double brackets to link to it, like [[Weekly plan]]. The linked page shows where it is mentioned.'),
    ],
  },
  {
    title: 'Weekly plan', icon: '🗓️', mode: 'Work', pinned: false,
    blocks: [h('This week'), todo('Most important outcome'), todo('Second priority'), h('Notes'), p('')],
  },
  {
    title: 'Study notes', icon: '📚', mode: 'Study', pinned: false,
    blocks: [h('Topic'), p('Summarise the idea in your own words.'), h('Key points'), li('First point'), h('Questions to revisit'), li('What is still unclear?')],
  },
  {
    title: 'Project brief', icon: '🧭', mode: 'Projects', pinned: false,
    blocks: [h('Goal'), p('What will be true when this is done?'), h('Milestones'), todo('First milestone'), h('Decisions'), p('')],
  },
];

/**
 * Creates the workspace, settings and starter pages in a single statement. Safe to repeat and
 * safe to run twice at once: whoever arrives second creates nothing.
 */
export async function ensureWorkspace(db, user, timezone) {
  const tz = isTimeZone(timezone) ? timezone : null;
  const pages = STARTER_PAGES.map((page, i) => ({
    id: randomUUID(), title: page.title, icon: page.icon, mode: page.mode, pinned: page.pinned, ord: i,
    content: previewOf(page.blocks),
  }));
  const blocks = STARTER_PAGES.flatMap((page, i) => page.blocks.map((b, position) => ({ ...b, position, page_id: pages[i].id })));

  await db.query(
    `WITH ws AS (
       INSERT INTO public.workspaces (user_id, name, timezone) VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO NOTHING RETURNING id
     ), new_pages AS (
       INSERT INTO public.workspace_pages (id, workspace_id, user_id, title, content, icon, mode, pinned, created_at)
       SELECT x.id, ws.id, $1, x.title, x.content, x.icon, x.mode, x.pinned, NOW() + x.ord * INTERVAL '1 millisecond'
       FROM ws CROSS JOIN jsonb_to_recordset($4::jsonb)
         AS x(id uuid, title text, content text, icon text, mode text, pinned boolean, ord int)
       RETURNING id
     )
     INSERT INTO public.workspace_page_blocks (page_id, user_id, type, content, properties, position)
     SELECT n.id, $1, x.type, x.content, x.properties, x.position
     FROM new_pages n JOIN jsonb_to_recordset($5::jsonb)
       AS x(page_id uuid, type text, content text, properties jsonb, position int) ON x.page_id = n.id`,
    [user.id, `${user.name}'s workspace`.slice(0, 100), tz, JSON.stringify(pages), JSON.stringify(blocks)]
  );

  // Separate from the insert above so that a workspace missing its settings is repaired.
  const [, rows] = await db.transaction([
    {
      text: `INSERT INTO public.workspace_interface_settings
               (workspace_id, user_id, active_mode, dashboard_layout, sidebar_preferences, custom_shortcuts, mode_preferences)
             SELECT id, user_id, $2, $3::jsonb, $4::jsonb, '[]'::jsonb, '{}'::jsonb FROM public.workspaces WHERE user_id = $1
             ON CONFLICT (user_id) DO NOTHING`,
      params: [
        user.id, DEFAULT_INTERFACE.active_mode, JSON.stringify(DEFAULT_INTERFACE.dashboard_layout),
        JSON.stringify(DEFAULT_INTERFACE.sidebar_preferences),
      ],
    },
    {
      text: `UPDATE public.workspaces SET timezone = COALESCE(timezone, $2) WHERE user_id = $1 RETURNING ${WORKSPACE_COLUMNS}`,
      params: [user.id, tz],
    },
  ]);
  return rows[0];
}

export const WORKSPACE_COLUMNS = 'id, user_id, name, description, timezone, onboarded_at, created_at, updated_at';

/** The caller's workspace. Falls back to UTC until a time zone is known. */
export async function getWorkspace(db, userId) {
  const [ws] = await db.query(`SELECT ${WORKSPACE_COLUMNS} FROM public.workspaces WHERE user_id = $1`, [userId]);
  if (!ws) throw notFound('Workspace');
  return { ...ws, timezone: isTimeZone(ws.timezone) ? ws.timezone : 'UTC' };
}
