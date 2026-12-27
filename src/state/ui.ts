import type { Connection, ConnectionKind, Deadline, StepResult } from '../lib/types'
import { createStore, useStore } from './feedback'
import { cleanStyle, keepStyle, styleStore, wearStyle, type Style } from './style'

export interface RunOutcome { success: boolean; stopped: boolean; message?: string; stepResults: StepResult[] }

/** Which dialog is open. There is only ever one. */
export type OpenDialog =
  | { type: 'palette'; query?: string }
  | { type: 'assistant'; prompt?: string; listen?: boolean }
  | { type: 'new-page'; parentId?: string | null }
  | { type: 'deadline'; deadline?: Deadline; date?: string }
  | { type: 'new-task'; pageId?: string }
  | { type: 'history'; pageId: string }
  | { type: 'sidebar' }
  | { type: 'recipe'; recipeId?: string; template?: number; trigger?: 'webhook' }
  | { type: 'connection'; kind: ConnectionKind; connection?: Connection }
  | { type: 'mode'; mode?: string; focus?: 'delete' }
  | { type: 'rename'; pageId: string }
  | { type: 'share-mode'; mode: string }
  | { type: 'look'; part?: 'theme' | 'colour' | 'type' | 'layout' | 'saved' }
  | { type: 'help' }
  | { type: 'waiting' }
  | { type: 'share'; pageId: string }
  | { type: 'run-result'; name: string; result: RunOutcome }

export const dialogStore = createStore<OpenDialog | null>(null)
export const openDialog = (dialog: OpenDialog) => dialogStore.set(dialog)
export const closeDialog = () => dialogStore.set(null)
export const useDialog = () => useStore(dialogStore)

/** The navigation drawer on small screens. */
export const drawerStore = createStore(false)
/** Where the tour has got to. Null when nobody is on it. */
export const tourStore = createStore<number | null>(null)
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
const deviceIsLight = window.matchMedia?.('(prefers-color-scheme: light)')
let undressed = false
/** Writes the choice onto the document. The styles only ever see dark or light. */
export function applyTheme() {
  const root = document.documentElement
  if (undressed) {
    root.dataset.look = 'paper'
    root.dataset.theme = 'light'
    wearStyle({})
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#08241a')
    return
  }
  const theme = themeStore.get()
  root.dataset.look = lookStore.get()
  root.dataset.theme = theme === 'system' ? (deviceIsLight?.matches ? 'light' : 'dark') : theme
  wearStyle(styleStore.get())
  // The browser’s own bar, on phones.
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--f-bg').trim())
}
/** The sign-in screens have one look of their own. Returns how to put the person's theme back on. */
export function undress() {
  undressed = true
  applyTheme()
  return () => {
    undressed = false
    applyTheme()
  }
}
deviceIsLight?.addEventListener('change', () => applyTheme())
export function setTheme(theme: Theme) {
  themeStore.set(theme)
  applyTheme()
  try {
    localStorage.setItem(THEME_KEY, theme)
  } catch {
    // The choice lasts for this visit only.
  }
}

