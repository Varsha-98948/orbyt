import { MODES } from '../lib/validate.js';
import { WEEKDAYS, addDays, isDate, weekdayOf } from '../lib/dates.js';

/**
 * Turns a typed or spoken command into one of the app's existing actions. This is pattern
 * matching, not a language model: anything it does not recognise is declined, and anything that
 * deletes or replaces something must be confirmed by the user.
 */

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DAY = 'sunday|monday|tuesday|wednesday|thursday|friday|saturday';
const MONTH = MONTHS.map((m) => `${m}|${m.slice(0, 3)}`).join('|');
const DATE_PHRASE = [
  'today', 'tomorrow', 'next\\s+week', 'next\\s+month', 'end\\s+of\\s+(?:the\\s+)?month', '\\d{4}-\\d{2}-\\d{2}',
  '(?:in\\s+)?\\d{1,3}\\s+(?:days?|weeks?|months?)', `(?:next\\s+|this\\s+)?(?:${DAY})`,
  `(?:${MONTH})\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?`, `\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${MONTH})(?:\\s+\\d{4})?`,
].join('|');
const DATE_AT_END = new RegExp(`(?:^|\\s+)(?:(?:is\\s+)?due\\s+)?(?:(?:for|on|by|in|before|due)\\s+)?(${DATE_PHRASE})\\s*$`, 'i');
const DATE_AT_START = new RegExp(`^(?:(?:for|on|by|due|before)\\s+)?(${DATE_PHRASE})(?=\\s|$)\\s*`, 'i');

function addMonths(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}

/** @param {string} raw @param {string} today */
export function parseDatePhrase(raw, today) {
  const s = (raw || '').toLowerCase().trim().replace(/\s+/g, ' ');
  if (!s) return null;
  if (s === 'today') return today;
  if (s === 'tomorrow') return addDays(today, 1);
  if (s === 'next week') return addDays(today, 7);
  if (s === 'next month') return addMonths(today, 1);
  if (/^end of (the )?month$/.test(s)) return addDays(`${addMonths(`${today.slice(0, 7)}-01`, 1)}`, -1);
  if (isDate(s)) return s;
  const amount = /^(?:in )?(\d{1,3}) (day|week|month)s?$/.exec(s);
  if (amount) {
    const n = Number(amount[1]);
    return amount[2] === 'month' ? addMonths(today, n) : addDays(today, n * (amount[2] === 'week' ? 7 : 1));
  }
  const weekday = new RegExp(`^(next |this )?(${DAY})$`).exec(s);
  if (weekday) {
    const target = WEEKDAYS.findIndex((d) => d.toLowerCase() === weekday[2]);
    if (weekday[1] === 'next ') {
      // "Next Friday" is the Friday of next week, with weeks starting on Monday.
      const daysToNextMonday = 7 - ((weekdayOf(today) + 6) % 7);
      return addDays(today, daysToNextMonday + ((target + 6) % 7));
    }
    return addDays(today, (target - weekdayOf(today) + 7) % 7 || 7);
  }
  const md = new RegExp(`^(${MONTH}) (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?$`).exec(s);
  const dm = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)? (${MONTH})(?: (\\d{4}))?$`).exec(s);
  const [name, day, year] = md ? [md[1], md[2], md[3]] : dm ? [dm[2], dm[1], dm[3]] : [];
  if (name) {
    const month = MONTHS.findIndex((m) => m.startsWith(name.slice(0, 3))) + 1;
    const make = (y) => `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const date = make(year ?? today.slice(0, 4));
    if (!isDate(date)) return null;
    return !year && date < today ? make(Number(today.slice(0, 4)) + 1) : date;
  }
  return null;
}

