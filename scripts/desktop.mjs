// Runs Tauri with the addresses that this build of the desktop app may talk to, and no others.
//   npm run desktop:dev      a window on top of the local development server
//   npm run desktop:build    installers, for the website in VITE_SITE_URL
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { loadEnv } from 'vite'
import { desktopCsp } from './desktop-csp.mjs'

const root = path.resolve(import.meta.dirname, '..')
const [command = 'build', ...rest] = process.argv.slice(2)
const env = loadEnv('desktop', root, 'VITE_')

const origin = (name) => {
  let url
  try { url = new URL(env[name] ?? '') } catch { /* Reported below. */ }
  const local = url && ['localhost', '127.0.0.1'].includes(url.hostname)
  if (!url || !(url.protocol === 'https:' || local)) {
    console.error(`Set ${name} to an https address first, in the environment or in .env.desktop.local. See docs/DESKTOP.md.`)
    process.exit(1)
  }
  return url.origin
}

const csp = desktopCsp(command === 'dev'
  ? ['http://localhost:*', 'ws://localhost:*']
  : [origin('VITE_SITE_URL'), origin('VITE_NEON_AUTH_URL')])

const config = JSON.stringify({ app: { security: { csp, ...(command === 'dev' ? { devCsp: null } : {}) } } })
const tauri = path.join(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js')
const { status } = spawnSync(process.execPath, [tauri, command, '--config', config, ...rest], { cwd: root, stdio: 'inherit' })
process.exit(status ?? 1)