/** The world Orbyt is drawn in on this device. See styles/worlds. */
export type Look = 'paper' | 'slate' | 'sand' | 'sage' | 'blush' | 'mono' | 'obsidian' | 'ink' | 'toon' | 'clay' | 'arcade' | 'sketch' | 'desktop' | 'neon'
export const LOOKS: { id: Look; name: string; about: string; simple?: boolean }[] = [
  { id: 'paper', name: 'Paper', about: 'White page, black ink, nothing else.', simple: true },
  { id: 'slate', name: 'Slate', about: 'Cool grey and a quiet blue.', simple: true },
  { id: 'sand', name: 'Sand', about: 'Warm, like an old paperback.', simple: true },
  { id: 'sage', name: 'Sage', about: 'Soft green, easy on the eyes.', simple: true },
  { id: 'blush', name: 'Blush', about: 'A little pink, never sugary.', simple: true },
  { id: 'mono', name: 'Mono', about: 'Pure black and white, at full strength.', simple: true },
  { id: 'obsidian', name: 'Obsidian', about: 'Black glass, champagne light, and liquid metal that dents where you point.' },
  { id: 'ink', name: 'Ink', about: 'Mountains in mist on washi paper, and one red seal.' },
  { id: 'toon', name: 'Toon', about: 'Thick outlines, flat colour, and a sun that watches your pointer.' },
  { id: 'clay', name: 'Clay', about: 'Soft, round and squashy. The clay moves out of your way.' },
  { id: 'arcade', name: 'Arcade', about: 'Four pixels to the pixel, with an invader who follows you about.' },
  { id: 'sketch', name: 'Sketchbook', about: 'A ringed notebook with doodles that can’t sit still. Chalk after dark.' },
  { id: 'desktop', name: 'Desktop', about: 'Title bars, bevels and that wallpaper. Every screen is a window.' },
  { id: 'neon', name: 'Neon', about: 'An endless road, a striped sun, and signs that hum.' },
]
const LOOK_KEY = 'orbyt:look'
const readLook = (): Look => {
  try {
    return LOOKS.find((l) => l.id === localStorage.getItem(LOOK_KEY))?.id ?? 'obsidian'
  } catch {
    return 'obsidian'
  }
}
export const lookStore = createStore<Look>(readLook())
export function setLook(look: Look) {
  lookStore.set(look)
  applyTheme()
  try {
    localStorage.setItem(LOOK_KEY, look)
  } catch {
    // The choice lasts for this visit only.
  }
}

/** Changes something about the theme. `undefined` hands it back to the theme. */
export function setStyle(changes: Partial<Style>) {
  keepStyle(cleanStyle({ ...styleStore.get(), ...changes }))
  applyTheme()
}
export function resetStyle() {
  // Where the bar sits is about the hand, not about the theme.
  const { bar } = styleStore.get()
  keepStyle(bar ? { bar } : {})
  applyTheme()
}

/** A whole look, to keep or to give to a friend. */
export interface Outfit { name: string; look: Look; theme: Theme; style: Style }
export const outfitNow = (name: string): Outfit => {
  const { bar: _bar, ...style } = styleStore.get()
  return { name, look: lookStore.get(), theme: themeStore.get(), style }
}
export function wearOutfit({ look, theme, style }: Outfit) {
  const { bar } = styleStore.get()
  keepStyle(cleanStyle({ ...style, bar }))
  setLook(look)
  setTheme(theme)
}
const cleanOutfit = (value: unknown): Outfit | null => {
  if (!value || typeof value !== 'object') return null
  const { name, look, theme, style } = value as Record<string, unknown>
  const known = LOOKS.find((l) => l.id === look)
  if (!known || (theme !== 'light' && theme !== 'dark' && theme !== 'system')) return null
  return { name: typeof name === 'string' && name.trim() ? name.trim().slice(0, 40) : known.name, look: known.id, theme, style: cleanStyle(style) }
}
const CODE = 'orbyt1:'
export const outfitCode = (o: Outfit) => CODE + btoa(Array.from(new TextEncoder().encode(JSON.stringify(o)), (b) => String.fromCharCode(b)).join('')).replace(/=+$/, '')
export function readOutfit(code: string): Outfit | null {
  try {
    const text = code.trim()
    return text.startsWith(CODE) && text.length < 4000 ? cleanOutfit(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(text.slice(CODE.length)), (c) => c.charCodeAt(0))))) : null
  } catch {
    return null
  }
}
const OUTFITS_KEY = 'orbyt:outfits'
export const outfitStore = createStore<Outfit[]>((() => {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(OUTFITS_KEY) ?? '[]')
    return Array.isArray(kept) ? kept.map(cleanOutfit).filter((o) => o !== null).slice(0, 24) : []
  } catch {
    return []
  }
})())
export function keepOutfits(outfits: Outfit[]) {
  outfitStore.set(outfits.slice(0, 24))
  try { localStorage.setItem(OUTFITS_KEY, JSON.stringify(outfitStore.get())) } catch { /* They last for this visit only. */ }
}

/** Counts up when something is finished, so the light can answer. `clear` means it was the last one. */
export const pulseStore = createStore({ count: 0, clear: false })
export const pulse = (clear: boolean) => pulseStore.set((p) => ({ count: p.count + 1, clear }))
