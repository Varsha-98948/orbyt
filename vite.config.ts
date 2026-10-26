import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin, type Connect } from 'vite'
import { neon } from '@neondatabase/serverless'
import type { IncomingMessage, ServerResponse } from 'node:http'

function neonApiPlugin(): Plugin {
  let dbUrl = ''
  let branch = 'production'

  return {
    name: 'neon-api-plugin',
    configResolved(config) {
      const env = loadEnv(config.mode, process.cwd(), '')
      dbUrl = env.DATABASE_URL || process.env.DATABASE_URL || ''
      branch = env.NEON_BRANCH || process.env.NEON_BRANCH || 'production'
    },
    configureServer(server) {
      server.middlewares.use(createMiddleware(() => dbUrl, () => branch))
    },
    configurePreviewServer(server) {
      server.middlewares.use(createMiddleware(() => dbUrl, () => branch))
    },
  }
}

function createMiddleware(getDbUrl: () => string, getBranch: () => string): Connect.NextHandleFunction {
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = req.url || ''
    if (!url.startsWith('/api/')) {
      return next()
    }

    const dbUrl = getDbUrl()
    if (!dbUrl) {
      res.statusCode = 500
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ ok: false, error: 'DATABASE_URL is not configured.' }))
      return
    }

    const sql = neon(dbUrl)

    try {
      if (url === '/api/health' && req.method === 'GET') {
        const rows = await sql`SELECT version(), current_database(), current_user, NOW() as server_time;`
        res.setHeader('Content-Type', 'application/json')
        res.end(
          JSON.stringify({
            ok: true,
            version: rows[0]?.version,
            database: rows[0]?.current_database,
            user: rows[0]?.current_user,
            serverTime: rows[0]?.server_time,
            branch: getBranch(),
          })
        )
        return
      }

      if (url === '/api/items' && req.method === 'GET') {
        await sql`
          CREATE TABLE IF NOT EXISTS demo_items (
            id SERIAL PRIMARY KEY,
            title TEXT NOT NULL,
            created_at TIMESTAMPTZ DEFAULT NOW()
          );
        `
        const items = await sql`SELECT id, title, created_at FROM demo_items ORDER BY id DESC LIMIT 50;`
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ ok: true, items }))
        return
      }

      if (url === '/api/items' && req.method === 'POST') {
        const body = await readBody(req)
        const parsed = JSON.parse(body || '{}')
        const title = (parsed.title || '').trim()
        if (!title) {
          res.statusCode = 400
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ ok: false, error: 'Title is required' }))
          return
        }

        await sql`
          CREATE TABLE IF NOT EXISTS demo_items (
            id SERIAL PRIMARY KEY,
            title TEXT NOT NULL,
            created_at TIMESTAMPTZ DEFAULT NOW()
          );
        `
        const rows = await sql`
          INSERT INTO demo_items (title)
          VALUES (${title})
          RETURNING id, title, created_at;
        `
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ ok: true, item: rows[0] }))
        return
      }

      if (url.startsWith('/api/items/') && req.method === 'DELETE') {
        const idStr = url.replace('/api/items/', '')
        const id = parseInt(idStr, 10)
        if (isNaN(id)) {
          res.statusCode = 400
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ ok: false, error: 'Invalid ID' }))
          return
        }

        await sql`DELETE FROM demo_items WHERE id = ${id};`
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ ok: true, deletedId: id }))
        return
      }

      // Not found for other /api/* routes
      res.statusCode = 404
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ ok: false, error: 'Route not found' }))
    } catch (err: unknown) {
      console.error('API Error:', err)
      res.statusCode = 500
      res.setHeader('Content-Type', 'application/json')
      const msg = err instanceof Error ? err.message : String(err)
      res.end(JSON.stringify({ ok: false, error: msg }))
    }
  }
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = ''
    req.on('data', (chunk) => {
      data += chunk
    })
    req.on('end', () => resolve(data))
    req.on('error', reject)
  })
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), neonApiPlugin()],
})
