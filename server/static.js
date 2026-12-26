import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.txt', '.svg']);

const brotli = promisify(brotliCompress);
const gz = promisify(gzip);

/** Headers sent with every response. */
export function securityHeaders({ authOrigin, https }) {
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    // React writes style attributes for computed sizes and positions.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self' ${authOrigin}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
  return {
    'Content-Security-Policy': csp,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), geolocation=(), payment=(), usb=(), microphone=(self)',
    'Cross-Origin-Opener-Policy': 'same-origin',
    ...(https ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
  };
}

/**
 * Serves the built app from memory. Only files that existed at startup can be requested,
 * so a crafted path cannot reach anything else on disk.
 * @param {string} dir
 */
export function createStaticHandler(dir) {
  /** @type {Map<string, { body: Buffer, type: string, etag: string, immutable: boolean, compressible: boolean, encoded: Map<string, Promise<Buffer>> }>} */
  const files = new Map();
  for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const full = path.join(entry.parentPath, entry.name);
    const url = '/' + path.relative(dir, full).split(path.sep).join('/');
    const ext = path.extname(entry.name).toLowerCase();
    const body = fs.readFileSync(full);
    files.set(url, {
      body,
      type: TYPES[ext] ?? 'application/octet-stream',
      etag: `"${createHash('sha256').update(body).digest('base64url').slice(0, 22)}"`,
      immutable: url.startsWith('/assets/'),
      compressible: COMPRESSIBLE.has(ext) && body.length > 1024,
      encoded: new Map(),
    });
  }
  if (!files.has('/index.html')) throw new Error(`No built app found in ${dir}. Run: npm run build`);

  const encode = (file, encoding) => {
    if (!file.encoded.has(encoding)) {
      const params = { [constants.BROTLI_PARAM_QUALITY]: 9 };
      file.encoded.set(encoding, encoding === 'br' ? brotli(file.body, { params }) : gz(file.body, { level: 9 }));
    }
    return file.encoded.get(encoding);
  };

  return async function serveStatic(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' }).end('Method not allowed');
      return;
    }
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://internal').pathname);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Bad request');
      return;
    }
    let file = files.get(pathname);
    if (!file) {
      // App screens have no file extension; anything else that is missing really is missing.
      if (pathname.startsWith('/assets/') || path.posix.extname(pathname)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end('Not found');
        return;
      }
      file = files.get('/index.html');
    }

    const headers = {
      'Content-Type': file.type,
      ETag: file.etag,
      'Cache-Control': file.immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
      ...(file.compressible ? { Vary: 'Accept-Encoding' } : {}),
    };
    if (String(req.headers['if-none-match'] ?? '').includes(file.etag)) {
      res.writeHead(304, headers).end();
      return;
    }
    let { body } = file;
    if (file.compressible) {
      const accepts = String(req.headers['accept-encoding'] ?? '');
      const encoding = /\bbr\b/.test(accepts) ? 'br' : /\bgzip\b/.test(accepts) ? 'gzip' : null;
      if (encoding) {
        body = await encode(file, encoding);
        headers['Content-Encoding'] = encoding;
      }
    }
    res.writeHead(200, { ...headers, 'Content-Length': body.length });
    res.end(req.method === 'HEAD' ? undefined : body);
  };
}
