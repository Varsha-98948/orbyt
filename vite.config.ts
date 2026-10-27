import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin, type Connect } from 'vite'
import { handleApiRequest } from './server/api.js'
import type { IncomingMessage, ServerResponse } from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const currentDir = typeof import.meta.dirname === 'string'
  ? import.meta.dirname
  : path.dirname(fileURLToPath(import.meta.url))

function resolveDbUrl(current: string): string {
  if (current && current.trim()) return current.trim()
  if (process.env.DATABASE_URL && process.env.DATABASE_URL.trim()) return process.env.DATABASE_URL.trim()
  if (process.env.DATABASE_URL_UNPOOLED && process.env.DATABASE_URL_UNPOOLED.trim()) return process.env.DATABASE_URL_UNPOOLED.trim()
  const candidateDirs = [
    process.cwd(),
    path.resolve(process.cwd(), 'orbyt'),
    path.resolve(process.cwd(), '..'),
    currentDir,
  ]
  const envFiles = ['.env.local', '.env']
  for (const dir of candidateDirs) {
    for (const f of envFiles) {
      const full = path.resolve(dir, f)
      if (fs.existsSync(full)) {
        try {
          const content = fs.readFileSync(full, 'utf-8')
          const lines = content.split(/\r?\n/)
          for (const line of lines) {
            const trimmed = line.trim()
            if (trimmed.startsWith('DATABASE_URL=')) {
              const val = trimmed.split('=').slice(1).join('=').trim().replace(/^["']|["']$/g, '')
              if (val) return val
            }
          }
          for (const line of lines) {
            const trimmed = line.trim()
            if (trimmed.startsWith('DATABASE_URL_UNPOOLED=')) {
              const val = trimmed.split('=').slice(1).join('=').trim().replace(/^["']|["']$/g, '')
              if (val) return val
            }
          }
        } catch {
          // ignore read error
        }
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
