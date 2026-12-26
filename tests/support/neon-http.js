import http from 'node:http';

/** Answers Neon's SQL-over-HTTP protocol from a local Postgres, so the real driver can be tested. */
export async function startNeonHttp(pg) {
  const raw = new Proxy({}, { get: () => (value) => value, has: () => true });
  const run = async (target, { query, params }) => {
    const { rows, fields, affectedRows } = await target.query(query, params, { rowMode: 'array', parsers: raw });
    return { command: query.trim().split(/\s/, 1)[0].toUpperCase(), rowCount: affectedRows || rows.length, rowAsArray: true, rows, fields };
  };
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    const reply = (status, data) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
    try {
      if (!body.queries) return reply(200, await run(pg, body));
      const results = await pg.transaction(async (tx) => {
        const out = [];
        for (const q of body.queries) out.push(await run(tx, q));
        return out;
      });
      reply(200, { results });
    } catch (err) {
      reply(400, { message: err.message, code: err.code, severity: err.severity, constraint: err.constraint, detail: err.detail });
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  return { url: `http://127.0.0.1:${/** @type {any} */ (server.address()).port}/sql`, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}
