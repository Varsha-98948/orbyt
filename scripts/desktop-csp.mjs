import { securityHeaders } from '../server/static.js'

/** What the desktop app may load and call: its own files, the given addresses, and the commands in src-tauri. */
export function desktopCsp(addresses) {
  const sources = [...addresses, 'ipc:', 'http://ipc.localhost', 'https://ipc.localhost'].join(' ')
  // Nothing can frame a window, and browsers ignore this rule outside a response header.
  return securityHeaders({ authOrigin: sources, https: false })['Content-Security-Policy'].replace(/; frame-ancestors [^;]+/, '')
}
