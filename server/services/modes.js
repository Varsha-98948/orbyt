import { HttpError, badRequest, notFound } from '../lib/http.js';
import { emoji, mode } from '../lib/validate.js';

/**
 * A mode belongs to one user and is known by its name. Tables that point at a mode follow a
 * rename through the database; names inside saved settings and recipes are rewritten here.
 */

/** Always there, and where the contents of a deleted mode go. */
export const HOME_MODE = 'Personal';
export const MAX_MODES = 12;
/** Ready-made colours and signs. Anyone can also use a colour of their own, as #rrggbb, or any emoji. */
export const TONES = ['indigo', 'rose', 'amber', 'green', 'violet', 'teal', 'coral', 'sky', 'lime', 'silver'];
export const SYMBOLS = ['bands', 'crescent', 'ring', 'moon', 'star', 'comet', 'twins', 'burst', 'eclipse', 'orbit'];

export const MODES_QUERY = `SELECT name, tone, symbol, EXISTS (SELECT 1 FROM public.workspace_mode_members s WHERE s.user_id = m.user_id AND s.mode = m.name) AS shared
  FROM public.workspace_modes m WHERE user_id = $1 ORDER BY position, created_at, name`;
export const listModes = (db, userId) => db.query(MODES_QUERY, [userId]);

export const ADD_HOME_MODE = `
  INSERT INTO public.workspace_modes (user_id, name, tone, symbol) SELECT user_id, '${HOME_MODE}', 'rose', 'crescent'
  FROM public.workspaces WHERE user_id = $1 ON CONFLICT DO NOTHING`;

/** Refuses names of modes the user does not have, for places the database does not check by itself. */
export async function requireModes(db, userId, names) {
  const wanted = [...new Set(names.filter(Boolean))];
  if (!wanted.length) return;
  const rows = await db.query('SELECT name FROM public.workspace_modes WHERE user_id = $1 AND name = ANY($2::text[])', [userId, wanted]);
  const missing = wanted.find((w) => !rows.some((r) => r.name === w));
  if (missing) throw badRequest(`You don’t have a mode called “${missing}”.`, 'unknown_mode');
}

/** A mode the user has: the wanted one, or Personal. */
export async function modeOrHome(db, userId, wanted) {
  const rows = await db.query('SELECT 1 FROM public.workspace_modes WHERE user_id = $1 AND name = $2', [userId, wanted]);
  return rows.length ? wanted : HOME_MODE;
}

export function tone(value) {
  if (TONES.includes(value)) return value;
  if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) return value.toLowerCase();
  throw badRequest('That colour is not valid.');
}
function symbol(value) {
  if (SYMBOLS.includes(value)) return value;
  const picked = emoji(value);
  if (!picked) throw badRequest('Pick a symbol or an emoji for the mode.');
  return picked;
}

/** The app has a space of its own called this. */
function freeName(value) {
  const name = mode(value);
  if (name.toLowerCase() === 'shared') throw badRequest('“Shared” is already the place for pages people share with you. Choose another name.');
  return name;
}

/** @param {any} err */
function nameTaken(err) {
  if (err?.code === '23505') return badRequest('You already have a mode with that name.', 'mode_exists');
  return err;
}

export async function createMode(db, userId, body) {
  const name = freeName(body.name);
  const style = [tone(body.tone), symbol(body.symbol)];
  try {
    const rows = await db.query(
      `INSERT INTO public.workspace_modes (user_id, name, tone, symbol, position)
       SELECT $1, $2, $3, $4, COALESCE(MAX(position), 0) + 1 FROM public.workspace_modes WHERE user_id = $1
       HAVING COUNT(*) < ${MAX_MODES} RETURNING name`,
      [userId, name, ...style]
    );
    if (!rows.length) throw new HttpError(400, 'mode_limit', `You can have up to ${MAX_MODES} modes.`);
  } catch (err) {
    throw nameTaken(err);
  }
  return listModes(db, userId);
}

