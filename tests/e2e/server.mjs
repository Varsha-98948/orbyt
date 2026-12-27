// The real server parts, serving a production build, on top of the local database and sign-in server.
import http from 'node:http'
import path from 'node:path'
import { build } from 'vite'
import { startLocalStack } from '../../dev/local-stack.js'
import { addModes } from '../support/harness.js'
import { createApi } from '../../server/app.js'
import { createAuthenticator } from '../../server/lib/auth.js'
import { createLogger, readJson, sendJson } from '../../server/lib/http.js'
import { createHolidays } from '../../server/services/holidays.js'
import { createScheduler } from '../../server/services/scheduler.js'
import { createStaticHandler, securityHeaders } from '../../server/static.js'

const PORT = 4173
const root = path.resolve(import.meta.dirname, '../..')
const outDir = path.join(root, 'test-results/.build')

const stack = await startLocalStack({ authPort: 5198, environment: 'test', crossSite: true })
process.env.VITE_NEON_AUTH_URL = stack.authUrl
process.env.VITE_SITE_URL = `http://localhost:${PORT}`
await Promise.all([
  build({ root, logLevel: 'error', build: { outDir, emptyOutDir: true } }),
  build({ root, logLevel: 'error', mode: 'desktop', build: { outDir: path.join(root, 'test-results/.desktop'), emptyOutDir: true } }),
])

const logger = { ...createLogger(), info: () => true }
// Keeps what would go to another website.
const sent = []
const send = async (url, body) => void sent.push({ url, body })
const scheduler = createScheduler({ db: stack.db, logger, send })
// One day off on the 15th of every month, in every country.
const months = Array.from({ length: 36 }, (_, i) => { const d = new Date(Date.UTC(new Date().getUTCFullYear() - 1, i, 15)); return d.toISOString().slice(0, 10).replaceAll('-', '') })
const holidays = createHolidays({ fetchCalendar: async () => `BEGIN:VCALENDAR\r\n${months.map((d) => `BEGIN:VEVENT\r\nUID:${d}\r\nSUMMARY:Lantern Day\r\nDTSTART;VALUE=DATE:${d}\r\nDESCRIPTION:Public holiday\r\nEND:VEVENT\r\n`).join('')}END:VCALENDAR\r\n` })
// What GitHub would say about the desktop app.
let release = null
const api = createApi({
  db: stack.db, logger, scheduler, send, holidays, releases: async () => ({ known: true, release }), limits: { perUser: 10_000, perClient: 100_000 },
  authenticate: createAuthenticator({ db: stack.db, jwksUrl: stack.jwksUrl, issuer: stack.authOrigin }),
})
const files = createStaticHandler(outDir)
const headers = Object.entries(securityHeaders({ authOrigin: stack.authOrigin, https: false }))

http.createServer(async (req, res) => {
  for (const [name, value] of headers) res.setHeader(name, value)
  try {
    const url = new URL(req.url, 'http://localhost')
    // Things a person cannot do from the page: read an email, or wait until next Monday.
    if (url.pathname === '/__test/mail') return sendJson(res, 200, { mails: stack.mails.filter((m) => m.to === url.searchParams.get('to')) })
    if (url.pathname === '/__test/release') { release = (await readJson(req)).release; return sendJson(res, 200, {}) }
    if (url.pathname === '/__test/sent') return sendJson(res, 200, { sent: sent.filter((s) => s.url === url.searchParams.get('url')) })
    if (url.pathname === '/__test/due') {
      const { email } = await readJson(req)
      await stack.pg.query(
        `UPDATE public.workspace_recipes SET next_run_at = NOW() - INTERVAL '1 second' WHERE next_run_at IS NOT NULL AND user_id = (SELECT id FROM neon_auth."user" WHERE email = $1)`, [email]
      )
      scheduler.wake()
      return sendJson(res, 200, {})
    }
    if (url.pathname === '/__test/modes') {
      const { email } = await readJson(req)
      const { rows } = await stack.pg.query('SELECT id FROM neon_auth."user" WHERE email = $1', [email])
      await addModes(stack.pg, rows[0].id)
      return sendJson(res, 200, {})
    }
    if (url.pathname === '/__test/end-sessions') {
      const { email } = await readJson(req)
      await stack.pg.query(`DELETE FROM neon_auth.session WHERE "userId" = (SELECT id FROM neon_auth."user" WHERE email = $1)`, [email])
      return sendJson(res, 200, {})
    }
    if (!(await api(req, res))) await files(req, res)
  } catch (err) {
    console.error(err)
    if (!res.headersSent) res.writeHead(500).end()
  }
}).listen(PORT, () => { scheduler.start(); console.log(`ready on ${PORT}`) })
