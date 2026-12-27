import {
  Bell, CalendarPlus, ChartNoAxesColumn, CircleQuestionMark, Compass, ExternalLink, FilePlus2, FileText, History, House, Link2, ListPlus, MessagesSquare, MonitorDown, Mic, Orbit, Palette, PanelLeft, Pencil, Plug, Settings, SlidersHorizontal,
  Sparkle, Trash2, UserRoundPlus, UsersRound, Waypoints, Workflow, type LucideIcon,
} from 'lucide-react'
import { customizingStore, openDialog, panelStore, tourStore } from '../state/ui'
import { workspaceStore } from '../state/workspace'
import { openPad } from '../study/pad'
import { switchMode } from '../ui/reveal'
import { currentRoute, navigate } from './router'
import { isDesktop } from './platform'
import { TOOLS, openTool } from './tools'
import { MAX_MODES } from './modes'
import type { Mode } from './types'

/** Everything a person can do from anywhere. The palette, the shortcuts and the menus all use this list. */
export interface Command {
  id: string
  label: string
  group: 'Create' | 'Go to' | 'Mode' | 'This page' | 'Customise' | 'Open'
  icon?: LucideIcon
  mode?: Mode
  keywords?: string
  /** Letter or digit pressed with Alt, or with Ctrl/⌘ and Shift. */
  key?: { alt?: string; ctrlShift?: string }
  available?: () => boolean
  run: () => void
}

const openPageId = () => {
  const route = currentRoute()
  return route.name === 'page' && workspaceStore.get().pages.some((p) => p.id === route.id) ? route.id : null
}
const onPage = () => openPageId() !== null
/** An open page that can be written to, including one from someone else. */
const writablePageId = () => {
  const route = currentRoute()
  return openPageId() ?? (route.name === 'page' && workspaceStore.get().shared.some((p) => p.id === route.id && p.role === 'edit') ? route.id : null)
}

const COMMANDS: Command[] = [
  { id: 'page:create', label: 'New page', group: 'Create', icon: FilePlus2, keywords: 'note document write', key: { alt: 'N' }, run: () => openDialog({ type: 'new-page' }) },
  { id: 'task:add-checklist-item', label: 'New task', group: 'Create', icon: ListPlus, keywords: 'todo checklist item', key: { alt: 'T' }, run: () => openDialog({ type: 'new-task', pageId: openPageId() ?? undefined }) },
  { id: 'task:create-deadline', label: 'New deadline', group: 'Create', icon: CalendarPlus, keywords: 'due date milestone', key: { alt: 'D' }, run: () => openDialog({ type: 'deadline' }) },
  { id: 'automation:create-recipe', label: 'New recipe', group: 'Create', icon: Workflow, keywords: 'automation workflow routine schedule', run: () => { navigate('/automations'); openDialog({ type: 'recipe' }) } },

  { id: 'nav:go-dashboard', label: 'Home', group: 'Go to', icon: House, keywords: 'dashboard overview', key: { alt: 'H' }, run: () => navigate('/') },
  { id: 'nav:pages', label: 'Pages', group: 'Go to', icon: FileText, keywords: 'documents notes list', run: () => navigate('/pages') },
  { id: 'nav:shared', label: 'Shared', group: 'Go to', icon: UsersRound, keywords: 'friends invited with me by me', key: { alt: 'S' }, run: () => navigate('/shared') },
  { id: 'nav:map', label: 'Page map', group: 'Go to', icon: Waypoints, keywords: 'graph connections links', run: () => navigate('/pages/map') },
  { id: 'nav:trash', label: 'Trash', group: 'Go to', icon: Trash2, keywords: 'deleted restore', run: () => navigate('/pages/trash') },
  { id: 'automation:open-view', label: 'Automations', group: 'Go to', icon: Workflow, keywords: 'recipes routines', key: { alt: 'A' }, run: () => navigate('/automations') },
  { id: 'automation:history', label: 'Automation history', group: 'Go to', icon: Bell, keywords: 'runs log', run: () => navigate('/automations/history') },
  { id: 'automation:connections', label: 'Connected websites', group: 'Go to', icon: Plug, keywords: 'discord slack zapier make ifttt n8n webhook calendar integrations', run: () => navigate('/automations/connections') },
  { id: 'workspace:view-analytics', label: 'Insights', group: 'Go to', icon: ChartNoAxesColumn, keywords: 'analytics statistics', key: { ctrlShift: 'A' }, run: () => navigate('/insights') },
  { id: 'nav:download', label: 'Get the desktop app', group: 'Go to', icon: MonitorDown, keywords: 'download windows install computer', available: () => !isDesktop, run: () => navigate('/download') },
  { id: 'nav:open-settings', label: 'Settings', group: 'Go to', icon: Settings, keywords: 'account preferences password theme', run: () => navigate('/settings') },

  { id: 'mode:create', label: 'New mode', group: 'Mode', icon: Orbit, keywords: 'add space context college office', available: () => workspaceStore.get().modes.length < MAX_MODES, run: () => openDialog({ type: 'mode' }) },
  { id: 'mode:share', label: 'Share this mode', group: 'Mode', icon: UsersRound, keywords: 'invite friend whole everything', run: () => openDialog({ type: 'share-mode', mode: workspaceStore.get().settings.active_mode }) },
  { id: 'mode:edit', label: 'Edit this mode', group: 'Mode', icon: Pencil, keywords: 'rename colour symbol delete', run: () => openDialog({ type: 'mode', mode: workspaceStore.get().settings.active_mode }) },

  { id: 'page:share', label: 'Share this page', group: 'This page', icon: UserRoundPlus, keywords: 'invite friend link publish', available: onPage, run: () => openDialog({ type: 'share', pageId: openPageId()! }) },
  { id: 'page:study', label: 'Study with ChatGPT', group: 'This page', icon: MessagesSquare, keywords: 'split view ai floating notepad window on top paste answer', key: { alt: 'G' }, available: () => writablePageId() !== null, run: () => void openPad(writablePageId()!) },
  { id: 'page:view-history', label: 'Page history', group: 'This page', icon: History, keywords: 'versions revisions restore', key: { ctrlShift: 'H' }, available: onPage, run: () => openDialog({ type: 'history', pageId: openPageId()! }) },
  { id: 'page:view-backlinks', label: 'What links here', group: 'This page', icon: Link2, keywords: 'backlinks references mentions', available: onPage, run: () => panelStore.set('references') },

  { id: 'view:look', label: 'Change the look', group: 'Customise', icon: Palette, keywords: 'theme fonts corners size simple plain look appearance obsidian ink toon clay arcade sketchbook desktop neon dark light colours', run: () => openDialog({ type: 'look' }) },
  { id: 'view:customize-dashboard', label: 'Customise home', group: 'Customise', icon: SlidersHorizontal, keywords: 'widgets dashboard layout', run: () => { navigate('/'); customizingStore.set(true) } },
  { id: 'view:customize-sidebar', label: 'Customise the bar', group: 'Customise', icon: PanelLeft, keywords: 'sidebar dock navigation sections', run: () => openDialog({ type: 'sidebar' }) },
  { id: 'help:open', label: 'Help', group: 'Open', icon: CircleQuestionMark, keywords: 'how to guide support shortcuts keys learn', run: () => openDialog({ type: 'help' }) },
  { id: 'help:tour', label: 'Take the tour', group: 'Open', icon: Compass, keywords: 'help guide learn introduction', run: () => tourStore.set(0) },
  { id: 'assistant:open', label: 'Ask Orbyt', group: 'Open', icon: Sparkle, keywords: 'command assistant type', key: { alt: 'L' }, run: () => openDialog({ type: 'assistant' }) },
  { id: 'assistant:voice', label: 'Ask Orbyt by voice', group: 'Open', icon: Mic, keywords: 'microphone speak listen', run: () => openDialog({ type: 'assistant', listen: true }) },
  ...TOOLS.map((tool): Command => ({ id: tool.id, label: tool.label, group: 'Open', icon: ExternalLink, keywords: 'link website external', run: () => void openTool(tool.id) })),
]