/** Text inside quotes is taken literally. Apostrophes inside words are not quotes. */
const quoted = (s) => /(?:^|\s)["“”'‘]([^"“”]+?)["“”'’](?=\s|$|[.,!?])/.exec(s)?.[1]?.trim() || null;

const reply = (intent, actionId, interpretedText, parameters = {}, more = {}) => ({
  ok: true, intent, actionId, clarificationNeeded: false, interpretedText, parameters, requiresConfirmation: false, destructive: false, ...more,
});
const ask = (intent, actionId, clarificationPrompt, parameters = {}, more = {}) =>
  reply(intent, actionId, clarificationPrompt, parameters, { clarificationNeeded: true, clarificationPrompt, ...more });
const decline = (intent, error) => ({ ok: false, intent, error });

/**
 * Finds one item by name: an exact match first, then a single item containing every word asked for.
 * @returns {{ match?: any, several?: any[] }}
 */
export function findByName(items, wanted, nameOf) {
  const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const target = norm(wanted);
  if (!target) return {};
  const exact = items.filter((i) => norm(nameOf(i)) === target);
  if (exact.length) return exact.length === 1 ? { match: exact[0] } : { several: exact };
  if (target.length < 3) return {};
  const words = target.split(' ');
  const near = items.filter((i) => {
    const have = norm(nameOf(i)).split(' ');
    return words.every((w) => have.some((h) => h === w || (w.length >= 4 && h.startsWith(w))));
  });
  return near.length === 1 ? { match: near[0] } : near.length ? { several: near } : {};
}

const listNames = (items, nameOf) => items.slice(0, 4).map((i) => `“${nameOf(i)}”`).join(', ');

/** Removes a trailing "in Work mode" and reports the mode. Bare words such as "Work Log" stay in the title. */
function takeMode(s) {
  const m = /\s+(?:in|to|under|for)\s+(?:the\s+|my\s+)?(work|personal|study|projects?)(\s+mode)?\s*$/i.exec(s);
  if (!m) return { rest: s, mode: null };
  const mode = MODES.find((x) => x.toLowerCase().startsWith(m[1].toLowerCase().replace(/s$/, '')));
  return { rest: s.slice(0, m.index).trim(), mode };
}

function takeDate(s, today) {
  for (const re of [DATE_AT_END, DATE_AT_START]) {
    const m = re.exec(s);
    const date = m && parseDatePhrase(m[1], today);
    if (date) return { rest: (s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)).trim(), date };
  }
  return { rest: s, date: null };
}

