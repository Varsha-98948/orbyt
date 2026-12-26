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
  | { type: 'blueprint'; blueprintId?: string }
  | { type: 'apply-blueprint'; blueprintId?: string; preset?: number }
  | { type: 'share-blueprint'; blueprintId: string }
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
    return t === 'light' || t === 'dark' ? t : 'system'
  } catch {
    return 'system'
  }
}
export const themeStore = createStore<Theme>(readTheme())
export function applyTheme(theme: Theme = themeStore.get()) {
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
