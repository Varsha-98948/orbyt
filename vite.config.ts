import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin, type Connect } from 'vite'
import { handleApiRequest } from './server/api.js'
import type { IncomingMessage, ServerResponse } from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

function resolveDbUrl(current: string): string {
  if (current) return current
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL
  const envFiles = ['.env.local', '.env']
  for (const f of envFiles) {
    const full = path.resolve(process.cwd(), f)
    if (fs.existsSync(full)) {
      try {
        const content = fs.readFileSync(full, 'utf-8')
        const match = content.match(/DATABASE_URL="?([^"\n\r]+)"?/)
        if (match && match[1]) {
          return match[1].trim()
        }
      } catch {
        // ignore read error
      }
    }
  }
  return ''
}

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
      server.middlewares.use(createMiddleware(() => resolveDbUrl(dbUrl), () => branch))
    },
    configurePreviewServer(server) {
      server.middlewares.use(createMiddleware(() => resolveDbUrl(dbUrl), () => branch))
    },
  }
}

function createMiddleware(getDbUrl: () => string, getBranch: () => string): Connect.NextHandleFunction {
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    try {
      const handled = await handleApiRequest(req, res, getDbUrl(), getBranch())
      if (!handled) {
        next()
      }
    } catch (err: unknown) {
      console.error('Unhandled API error:', err)
      if (!res.headersSent) {
        res.statusCode = 500
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ ok: false, error: 'Internal server error' }))
      }
    }
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), neonApiPlugin()],
})
