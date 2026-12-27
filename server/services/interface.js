import { badRequest, notFound } from '../lib/http.js';
import { isDate } from '../lib/dates.js';
import { isModeName, isPlainObject } from '../lib/validate.js';
import { isCountry } from './holidays.js';
import { TONES } from './modes.js';

/**
 * How interface settings work:
 *  - The sidebar is the same in every mode and lives in `sidebar_preferences`.
 *  - A dashboard belongs to one mode and lives in `mode_preferences[mode].dashboard_layout`.
 *  - A mode without its own dashboard shows `dashboard_layout`, the shared starting point.
 * Every write changes exactly one of these.
 */

export const WIDGET_TYPES = ['agenda', 'capture', 'tasks', 'deadlines', 'recent_pages', 'pinned_pages', 'project_shortcuts', 'note', 'links', 'countdown', 'progress'];
/** How many of the six columns a tile takes. */
const SIZES = [2, 3, 4, 6];

export const SIDEBAR_SECTIONS = [
  { id: 'nav_home', label: 'Home', visible: true, locked: true },
  { id: 'nav_pages', label: 'Pages', visible: true },
  { id: 'pages_tree', label: 'Page tree', visible: true },
  { id: 'quick_pinned', label: 'Pinned', visible: true },
  { id: 'nav_automations', label: 'Automations', visible: true },
  { id: 'nav_analytics', label: 'Insights', visible: true },
  { id: 'nav_settings', label: 'Settings', visible: true, locked: true },
];

export const DEFAULT_WIDGETS = [
  { id: 'w-agenda', type: 'agenda', title: 'Calendar', enabled: true, settings: { size: 4 } },
  { id: 'w-capture', type: 'capture', title: 'Jot it down', enabled: true, settings: { size: 2 } },
  { id: 'w-tasks', type: 'tasks', title: 'Tasks', enabled: true, settings: { size: 2, showCompleted: false, limit: 6 } },
  { id: 'w-deadlines', type: 'deadlines', title: 'Deadlines', enabled: true, settings: { size: 2 } },
  { id: 'w-recent-pages', type: 'recent_pages', title: 'Recent pages', enabled: true, settings: { size: 2, limit: 6, mode: 'all' } },
];

export const DEFAULT_INTERFACE = {
  active_mode: 'Personal',
  dashboard_layout: { widgets: DEFAULT_WIDGETS },
  sidebar_preferences: { sections: SIDEBAR_SECTIONS },
  custom_shortcuts: [],
  mode_preferences: {},
};

export const INTERFACE_COLUMNS = `id, workspace_id, user_id, active_mode, dashboard_layout, sidebar_preferences,
  custom_shortcuts, mode_preferences, (previous_settings IS NOT NULL) AS can_undo, updated_at`;

const str = (v, max, fallback) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : fallback);

/** Favourite websites. Only real web addresses, because they are pressed. */
function cleanLinks(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 12).flatMap((l) => {
    if (!isPlainObject(l) || typeof l.url !== 'string' || l.url.length > 500) return [];
    try {
      const url = new URL(l.url);
      return ['http:', 'https:'].includes(url.protocol) ? [{ title: str(l.title, 40, url.hostname.replace(/^www\./, '')), url: url.href }] : [];
    } catch {
      return [];
    }
  });
}

