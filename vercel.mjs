// How Vercel builds and serves Orbyt. `npm start` on any Node host does not use this file.
import { securityHeaders } from './server/static.js'

const auth = process.env.VITE_NEON_AUTH_URL ?? ''
if (!/^https:\/\/./.test(auth)) throw new Error('Set VITE_NEON_AUTH_URL in the Vercel project before deploying. See docs/DEPLOYMENT.md.')

export const config = {
  framework: 'vite',
  buildCommand: 'npm run build',
  outputDirectory: 'dist',
  // Singapore, next to the database.
  regions: ['sin1'],
  functions: { 'api/index.js': { maxDuration: 60, regions: ['sin1'] } },
  rewrites: [
    { source: '/api/(.*)', destination: '/api' },
    // Every address without a file ending belongs to the interface.
    { source: '/((?!api/|assets/)[^.]*)', destination: '/index.html' },
  ],
  headers: [
    { source: '/(.*)', headers: Object.entries(securityHeaders({ authOrigin: new URL(auth).origin, https: true })).map(([key, value]) => ({ key, value })) },
    { source: '/assets/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
  ],
  // The free plan allows one look a day. .github/workflows/schedule.yml looks more often.
  crons: [{ path: '/api/cron', schedule: '0 1 * * *' }],
}
