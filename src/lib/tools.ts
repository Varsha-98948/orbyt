/** The only outside addresses a recipe or command may open. The server keeps the same list of ids. */
export const TOOLS = [
  { id: 'tool:github', label: 'GitHub', url: 'https://github.com' },
  { id: 'tool:google-calendar', label: 'Google Calendar', url: 'https://calendar.google.com' },
  { id: 'tool:neon-console', label: 'Neon Console', url: 'https://console.neon.tech' },
  { id: 'tool:documentation', label: 'Vite documentation', url: 'https://vite.dev' },
] as const

/** Returns false when the id is unknown or the browser blocked the new tab. */
export function openTool(id: string): boolean {
  const tool = TOOLS.find((t) => t.id === id)
  if (!tool) return false
  const tab = window.open(tool.url, '_blank')
  if (!tab) return false
  tab.opener = null
  return true
}
