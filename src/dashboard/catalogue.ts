import { AppWindow, CalendarDays, CheckSquare, Clock3, FileText, Hourglass, Layers, Pin, StickyNote, Target, Zap, type LucideIcon } from 'lucide-react'
import type { TileSize, Widget, WidgetType } from '../lib/types'

export const TILES: Record<WidgetType, { name: string; about: string; icon: LucideIcon; settings: Widget['settings']; scope?: 'mode' | 'pages'; many?: boolean }> = {
  agenda: { name: 'Calendar', about: 'Every month with its holidays and your deadlines', icon: CalendarDays, settings: { size: 4 } },
  capture: { name: 'Jot it down', about: 'Type a thought. It becomes a task, a deadline or a page', icon: Zap, settings: { size: 2 } },
  tasks: { name: 'Tasks', about: 'Unfinished checklist items from your pages', icon: CheckSquare, settings: { size: 2, limit: 6, showCompleted: false }, scope: 'mode', many: true },
  deadlines: { name: 'Deadlines', about: 'What is due, soonest first', icon: Target, settings: { size: 2 }, scope: 'mode', many: true },
  recent_pages: { name: 'Recent pages', about: 'Pages you changed last', icon: Clock3, settings: { size: 2, limit: 6, mode: 'all' }, scope: 'pages', many: true },
  pinned_pages: { name: 'Pinned pages', about: 'Pages you pinned', icon: Pin, settings: { size: 2, limit: 6 }, scope: 'pages' },
  project_shortcuts: { name: 'Pages from another mode', about: 'What you changed last somewhere else', icon: Layers, settings: { size: 2, limit: 8, mode: 'all' }, scope: 'pages', many: true },
  note: { name: 'Sticky note', about: 'A few words that stay in sight', icon: StickyNote, settings: { size: 2, tone: 'amber' }, many: true },
  links: { name: 'Favourite sites', about: 'Your most used websites, one press away', icon: AppWindow, settings: { size: 2, links: [] }, many: true },
  countdown: { name: 'Countdown', about: 'Days until something you look forward to, or dread', icon: Hourglass, settings: { size: 2 }, many: true },
  progress: { name: 'Progress', about: 'How much of this mode is done', icon: FileText, settings: { size: 2 } },
}
export const TYPES = Object.keys(TILES) as WidgetType[]

export const SIZES: { value: TileSize; label: string }[] = [{ value: 2, label: 'Third' }, { value: 3, label: 'Half' }, { value: 4, label: 'Two thirds' }, { value: 6, label: 'Full' }]
/** Tiles saved before sizes existed were half as wide as the screen. */
export const sizeOf = (w: Widget): TileSize => w.settings.size ?? 3

export const newTile = (type: WidgetType): Widget => ({ id: `w-${crypto.randomUUID().slice(0, 8)}`, type, title: TILES[type].name, enabled: true, settings: { ...TILES[type].settings } })
