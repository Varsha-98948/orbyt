import { randomBytes } from 'node:crypto';
import { HttpError, badRequest, notFound } from '../lib/http.js';
import { DeliveryError, TemporaryError, webhookUrl } from '../lib/outbound.js';
import { oneOf, text } from '../lib/validate.js';

/** Other websites: ones Orbyt sends to, ones that start a recipe, and calendars that read deadlines. */

export const MAX_CONNECTIONS = 20;
export const newToken = () => randomBytes(24).toString('base64url');
export const TOKEN = /^[A-Za-z0-9_-]{32}$/;

/** What each kind expects, and where its addresses live. */
const KINDS = {
  // Nobody is pinged by what a recipe writes.
  discord: { host: /^(?:\w+\.)?discord(?:app)?\.com$/, path: /^\/api\/webhooks\//, name: 'Discord', body: (m) => ({ content: m.text.slice(0, 2000), allowed_mentions: { parse: [] } }) },
  slack: { host: /^hooks\.slack(?:-gov)?\.com$/, name: 'Slack', body: (m) => ({ text: m.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') }) },
  zapier: { host: /^hooks\.zapier\.com$/, name: 'Zapier' },
  make: { host: /^hook\.(?:[\w-]+\.)?make\.com$/, name: 'Make' },
  ifttt: { host: /^maker\.ifttt\.com$/, name: 'IFTTT', body: (m) => ({ value1: m.text, value2: m.recipe, value3: m.date }) },
  n8n: { name: 'n8n' },
  custom: { name: 'this website' },
};

const hide = (url) => {
  const { host, pathname, search } = new URL(url);
  return `${host}/…${(pathname + search).slice(-4)}`;
};
const COLUMNS = 'id, kind, name, url, created_at, last_used_at, last_error';
/** The address itself never goes back to the browser. */
const present = ({ url, ...rest }) => ({ ...rest, address: hide(url) });

export const listConnections = async (db, userId) =>
  (await db.query(`SELECT ${COLUMNS} FROM public.workspace_connections WHERE user_id = $1 ORDER BY created_at, id`, [userId])).map(present);

function checkUrl(kind, value) {
  const url = webhookUrl(value);
  const { host, path, name } = KINDS[kind];
  const at = new URL(url);
  if ((host && !host.test(at.hostname)) || (path && !path.test(at.pathname))) throw badRequest(`That doesn’t look like ${/^[AEIO]/.test(name) ? 'an' : 'a'} ${name} webhook address.`);
  return url;
}

export async function addConnection(db, userId, body) {
  const kind = oneOf(body.kind, Object.keys(KINDS), 'Website');
  const url = checkUrl(kind, body.url);
  const [row] = await db.query(
    `INSERT INTO public.workspace_connections (user_id, kind, name, url)
     SELECT $1, $2, $3, $4 WHERE (SELECT COUNT(*) FROM public.workspace_connections WHERE user_id = $1) < ${MAX_CONNECTIONS} RETURNING ${COLUMNS}`,
    [userId, kind, text(body.name, 'Name', 60), url]
  );
  if (!row) throw badRequest(`You can have up to ${MAX_CONNECTIONS} connections.`, 'connection_limit');
  return present(row);
}

export async function updateConnection(db, userId, id, body) {
  const [current] = await db.query('SELECT kind FROM public.workspace_connections WHERE id = $1 AND user_id = $2', [id, userId]);
  if (!current) throw notFound('Connection');
  const [row] = await db.query(
    `UPDATE public.workspace_connections SET name = COALESCE($3, name), url = COALESCE($4, url), last_error = CASE WHEN $4::text IS NULL THEN last_error END
     WHERE id = $1 AND user_id = $2 RETURNING ${COLUMNS}`,
    [id, userId, body.name === undefined ? null : text(body.name, 'Name', 60), body.url ? checkUrl(current.kind, body.url) : null]
  );
  return present(row);
}

export async function removeConnection(db, userId, id) {
  const rows = await db.query('DELETE FROM public.workspace_connections WHERE id = $1 AND user_id = $2 RETURNING id', [id, userId]);
  if (!rows.length) throw notFound('Connection');
}

/**
 * Sends one message, in the shape that website expects.
 * @param {(url: string, body: object) => Promise<void>} send
 * @param {{ text: string, recipe: string, mode: string, date: string }} message
 */
export async function deliver(db, send, userId, id, message) {
  const [c] = await db.query('SELECT kind, name, url FROM public.workspace_connections WHERE id = $1 AND user_id = $2', [id, userId]);
  if (!c) throw new DeliveryError('The website to send to is no longer connected.');
  const note = (error) => db.query('UPDATE public.workspace_connections SET last_used_at = NOW(), last_error = $3 WHERE id = $1 AND user_id = $2', [id, userId, error]);
  try {
    await send(c.url, KINDS[c.kind].body?.(message) ?? message);
  } catch (err) {
    if (err instanceof DeliveryError || err instanceof TemporaryError) await note(err.message);
    throw err;
  }
  await note(null);
  return c;
}

export async function testConnection(db, send, userId, id, date) {
  try {
    await deliver(db, send, userId, id, { text: 'Hello from Orbyt. This connection works.', recipe: 'Test', mode: '', date });
  } catch (err) {
    if (err instanceof DeliveryError || err instanceof TemporaryError) throw new HttpError(502, 'delivery_failed', err.message);
    throw err;
  }
  return listConnections(db, userId);
}

// Recipes started by another website

const MAX_WAITING = 20;
const MAX_VALUES = 30;

/** Keeps the simple values of whatever was sent, one level deep, so steps can use them. */
export function readPayload(body, type) {
  let data = null;
  if (/json/i.test(type) || /^\s*[{[]/.test(body)) {
    try {
      data = JSON.parse(body);
    } catch {
      throw badRequest('The body is not valid JSON.');
    }
  } else if (/x-www-form-urlencoded/i.test(type)) data = Object.fromEntries(new URLSearchParams(body));
  if (typeof data === 'string') body = data;
  const input = {};
  const add = (key, value) => {
    const name = key.toLowerCase().replace(/[^a-z0-9_.]/g, '_').slice(0, 60);
    if (name && !Object.hasOwn(input, name) && Object.keys(input).length < MAX_VALUES && ['string', 'number', 'boolean'].includes(typeof value)) input[name] = String(value).replaceAll('\u0000', '').slice(0, 2000);
  };
  if (data && typeof data === 'object') {
    for (const [key, value] of Object.entries(data)) add(key, value);
    for (const [key, value] of Object.entries(data)) if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) add(`${key}.${k}`, v);
  } else if (body.trim()) add('text', body.trim());
  input.text ??= input.content ?? input.message ?? input.title ?? input.value1 ?? '';
  return input;
}

/** Puts a run in the queue. The answer is the same for an unknown address and a recipe that is off. */
export async function receiveHook(db, token, input) {
  const [recipe] = TOKEN.test(token)
    ? await db.query(
      `SELECT r.id, r.workspace_id, r.user_id, r.mode, (SELECT COUNT(*)::int FROM public.workspace_recipe_runs q WHERE q.recipe_id = r.id AND q.status = 'queued') AS waiting
       FROM public.workspace_recipe_hooks h JOIN public.workspace_recipes r ON r.id = h.recipe_id WHERE h.token = $1 AND r.enabled AND r.trigger_type = 'webhook'`,
      [token]
    )
    : [];
  if (!recipe) throw notFound('Recipe');
  if (recipe.waiting >= MAX_WAITING) throw new HttpError(429, 'busy', 'This recipe has too many calls waiting. Try again in a minute.', { retryAfter: 60 });
  await db.query(
    `INSERT INTO public.workspace_recipe_runs (recipe_id, workspace_id, user_id, status, trigger_type, mode, started_at, input)
     VALUES ($1, $2, $3, 'queued', 'webhook', $4, NOW(), $5::jsonb)`,
    [recipe.id, recipe.workspace_id, recipe.user_id, recipe.mode, JSON.stringify(input)]
  );
}

// Calendar

export async function calendarFeed(db, token) {
  const [feed] = TOKEN.test(token) ? await db.query('SELECT f.user_id, w.name FROM public.workspace_calendar_feeds f JOIN public.workspaces w ON w.user_id = f.user_id WHERE f.token = $1', [token]) : [];
  if (!feed) throw notFound('Calendar');
  const deadlines = await db.query(
    `SELECT id, title, mode, status, to_char(due_date, 'YYYYMMDD') AS day, to_char(due_date + 1, 'YYYYMMDD') AS next, to_char(updated_at AT TIME ZONE 'UTC', 'YYYYMMDD"T"HH24MISS"Z"') AS changed
     FROM public.workspace_deadlines WHERE user_id = $1 AND due_date > CURRENT_DATE - 180 ORDER BY due_date LIMIT 1000`,
    [feed.user_id]
  );
  const clean = (s) => s.replace(/\\/g, '\\\\').replace(/[;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
  /** A line may have 75 bytes. The rest goes on the next one, after a space. */
  const fold = (line) => {
    const out = [''];
    let size = 0;
    for (const ch of line) {
      const n = Buffer.byteLength(ch);
      if (size + n > 74) { out.push(' '); size = 1; }
      out[out.length - 1] += ch;
      size += n;
    }
    return out.join('\r\n');
  };
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Orbyt//Deadlines//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${clean(feed.name)}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H',
    ...deadlines.flatMap((d) => [
      'BEGIN:VEVENT', `UID:${d.id}@orbyt`, `DTSTAMP:${d.changed}`, `DTSTART;VALUE=DATE:${d.day}`, `DTEND;VALUE=DATE:${d.next}`,
      `SUMMARY:${clean(`${d.status === 'completed' ? '✓ ' : ''}${d.title}`)}`, `CATEGORIES:${clean(d.mode)}`, 'TRANSP:TRANSPARENT', 'END:VEVENT',
    ]),
    'END:VCALENDAR', '',
  ].map(fold).join('\r\n');
}
