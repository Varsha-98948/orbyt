import { readFileSync } from 'node:fs'
import path from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

const root = import.meta.dirname
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { version: string }

/**
 * `npm run dev` serves the API next to the interface.
 *
 * By default everything runs on this machine: a Postgres inside this process and a local sign-in
 * server, with data kept in `.orbyt-local`. Set ORBYT_DEV_DB=neon to use the Neon branch in
 * `.env.local` instead. That only works for a branch marked as a development database.
 */
function devBackend(): Plugin {
  return {
    name: 'orbyt-dev-backend',
    apply: 'serve',
    async config(_, { isPreview }) {
      if (isPreview) return
      if (process.env.ORBYT_DEV_DB === 'neon') return
      const port = Number(process.env.ORBYT_LOCAL_AUTH_PORT ?? 5199)
      return { define: { 'import.meta.env.VITE_NEON_AUTH_URL': JSON.stringify(`http://localhost:${port}/neondb/auth`) } }
    },
    async configureServer(server) {
      const [{ createApi }, { createAuthenticator }, { createLogger }, { createScheduler }] = await Promise.all([
        import('./server/app.js'), import('./server/lib/auth.js'), import('./server/lib/http.js'), import('./server/services/scheduler.js'),
      ])
      const all = createLogger()
      // Requests are visible in the browser already.
      const logger = { ...all, info: () => true }
      const backend = process.env.ORBYT_DEV_DB === 'neon' ? await neonBackend(server.config.mode) : await localBackend((m) => server.config.logger.info(`  ✉  ${m}`))
      const scheduler = createScheduler({ db: backend.db, logger })
      const handle = createApi({
        db: backend.db, logger, scheduler,
        authenticate: createAuthenticator({ db: backend.db, jwksUrl: backend.jwksUrl, issuer: backend.authOrigin }),
      })
      scheduler.start()
      server.httpServer?.on('close', () => void scheduler.stop().then(() => backend.close()))
      server.middlewares.use((req, res, next) => {
        handle(req, res).then((handled) => { if (!handled) next() }, next)
      })
    },
  }
}

async function localBackend(onMail: (message: string) => void) {
  const { startLocalStack } = await import('./dev/local-stack.js')
  const dir = process.env.ORBYT_LOCAL_DIR ?? path.join(root, '.orbyt-local')
  return startLocalStack({ dataDir: dir === 'memory' ? undefined : dir, authPort: Number(process.env.ORBYT_LOCAL_AUTH_PORT ?? 5199), onMail })
}

async function neonBackend(mode: string) {
  const [{ loadConfig }, { createNeonDb }, { assertDatabaseReady }] = await Promise.all([
    import('./server/config.js'), import('./server/lib/db.js'), import('./server/lib/migrate.js'),
  ])
  const config = loadConfig({ ...loadEnv(mode, root, ''), ORBYT_ENV: 'development' })
  const db = createNeonDb(config.databaseUrl)
  // Refuses any database that is not marked as a development one, production above all.
  await assertDatabaseReady(db, 'development')
  return { db, jwksUrl: config.jwksUrl, authOrigin: config.authOrigin, close: async () => {} }
}

/** The address is compiled into the page, so a build without it would only fail once it is opened. */
function requireAddresses(): Plugin {
  return {
    name: 'orbyt-require-addresses',
    apply: 'build',
    configResolved({ env, mode }) {
      const url: string = env.VITE_NEON_AUTH_URL ?? ''
      if (!/^https?:\/\/./.test(url)) throw new Error('Set VITE_NEON_AUTH_URL to the Neon Auth address before building. See .env.example.')
      if (mode === 'desktop' && !/^https?:\/\/./.test(env.VITE_SITE_URL ?? '')) throw new Error('Set VITE_SITE_URL to the address of the Orbyt website before building the desktop app. See docs/DESKTOP.md.')
    },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), devBackend(), requireAddresses()],
  define: { 'import.meta.env.VITE_APP_VERSION': JSON.stringify(version) },
  build: {
    outDir: mode === 'desktop' ? 'dist-desktop' : 'dist',
    target: 'es2023',
    // Fonts stay files, however small: the security headers refuse fonts written into the CSS.
    assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined),
    rolldownOptions: {
      // The sign-in library pulls in two large packages that it hardly uses here. Neither does anything
      // just by being loaded, but they don't say so, which would keep all of their code in the bundle.
      treeshake: { moduleSideEffects: (id) => !/node_modules[\\/](@supabase[\\/]auth-js|zod)[\\/]/.test(id) },
      // Libraries change less often than the app, so returning visitors keep them cached.
      output: { codeSplitting: { groups: [{ name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ }, { name: 'auth', test: /node_modules[\\/](@neondatabase|better-auth|@better-auth|@better-fetch|better-call|nanostores|zod|@supabase|defu)[\\/]/ }] } },
    },
  },
}))