/** Statements that replace a mode's name inside saved settings and recipes. */
function renameInside(userId, from, to) {
  // How Postgres writes these pairs. A quote inside someone's text is escaped, so text can never match.
  const pairs = ['mode', 'active_mode', 'target_mode'].map((key) => [`"${key}": ${JSON.stringify(from)}`, `"${key}": ${JSON.stringify(to)}`]);
  const swap = (column) => `replace(replace(replace(${column}::text, $4, $5), $6, $7), $8, $9)::jsonb`;
  /** Moves the saved home screen along. When its new mode already has one, that one stays. */
  const rekey = (column) => `(CASE WHEN ${column} ? $2 THEN jsonb_build_object($3::text, ${column}->$2) || (${column} - $2) ELSE ${column} END)`;
  const params = [userId, from, to, ...pairs.flat()];
  return [
    {
      text: `UPDATE public.workspace_interface_settings SET
               dashboard_layout = ${swap('dashboard_layout')}, custom_shortcuts = ${swap('custom_shortcuts')},
               mode_preferences = ${swap(rekey('mode_preferences'))},
               previous_settings = CASE WHEN previous_settings IS NULL THEN NULL
                 ELSE ${swap(`(previous_settings || jsonb_build_object('mode_preferences', ${rekey(`COALESCE(previous_settings->'mode_preferences', '{}'::jsonb)`)}))`)} END
             WHERE user_id = $1`,
      params,
    },
    {
      text: `UPDATE public.workspace_recipes SET actions = ${swap('actions')}, conditions = replace(conditions::text, $10, $11)::jsonb
             WHERE user_id = $1 AND $2 <> $3`,
      params: [...params, `{"field": "mode", "value": ${JSON.stringify(from)}`, `{"field": "mode", "value": ${JSON.stringify(to)}`],
    },
  ];
}

export async function updateMode(db, userId, current, body) {
  const [row] = await db.query('SELECT name, tone, symbol FROM public.workspace_modes WHERE user_id = $1 AND name = $2', [userId, current]);
  if (!row) throw notFound('Mode');
  const name = body.name === undefined || body.name === row.name ? row.name : freeName(body.name);
  if (current === HOME_MODE && name !== HOME_MODE) throw badRequest('Personal keeps its name. You can change its colour and symbol.');
  const style = [body.tone === undefined ? row.tone : tone(body.tone), body.symbol === undefined ? row.symbol : symbol(body.symbol)];
  try {
    await db.transaction([
      { text: 'UPDATE public.workspace_modes SET name = $3, tone = $4, symbol = $5 WHERE user_id = $1 AND name = $2', params: [userId, current, name, ...style] },
      ...(name === current ? [] : renameInside(userId, current, name)),
    ]);
  } catch (err) {
    throw nameTaken(err);
  }
  return listModes(db, userId);
}

/** Removes a mode. Everything in it moves to Personal. */
export async function deleteMode(db, userId, name) {
  if (name === HOME_MODE) throw badRequest('Personal is always there. It can’t be deleted.');
  const [found] = await db.query('SELECT 1 FROM public.workspace_modes WHERE user_id = $1 AND name = $2', [userId, name]);
  if (!found) throw notFound('Mode');
  const params = [userId, name, HOME_MODE];
  const move = (table, column) => ({ text: `UPDATE public.${table} SET ${column} = $3 WHERE user_id = $1 AND ${column} = $2`, params });
  await db.transaction([
    move('workspace_pages', 'mode'), move('workspace_deadlines', 'mode'), move('workspace_recipes', 'mode'),
    move('workspace_interface_settings', 'active_mode'),
    ...renameInside(userId, name, HOME_MODE),
    // Friends lose the mode, so the invitation leaves their news too.
    {
      text: `DELETE FROM public.workspace_notifications n USING public.workspace_mode_members m
             WHERE m.user_id = $1 AND m.mode = $2 AND n.once = 'mode_invite:' || m.id`,
      params: [userId, name],
    },
    { text: 'DELETE FROM public.workspace_modes WHERE user_id = $1 AND name = $2', params: [userId, name] },
  ]);
  return listModes(db, userId);
}

export async function orderModes(db, userId, names) {
  if (!Array.isArray(names) || names.length > MAX_MODES || names.some((n) => typeof n !== 'string')) throw badRequest('The order is not valid.');
  await db.query(
    `UPDATE public.workspace_modes m SET position = o.at FROM unnest($2::text[]) WITH ORDINALITY AS o(name, at)
     WHERE m.user_id = $1 AND m.name = o.name`,
    [userId, names]
  );
  return listModes(db, userId);
}