const tidyTitle = (s) => s.replace(/^(?:called|named|titled|with\s+title|about|for|to)\s+/i, '').replace(/^["“'‘]|["”'’]$/g, '').replace(/[\s,;:]+$/, '').trim();

/**
 * @param {string} input
 * @param {{ activeMode: string, today: string, pages: any[], deadlines: any[], recipes: any[], blueprints: any[] }} context
 */
export function interpretCommand(input, { activeMode, today, pages = [], deadlines = [], recipes = [], blueprints = [] }) {
  const clean = (input || '').trim().replace(/\s+/g, ' ').replace(/[.!?]+$/, '').replace(/^(?:please|can you|could you|hey orbyt,?|orbyt,?)\s+/i, '');
  if (!clean) return decline('unsupported', 'Type a command, such as “Create a page called Sprint planning”.');
  let m;

  // Switch mode
  if ((m = /^(?:switch|change|go|move)(?:\s+(?:my\s+)?mode)?\s+to\s+(?:the\s+)?(work|personal|study|projects?)(?:\s+mode)?$/i.exec(clean)) ||
      (m = /^(work|personal|study|projects?)\s+mode$/i.exec(clean))) {
    const mode = MODES.find((x) => x.toLowerCase().startsWith(m[1].toLowerCase().replace(/s$/, '')));
    return reply('switch_mode', `mode:switch-${mode.toLowerCase()}`, `Switch to ${mode}`, { mode });
  }
  if (/^(?:switch|change)\s+(?:my\s+)?mode$/i.test(clean)) return ask('switch_mode', 'mode:switch', 'Which mode: Work, Personal, Study or Projects?');

  // Create page
  if ((m = /^(?:create|make|add|new|start|write)\s+(?:an?\s+|the\s+)?(?:new\s+)?(?:page|note|document|doc)\b\s*(.*)$/i.exec(clean))) {
    const literal = quoted(m[1]);
    const { rest, mode } = takeMode(literal ? ` ${m[1].replace(/["“'‘].*["”'’]/, '')}` : ` ${m[1]}`);
    const title = literal ?? tidyTitle(rest.trim());
    const target = mode ?? activeMode;
    if (!title) return ask('create_page', 'page:create', 'What should the page be called?', { mode: target });
    return reply('create_page', 'page:create', `Create page “${title}” in ${target}`, { title: title.slice(0, 200), mode: target });
  }

  // Create deadline
  if ((m = /^(?:create|add|new|set|make)\s+(?:an?\s+|the\s+)?(?:new\s+)?(?:deadline|milestone|due\s+date)\b\s*(.*)$/i.exec(clean))) {
    const literal = quoted(m[1]);
    const withoutTitle = literal ? m[1].replace(/["“'‘].*["”'’]/, ' ').replace(/\b(?:called|named|titled)\b/i, ' ').replace(/\s+/g, ' ').trim() : m[1];
    const first = takeMode(` ${withoutTitle}`);
    const dated = takeDate(first.rest.trim(), today);
    const second = first.mode ? { rest: dated.rest, mode: first.mode } : takeMode(` ${dated.rest}`);
    const title = literal ?? tidyTitle(second.rest.trim());
    const mode = second.mode ?? activeMode;
    if (!title) return ask('create_deadline', 'task:create-deadline', 'What is the deadline for?', { mode, ...(dated.date ? { due_date: dated.date } : {}) });
    if (!dated.date) return ask('create_deadline', 'task:create-deadline', `When is “${title}” due? For example: Friday, next month or 12 March.`, { title, mode });
    return reply('create_deadline', 'task:create-deadline', `Create deadline “${title}” for ${dated.date} in ${mode}`, { title: title.slice(0, 200), due_date: dated.date, mode });
  }

  // Add task
  if ((m = /^(?:add|create|new)\s+(?:an?\s+)?(?:new\s+)?(?:task|to-?do|checklist\s+item)\b\s*(.*)$/i.exec(clean)) || (m = /^remind\s+me\s+(to\s+.+)$/i.exec(clean))) {
    const content = quoted(m[1]) ?? tidyTitle(m[1]);
    if (!content) return ask('add_task', 'task:add-checklist-item', 'What is the task?');
    return reply('add_task', 'task:add-checklist-item', `Add task “${content}” to the open page`, { content: content.slice(0, 500) });
  }

  // Open views. Checked before search, because "show my blueprints" is not a search.
  const view = (words) => new RegExp(`^(?:(?:show|open|view|see|go\\s+to|list|display)\\s+(?:me\\s+)?(?:my\\s+|the\\s+)?(?:page\\s+|workspace\\s+|available\\s+)?)?(?:${words})$`, 'i').test(clean);
  if (view('blueprints?')) return reply('open_blueprints', 'blueprint:open-view', 'Open Blueprints');
  if (view('home|dashboard')) return reply('navigate_dashboard', 'nav:go-dashboard', 'Go to Home');
  if (view('automations?|recipes?')) return reply('navigate_automations', 'automation:open-view', 'Open Automations');
  if (view('settings|account')) return reply('navigate_settings', 'nav:open-settings', 'Open Settings');
  if (view('insights|analytics|stats|statistics|metrics')) return reply('view_analytics', 'workspace:view-analytics', 'Open Insights');
  if (view('history|revisions?|versions?|revision\\s+history|version\\s+history')) return reply('view_revisions', 'page:view-history', 'Open page history');
  if (view('backlinks|references|connections|linked\\s+references')) return reply('view_backlinks', 'page:view-backlinks', 'Show what links to this page');

  // Apply blueprint
  if ((m = /^(?:apply|use|load)\s+(?:the\s+|my\s+)?(?:workspace\s+)?blueprint\b\s*(.*)$/i.exec(clean)) || (m = /^(?:apply|use|load)\s+(?:the\s+|my\s+)?(.+?)\s+blueprint$/i.exec(clean))) {
    const name = quoted(m[1]) ?? tidyTitle(m[1]);
    if (!name) return ask('apply_blueprint', 'blueprint:open-view', 'Which blueprint should be applied?', {}, { requiresConfirmation: true });
    const { match, several } = findByName(blueprints, name, (b) => b.name);
    if (several) return decline('apply_blueprint', `Several blueprints match: ${listNames(several, (b) => b.name)}. Use the full name.`);
    if (!match) return decline('apply_blueprint', `There is no blueprint called “${name}”.`);
    return reply('apply_blueprint', `blueprint:apply-${match.id}`, `Apply “${match.name}”. This replaces your ${match.target_mode} dashboard and sidebar`,
      { blueprint_id: match.id, blueprint_name: match.name }, { blueprintId: match.id, requiresConfirmation: true });
  }

  // Run recipe
  if ((m = /^(?:run|execute|trigger|start)\s+(?:the\s+|my\s+)?(?:recipe|automation)\b\s*(.*)$/i.exec(clean)) || (m = /^(?:run|execute|trigger|start)\s+(?:the\s+|my\s+)?(.+?)(?:\s+(?:recipe|automation))?$/i.exec(clean))) {
    const name = quoted(m[1]) ?? tidyTitle(m[1]);
    if (!name) return ask('run_recipe', 'automation:open-view', 'Which recipe should run?');
    const { match, several } = findByName(recipes, name, (r) => r.name);
    if (several) return decline('run_recipe', `Several recipes match: ${listNames(several, (r) => r.name)}. Use the full name.`);
    if (!match) return decline('run_recipe', `There is no enabled recipe called “${name}”.`);
    return reply('run_recipe', `automation:recipe-${match.id}`, `Run “${match.name}”`, { recipe_id: match.id, recipe_name: match.name }, { recipeId: match.id, requiresConfirmation: true });
  }

  // Delete page or deadline
  if ((m = /^(?:delete|remove|erase|trash)\s+(?:the\s+|my\s+)?(page|document|note|deadline|milestone)\b\s*(.*)$/i.exec(clean))) {
    const isPage = !/deadline|milestone/i.test(m[1]);
    const intent = isPage ? 'delete_page' : 'delete_deadline';
    const what = isPage ? 'page' : 'deadline';
    const flags = { requiresConfirmation: true, destructive: true };
    const name = quoted(m[2]) ?? tidyTitle(m[2]);
    if (!name) return ask(intent, isPage ? 'page:delete' : undefined, `Which ${what} should be deleted?`, {}, flags);
    const { match, several } = findByName(isPage ? pages : deadlines, name, (x) => x.title);
    if (several) return decline(intent, `Several ${what}s match: ${listNames(several, (x) => x.title)}. Nothing was deleted. Use the full title.`);
    if (!match) return decline(intent, `There is no ${what} called “${name}”. Nothing was deleted.`);
    return isPage
      ? reply(intent, `page:delete-${match.id}`, `Move “${match.title}” and its sub-pages to the trash`, { page_id: match.id, page_title: match.title }, { pageId: match.id, ...flags })
      : reply(intent, undefined, `Delete the deadline “${match.title}”`, { deadline_id: match.id, deadline_title: match.title }, { deadlineId: match.id, ...flags });
  }

  // Search
  if ((m = /^(?:search|find|look\s*up|look\s+for|show\s+me)\b\s*(.*)$/i.exec(clean))) {
    const query = quoted(m[1]) ?? m[1].replace(/^(?:for\s+)?(?:my\s+|the\s+|all\s+)?(?:notes?|pages?|items|content|tasks?)?\s*(?:about|for|on|called|named)?\s*/i, '').trim();
    if (!query) return ask('search_content', 'nav:search-pages', 'What should I search for?');
    return reply('search_content', 'nav:search-pages', `Search for “${query}”`, { query });
  }

  return decline('unsupported', `I can’t do “${clean.slice(0, 80)}” yet. Try “Create a page called Sprint planning”, “Add a deadline Launch on Friday” or “Find notes about budget”.`);
}
