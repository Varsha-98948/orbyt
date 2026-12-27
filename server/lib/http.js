import { randomUUID } from 'node:crypto';
import { gzip } from 'node:zlib';
import { DatabaseUnavailableError } from './db.js';

/** An error that is safe to show to the caller. */
export class HttpError extends Error {
  /**
   * @param {number} status
   * @param {string} code Stable identifier for the client.
   * @param {string} message Plain-language message.
   * @param {object} [extra] Additional response fields.
   */
  constructor(status, code, message, extra) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export const badRequest = (message, code = 'invalid_request') => new HttpError(400, code, message);
export const notFound = (what) => new HttpError(404, 'not_found', `${what} not found.`);
export const forbidden = (message) => new HttpError(403, 'forbidden', message);

export const MAX_BODY_BYTES = 1024 * 1024;

/**
 * Reads a request body with a hard size limit. Bytes are joined before decoding,
 * so characters split across network chunks stay intact.
 * @param {import('node:http').IncomingMessage} req
 * @returns {Promise<string>}
 */
export function readBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const tooLarge = () => new HttpError(413, 'too_large', 'This is too large to save. Try splitting it into smaller parts.');
    if (Number(req.headers['content-length']) > limit) {
      req.resume();
      reject(tooLarge());
      return;
    }
    /** @type {Buffer[]} */
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        chunks.length = 0;
        reject(tooLarge());
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
    req.on('aborted', () => reject(new HttpError(400, 'aborted', 'The request was interrupted.')));
  });
}

/** Reads a JSON object body. An empty body counts as `{}`. */
export async function readJson(req) {
  const text = await readBody(req);
  if (!text.trim()) return {};
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw badRequest('The request body is not valid JSON.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('The request body must be a JSON object.');
  return body;
}

const COMPRESS_FROM = 2048;

export function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Vary', 'Accept-Encoding, Origin');
  const body = JSON.stringify(data);
  if (body.length < COMPRESS_FROM || !/\bgzip\b/.test(String(res.req?.headers['accept-encoding'] ?? ''))) return void res.end(body);
  gzip(body, (err, packed) => {
    if (err) return void res.end(body);
    res.setHeader('Content-Encoding', 'gzip');
    res.end(packed);
  });
}

/**
 * Maps any thrown value to a response, and reports whether it is worth logging.
 * @param {any} err
 */
export function toErrorResponse(err) {
  if (err instanceof HttpError) {
    return { status: err.status, body: { ok: false, code: err.code, error: err.message, ...err.extra }, log: err.status >= 500 };
  }
  if (err instanceof DatabaseUnavailableError) {
    return {
      status: 503,
      body: { ok: false, code: 'unavailable', error: 'Orbyt is temporarily unavailable. Your work is safe; please try again shortly.' },
      log: true,
    };
  }
  // Something was filed under a mode that has been renamed or deleted in the meantime.
  if (err?.code === '23503' && /_mode_fkey$/.test(err.constraint ?? '')) {
    return { status: 400, body: { ok: false, code: 'unknown_mode', error: 'That mode isn’t there any more. Choose another one.' }, log: false };
  }
  return { status: 500, body: { ok: false, code: 'internal', error: 'Something went wrong on our side. Please try again.' }, log: true };
}

/**
 * Minimal router: exact segments and `:name` parameters.
 * Parameters ending in `Id` (or named `id`) must be UUIDs.
 */
export class Router {
  constructor() {
    /** @type {{ method: string, parts: string[], handler: Function }[]} */
    this.routes = [];
  }

  add(method, pattern, handler) {
    this.routes.push({ method, parts: pattern.split('/').filter(Boolean), handler });
    return this;
  }

  /** @returns {{ handler: Function, params: Record<string, string> } | { allowed: string[] } | null} */
  match(method, pathname) {
    const parts = pathname.split('/').filter(Boolean);
    const allowed = [];
    for (const route of this.routes) {
      if (route.parts.length !== parts.length) continue;
      /** @type {Record<string, string>} */
      const params = {};
      const hit = route.parts.every((p, i) => {
        if (!p.startsWith(':')) return p === parts[i];
        try {
          params[p.slice(1)] = decodeURIComponent(parts[i]);
        } catch {
          return false;
        }
        return true;
      });
      if (!hit) continue;
      if (route.method !== method) {
        allowed.push(route.method);
        continue;
      }
      for (const [name, value] of Object.entries(params)) {
        if (/^id$|Id$/.test(name) && !isUuid(value)) throw badRequest('That link or identifier is not valid.');
      }
      return { handler: route.handler, params };
    }
    return allowed.length ? { allowed } : null;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v) => typeof v === 'string' && UUID.test(v);

/** Fixed-window limiter. Counts live in this process, which matches the single-service deployment. */
export function createRateLimiter({ limit, windowMs, now = Date.now }) {
  /** @type {Map<string, { count: number, resetAt: number }>} */
  const windows = new Map();
  return (key) => {
    const t = now();
    if (windows.size > 10_000) for (const [k, w] of windows) if (w.resetAt <= t) windows.delete(k);
    let w = windows.get(key);
    if (!w || w.resetAt <= t) windows.set(key, (w = { count: 0, resetAt: t + windowMs }));
    w.count++;
    return w.count <= limit ? null : Math.ceil((w.resetAt - t) / 1000);
  };
}

/** Structured logs. Never pass tokens, bodies or page content here. */
export function createLogger(write = (line) => process.stdout.write(line + '\n')) {
  const log = (level) => (message, fields = {}) =>
    write(JSON.stringify({ time: new Date().toISOString(), level, message, ...fields }));
  return { info: log('info'), warn: log('warn'), error: log('error') };
}

/** Error details that are safe to log. */
export function describeError(err) {
  const cause = err?.cause;
  return {
    error: err?.message,
    code: err?.code,
    cause: cause?.message ? String(cause.message).replace(/postgres(ql)?:\/\/\S+/gi, '[url]') : undefined,
    stack: err instanceof HttpError ? undefined : err?.stack?.split('\n').slice(0, 6).join('\n').replace(/postgres(ql)?:\/\/\S+/gi, '[url]'),
  };
}

export const newRequestId = () => randomUUID();
