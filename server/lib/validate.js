import { badRequest, isUuid } from './http.js';
import { isDate } from './dates.js';

/** Starts with a letter or digit, and holds nothing that needs escaping where names are stored inside JSON. */
const MODE_NAME = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} &'’._+-]{0,23}$/u;
export const BLOCK_TYPES = ['paragraph', 'heading', 'bulleted_list', 'numbered_list', 'checklist', 'code', 'toggle', 'quote', 'callout', 'divider', 'table'];
const MAX_INDENT = 6;
export const LIMITS = { title: 200, blocks: 2000, blockContent: 100_000 };

/** Required text: trimmed, non-empty and within the limit. */
export function text(value, label, max = LIMITS.title) {
  if (typeof value !== 'string' || !value.trim()) throw badRequest(`${label} is required.`);
  const v = value.trim();
  if (v.length > max) throw badRequest(`${label} must be ${max} characters or fewer.`);
  return v;
}

/** Optional text: undefined stays undefined. */
export function optionalText(value, label, max) {
  if (value === undefined) return undefined;
  if (value === null) return '';
  if (typeof value !== 'string') throw badRequest(`${label} must be text.`);
  if (value.trim().length > max) throw badRequest(`${label} must be ${max} characters or fewer.`);
  return value.trim();
}

/** The name of a mode. Whether the user has it is for the database to say. */
export const isModeName = (v) => typeof v === 'string' && v === v.trim() && MODE_NAME.test(v) && v.toLowerCase() !== 'all';

export function mode(value, fallback) {
  if (value === undefined || value === null || value === '') {
    if (fallback !== undefined) return fallback;
    throw badRequest('Choose a mode.');
  }
  const name = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').normalize() : value;
  if (!isModeName(name)) throw badRequest('A mode name has up to 24 letters, digits or spaces, and can’t be “All”.');
  return name;
}

export function date(value, label = 'Date') {
  if (!isDate(value)) throw badRequest(`${label} must be a valid date.`);
  return value;
}

export function uuid(value, label) {
  if (!isUuid(value)) throw badRequest(`${label} is not valid.`);
  return value;
}

export function oneOf(value, allowed, label) {
  if (!allowed.includes(value)) throw badRequest(`${label} must be one of: ${allowed.join(', ')}.`);
  return value;
}

const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
/** One visible character. Cutting by code unit would break compound emoji. */
export function icon(value, fallback = '📄') {
  if (typeof value !== 'string' || !value.trim()) return fallback;
  const [first] = segmenter.segment(value.trim());
  return first.segment.length <= 32 ? first.segment : fallback;
}

/** Exactly one emoji, flags and keycaps included. Anything else gives null. */
export function emoji(value) {
  if (typeof value !== 'string' || value.length > 32) return null;
  const [first, second] = segmenter.segment(value.trim());
  return first && !second && /\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|\u20e3/u.test(first.segment) ? first.segment : null;
}

export const isPlainObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** Only the block properties the editor understands. */
export function blockProperties(type, raw) {
  const p = isPlainObject(raw) ? raw : {};
  // How deep a block sits. Left out at the top level.
  const at = Number.isInteger(p.indent) && p.indent > 0 ? { indent: Math.min(p.indent, MAX_INDENT) } : {};
  if (type === 'heading') return { level: [1, 2, 3].includes(p.level) ? p.level : 2, ...at };
  if (type === 'checklist') return { checked: p.checked === true, ...at };
  if (type === 'code') return { language: typeof p.language === 'string' ? p.language.slice(0, 30) : 'plaintext', ...at };
  if (type === 'toggle') return { open: p.open !== false, ...at };
  if (type === 'callout') return { icon: icon(p.icon, '💡'), ...at };
  if (type === 'table') return { header: p.header !== false, ...at };
  return at;
}

/**
 * Validates a full page of blocks. Rejects rather than trims, so content is never lost silently.
 * @param {unknown} raw
 */
export function blocks(raw) {
  if (!Array.isArray(raw)) throw badRequest('Blocks are missing.');
  if (raw.length > LIMITS.blocks) throw badRequest(`A page can hold up to ${LIMITS.blocks} blocks. Split it into sub-pages.`);
  const seen = new Set();
  return raw.map((b, position) => {
    if (!isPlainObject(b)) throw badRequest(`Block ${position + 1} is not valid.`);
    if (!BLOCK_TYPES.includes(b.type)) throw badRequest(`Block ${position + 1} has an unknown type.`);
    const content = b.content ?? '';
    if (typeof content !== 'string') throw badRequest(`Block ${position + 1} has invalid content.`);
    if (content.length > LIMITS.blockContent) throw badRequest(`Block ${position + 1} is too long.`);
    // Postgres text cannot store NUL characters.
    const clean = content.replaceAll('\u0000', '');
    let id = isUuid(b.id) ? b.id.toLowerCase() : null;
    if (id && seen.has(id)) id = null;
    if (id) seen.add(id);
    return { id, type: b.type, content: clean, properties: blockProperties(b.type, b.properties), position };
  });
}

/** Accepts only http(s) links, adding https when the scheme is left out. */
export function url(value) {
  if (typeof value !== 'string' || !value.trim()) throw badRequest('Enter a link.');
  let v = value.trim();
  if (!/^[a-z][a-z0-9+.-]*:/i.test(v) || /^[\w.-]+:\d+(\/|$)/.test(v)) v = `https://${v}`;
  try {
    const parsed = new URL(v);
    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && /\.|^localhost$/.test(parsed.hostname) && v.length <= 2000) return parsed.href;
  } catch {
    // Reported below.
  }
  throw badRequest('Enter a valid web link, such as https://example.com.');
}