/** Keeps only known widgets and settings. Bad entries are dropped so stored layouts can always be shown. */
export function cleanDashboard(raw) {
  const list = isPlainObject(raw) && Array.isArray(raw.widgets) ? raw.widgets : [];
  const ids = new Set();
  const widgets = [];
  for (const w of list.slice(0, 24)) {
    if (!isPlainObject(w) || !WIDGET_TYPES.includes(w.type)) continue;
    let id = str(w.id, 50, `w-${w.type}`);
    while (ids.has(id)) id = `${id.slice(0, 46)}-${ids.size}`;
    ids.add(id);
    const s = isPlainObject(w.settings) ? w.settings : {};
    const settings = {};
    if (Number.isInteger(s.limit) && s.limit >= 1 && s.limit <= 20) settings.limit = s.limit;
    if (s.mode === 'all' || isModeName(s.mode)) settings.mode = s.mode;
    if (typeof s.showCompleted === 'boolean') settings.showCompleted = s.showCompleted;
    if (SIZES.includes(s.size)) settings.size = s.size;
    if (TONES.includes(s.tone) || (typeof s.tone === 'string' && /^#[0-9a-f]{6}$/i.test(s.tone))) settings.tone = s.tone.toLowerCase();
    if (w.type === 'agenda' && isCountry(s.country)) settings.country = s.country;
    if (w.type === 'note' && typeof s.text === 'string') settings.text = s.text.slice(0, 2000);
    if (w.type === 'countdown' && isDate(s.date)) settings.date = s.date;
    if (w.type === 'links') settings.links = cleanLinks(s.links);
    widgets.push({ id, type: w.type, title: str(w.title, 60, 'Widget'), enabled: w.enabled !== false, settings });
  }
  return { widgets };
}

/** Names used by earlier versions. Anything else is a label the user chose. */
const OLD_LABELS = new Set(["Pages Explorer", "Workspace Pages Tree", "Pinned Shortcuts"]);

/** Known sections only, in the chosen order, with any missing ones added back. */
export function cleanSidebar(raw) {
  const list = isPlainObject(raw) && Array.isArray(raw.sections) ? raw.sections : [];
  const known = new Map(SIDEBAR_SECTIONS.map((s) => [s.id, s]));
  const sections = [];
  for (const s of list) {
    const def = isPlainObject(s) ? known.get(s.id) : null;
    if (!def) continue;
    known.delete(s.id);
    const label = OLD_LABELS.has(s.label) ? def.label : str(s.label, 40, def.label);
    sections.push({ ...def, label, visible: def.locked ? true : s.visible !== false });
  }
  for (const def of known.values()) {
    // Settings stays last; anything else that is new goes just before it.
    const at = def.id === 'nav_settings' ? -1 : sections.findIndex((s) => s.id === 'nav_settings');
    if (at === -1) sections.push({ ...def });
    else sections.splice(at, 0, { ...def });
  }
  return { sections };
}

export function cleanShortcuts(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 20)
    .filter((s) => isPlainObject(s) && typeof s.title === 'string' && typeof s.url === 'string' && /^(https?:\/\/|\/(?!\/))/.test(s.url.trim()))
    .map((s) => ({ title: s.title.slice(0, 100), url: s.url.trim().slice(0, 500), ...(isModeName(s.mode) ? { mode: s.mode } : {}) }));
}

export function cleanModePreferences(raw) {
  if (!isPlainObject(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw).slice(0, 50)
      .filter(([name, value]) => isModeName(name) && isPlainObject(value) && isPlainObject(value.dashboard_layout))
      .map(([name, value]) => [name, { dashboard_layout: cleanDashboard(value.dashboard_layout) }])
  );
}

/** What the client receives: always complete and safe to render, whatever is stored. */
export function presentInterface(row) {
  return {
    ...row,
    dashboard_layout: cleanDashboard(row.dashboard_layout),
    sidebar_preferences: cleanSidebar(row.sidebar_preferences),
    custom_shortcuts: cleanShortcuts(row.custom_shortcuts),
    mode_preferences: cleanModePreferences(row.mode_preferences),
  };
}

export async function readInterface(db, userId) {
  const [row] = await db.query(`SELECT ${INTERFACE_COLUMNS} FROM public.workspace_interface_settings WHERE user_id = $1`, [userId]);
  if (!row) throw notFound('Workspace');
  return presentInterface(row);
}

const SNAPSHOT = `jsonb_build_object('active_mode', active_mode, 'dashboard_layout', dashboard_layout,
  'sidebar_preferences', sidebar_preferences, 'mode_preferences', mode_preferences)`;

/**
 * Changes settings in one statement, so two quick changes cannot overwrite each other.
 *
 * @param {{ activeMode?: string, sidebar?: object, dashboard?: { mode: string, layout: object }, keepPrevious?: boolean }} change
 */
export async function updateInterface(db, userId, { activeMode, sidebar, dashboard, keepPrevious = false }) {
  if (activeMode === undefined && !sidebar && !dashboard) throw badRequest('Nothing to change.');
  const rows = await db.query(
    `UPDATE public.workspace_interface_settings SET
       previous_settings = CASE WHEN $6 THEN ${SNAPSHOT} ELSE previous_settings END,
       active_mode = COALESCE($2, active_mode),
       sidebar_preferences = COALESCE($3::jsonb, sidebar_preferences),
       mode_preferences = CASE WHEN $4::text IS NULL THEN mode_preferences
         ELSE jsonb_set(mode_preferences, ARRAY[$4::text],
           COALESCE(mode_preferences->$4::text, '{}'::jsonb) || jsonb_build_object('dashboard_layout', $5::jsonb)) END,
       updated_at = NOW()
     WHERE user_id = $1 RETURNING ${INTERFACE_COLUMNS}`,
    [
      userId, activeMode ?? null, sidebar ? JSON.stringify(sidebar) : null, dashboard?.mode ?? null,
      dashboard ? JSON.stringify(dashboard.layout) : null, keepPrevious,
    ]
  );
  if (!rows.length) throw badRequest('Your workspace has not been set up yet.', 'no_workspace');
  return presentInterface(rows[0]);
}

export async function undoInterface(db, userId) {
  const rows = await db.query(
    `UPDATE public.workspace_interface_settings SET
       active_mode = previous_settings->>'active_mode',
       dashboard_layout = previous_settings->'dashboard_layout',
       sidebar_preferences = previous_settings->'sidebar_preferences',
       mode_preferences = previous_settings->'mode_preferences',
       previous_settings = NULL, updated_at = NOW()
     WHERE user_id = $1 AND previous_settings IS NOT NULL RETURNING ${INTERFACE_COLUMNS}`,
    [userId]
  );
  if (!rows.length) throw badRequest('There is nothing to undo.', 'nothing_to_undo');
  return presentInterface(rows[0]);
}
