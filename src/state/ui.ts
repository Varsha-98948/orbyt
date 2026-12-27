import type { Deadline, StepResult } from '../lib/types'
import { createStore, useStore } from './feedback'

export interface RunOutcome { success: boolean; stopped: boolean; message?: string; stepResults: StepResult[] }

/** Which dialog is open. There is only ever one. */
export type OpenDialog =
  | { type: 'palette'; query?: string }
  | { type: 'assistant'; prompt?: string; listen?: boolean }
  | { type: 'new-page'; parentId?: string | null }
  | { type: 'deadline'; deadline?: Deadline }
  | { type: 'new-task'; pageId?: string }
  | { type: 'history'; pageId: string }
  | { type: 'sidebar' }
  | { type: 'recipe'; recipeId?: string; template?: number }
  | { type: 'mode'; mode?: string }
  | { type: 'look' }
  | { type: 'share'; pageId: string }
  | { type: 'run-result'; name: string; result: RunOutcome }

export const dialogStore = createStore<OpenDialog | null>(null)
export const openDialog = (dialog: OpenDialog) => dialogStore.set(dialog)
export const closeDialog = () => dialogStore.set(null)
export const useDialog = () => useStore(dialogStore)

/** The navigation drawer on small screens. */
export const drawerStore = createStore(false)
/** Whether the home screen is being rearranged. */
export const customizingStore = createStore(false)

export type PagePanel = 'references' | 'links' | 'details'
export const panelStore = createStore<PagePanel | null>(null)

export type Theme = 'system' | 'light' | 'dark'
const THEME_KEY = 'orbyt:theme'
const readTheme = (): Theme => {
  try {
    const t = localStorage.getItem(THEME_KEY)
    // Orbyt is dark unless something else was chosen.
    return t === 'light' || t === 'system' ? t : 'dark'
  } catch {
    return 'dark'
  }
}
export const themeStore = createStore<Theme>(readTheme())
export function applyTheme(theme: Theme = themeStore.get()) {
  document.documentElement.dataset.look = lookStore.get()
  if (theme === 'system') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = theme
}
export function setTheme(theme: Theme) {
  themeStore.set(theme)
  applyTheme(theme)
  try {
    localStorage.setItem(THEME_KEY, theme)
  } catch {
    // The choice lasts for this visit only.
  }
}

/** How Orbyt is drawn on this device: its paper, type, corners and what moves behind the frame. */
export type Look = 'horizon' | 'aurora' | 'deep' | 'contour' | 'phosphor' | 'press'
export const LOOKS: { id: Look; name: string; about: string }[] = [
  { id: 'horizon', name: 'Horizon', about: 'Light coming over a dark edge. It follows the sun through your day.' },
  { id: 'aurora', name: 'Aurora', about: 'Slow curtains of light that bend where you point.' },
  { id: 'deep', name: 'Deep', about: 'Living sparks in dark water. They wake as you pass.' },
  { id: 'contour', name: 'Contour', about: 'A map that never holds still, with a hill under your pointer.' },
  { id: 'phosphor', name: 'Phosphor', about: 'A terminal left on overnight. Square, monospaced and glowing.' },
  { id: 'press', name: 'Press', about: 'Two inks on soft paper, in dots you can see.' },
]
const LOOK_KEY = 'orbyt:look'
const readLook = (): Look => {
  try {
    return LOOKS.find((l) => l.id === localStorage.getItem(LOOK_KEY))?.id ?? 'horizon'
  } catch {
    return 'horizon'
  }
}
export const lookStore = createStore<Look>(readLook())
export function setLook(look: Look) {
  lookStore.set(look)
  document.documentElement.dataset.look = look
  try {
    localStorage.setItem(LOOK_KEY, look)
  } catch {
    // The choice lasts for this visit only.
  }
}

/** Counts up when something is finished, so the light can answer. `clear` means it was the last one. */
export const pulseStore = createStore({ count: 0, clear: false })
export const pulse = (clear: boolean) => pulseStore.set((p) => ({ count: p.count + 1, clear }))