/** The list as it is now, with the user's own modes. The first nine have a digit. */
export const commands = (): Command[] => [
  ...COMMANDS,
  ...workspaceStore.get().modes.map(({ name }, i): Command => ({
    id: `mode:switch-${name.toLowerCase()}`, label: `Switch to ${name}`, group: 'Mode', mode: name, keywords: 'mode change', key: i < 9 ? { alt: String(i + 1) } : undefined,
    available: () => workspaceStore.get().settings.active_mode !== name, run: () => switchMode(name),
  })),
]

export const runCommand = (id: string) => {
  const command = commands().find((c) => c.id === id)
  if (!command || command.available?.() === false) return false
  command.run()
  return true
}

const isMac = /Mac|iPhone|iPad/.test(navigator.platform)
export const MOD = isMac ? '⌘' : 'Ctrl'
export const shortcutLabel = (c: Command): string[] | null =>
  c.key?.alt ? [isMac ? '⌥' : 'Alt', c.key.alt] : c.key?.ctrlShift ? [MOD, isMac ? '⇧' : 'Shift', c.key.ctrlShift] : null

const isEditable = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))

/** One listener for the whole app, installed once. Dialogs keep their own keys to themselves. */
export function installShortcuts(): () => void {
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.repeat || workspaceStore.get().status !== 'ready') return
    const mod = e.ctrlKey || e.metaKey
    if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
      e.preventDefault()
      openDialog({ type: 'palette' })
      return
    }
    if (e.key === '?' && !mod && !e.altKey && !isEditable(e.target)) {
      e.preventDefault()
      openDialog({ type: 'help' })
      return
    }
    // e.code, because Alt changes the character on some keyboards.
    const key = /^(?:Key|Digit)(.)$/.exec(e.code)?.[1]
    if (!key) return
    // On a Mac, Option with a letter types a special character.
    const alt = e.altKey && !mod && !e.shiftKey && !(isMac && isEditable(e.target))
    const ctrlShift = mod && e.shiftKey && !e.altKey
    const command = commands().find((c) => (alt && c.key?.alt === key) || (ctrlShift && c.key?.ctrlShift === key))
    if (!command || command.available?.() === false) return
    e.preventDefault()
    command.run()
  }
  window.addEventListener('keydown', onKeyDown)
  return () => window.removeEventListener('keydown', onKeyDown)
}
