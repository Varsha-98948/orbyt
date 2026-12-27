import { HttpError, isUuid } from './http.js';

/** How long a carried-out change is remembered. Without its record, repeating one is still harmless for all but a tick. */
export const REMEMBER_DAYS = 90;

/**
 * The id a change carries when it may be sent more than once. `again` marks a second or later try,
 * the only time that looking it up is worth a query.
 * @param {import('node:http').IncomingMessage} req
 */
export function operationOf(req) {
  const id = req.headers['x-operation-id'];
  return req.method !== 'GET' && typeof id === 'string' && isUuid(id) ? { id, again: req.headers['x-operation-again'] === '1' } : null;
}

export async function wasCarriedOut(db, userId, id) {
  return (await db.query('SELECT 1 FROM public.workspace_operations WHERE user_id = $1 AND id = $2', [userId, id])).length > 0;
}

export async function rememberOperation(db, userId, id) {
  await db.query('INSERT INTO public.workspace_operations (user_id, id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [userId, id]);
}

const plain = (v) => (typeof v === 'string' ? v.trim() : (v ?? null));

/**
 * Refuses a change that would overwrite something newer. `base` holds what the device saw before the change;
 * a field that has become something else since then is a conflict for the person to settle.
 * @param {unknown} base
 * @param {Record<string, unknown>} changes
 * @param {Record<string, unknown>} current
 */
export function refuseIfNewer(base, changes, current) {
  if (!base || typeof base !== 'object') return;
  const newer = Object.keys(changes).filter((k) => k in base && plain(current[k]) !== plain(base[k]) && plain(current[k]) !== plain(changes[k]));
  if (newer.length) {
    throw new HttpError(409, 'changed_elsewhere', 'This was changed somewhere else in the meantime.', { current: Object.fromEntries(newer.map((k) => [k, current[k]])) });
  }
}
