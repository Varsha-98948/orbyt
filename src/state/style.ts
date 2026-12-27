import { byOtherLight, contrast, inkFor, isDark, isHex, legible, mix, readable } from '../lib/color'
import { createStore } from './feedback'

/* What someone changed about the theme they picked. Anything left out is up to the theme. */

export const FONTS = {
  grotesk: { name: 'Modern', css: "'Schibsted Grotesk Variable', system-ui, sans-serif" },
  system: { name: 'Device', css: "system-ui, 'Segoe UI', sans-serif" },
  round: { name: 'Round', css: "'Nunito Variable', system-ui, sans-serif" },
  book: { name: 'Book', css: "'Newsreader Variable', Georgia, serif" },
  hand: { name: 'Hand', css: "'Patrick Hand', 'Comic Sans MS', cursive" },
  mono: { name: 'Code', css: "ui-monospace, 'Cascadia Code', Menlo, Consolas, monospace" },
} as const
export const TITLE_FONTS = {
  ...FONTS,
  fashion: { name: 'Fashion', css: "'Bodoni Moda Variable', Didot, Georgia, serif" },
  bubble: { name: 'Bubble', css: "'Fredoka Variable', system-ui, sans-serif" },
  marker: { name: 'Marker', css: "'Caveat Variable', cursive" },
  space: { name: 'Space', css: "'Orbitron Variable', sans-serif" },
  pixel: { name: 'Pixel', css: "'Pixelify Sans Variable', monospace" },
  brush: { name: 'Brush', css: "'Shippori Mincho', serif" },
} as const
const CORNERS = { sharp: [0, 0, 0, 0, 0], soft: [4, 6, 8, 10, 8], round: [8, 12, 18, 26, 99], bubble: [14, 20, 28, 40, 99] } as const

export interface Style {
  accent?: string
  paper?: string
  ink?: string
  frame?: string
  font?: keyof typeof FONTS
  title?: keyof typeof TITLE_FONTS
  corners?: keyof typeof CORNERS
  size?: number
  space?: 'compact' | 'roomy'
  width?: 'narrow' | 'wide'
  motion?: 'calm' | 'none'
  scene?: 'full' | 'off'
  bar?: 'left' | 'right'
}
export const COLOURS = ['accent', 'paper', 'ink', 'frame'] as const
const CHOICES: { [K in keyof Style]?: readonly unknown[] } = {
  font: Object.keys(FONTS), title: Object.keys(TITLE_FONTS), corners: Object.keys(CORNERS), size: [90, 100, 110, 120, 135],
  space: ['compact', 'roomy'], width: ['narrow', 'wide'], motion: ['calm', 'none'], scene: ['full', 'off'], bar: ['left', 'right'],
}
/** Keeps only what makes sense. The value may come from storage, or from a code someone pasted. */
export function cleanStyle(value: unknown): Style {
  const out: Record<string, unknown> = {}
  if (value && typeof value === 'object') {
    for (const [key, v] of Object.entries(value)) {
      if ((COLOURS as readonly string[]).includes(key) ? isHex(v) : CHOICES[key as keyof Style]?.includes(v)) out[key] = v
    }
  }
  return out
}

const KEY = 'orbyt:style'
const readStyle = (): Style => { try { return cleanStyle(JSON.parse(localStorage.getItem(KEY) ?? '{}')) } catch { return {} } }
export const styleStore = createStore<Style>(readStyle())
export function keepStyle(style: Style) {
  styleStore.set(style)
  try { localStorage.setItem(KEY, JSON.stringify(style)) } catch { /* The choice lasts for this visit only. */ }
}

type Tokens = Record<string, string>
/** The colours a theme has to say, for working out the rest. */
const BASE = ['--w-bg', '--w-surface', '--w-raised', '--w-sunken', '--w-text', '--w-accent', '--f-bg', '--f-surface', '--f-raised', '--f-text', '--f-accent'] as const
const STATES = { dark: { danger: '#ffa091', warning: '#ffcf7a', success: '#86e0ac' }, light: { danger: '#9f1f17', warning: '#754c00', success: '#12603a' } }

/** Everything that follows from the few colours someone picked, so that all of it stays readable. */
export function deriveColours(style: Style, theme: 'dark' | 'light', base: Tokens): Tokens {
  const out: Tokens = {}
  const now = (name: string) => out[name] ?? base[name]
  const dark = theme === 'dark'
  if (style.paper) {
    // A colour picked for the day also has a night side.
    let paper = style.paper
    if (isDark(paper) !== dark) paper = byOtherLight(paper)
    for (let i = 0; i < 20 && isDark(paper) !== dark; i++) paper = mix(paper, dark ? '#000000' : '#ffffff', 0.15)
    paper = legible(paper)
    const ink = inkFor(paper)
    const page = (colour: string) => legible(colour, paper)
    out['--w-bg'] = paper
    out['--w-surface'] = page(mix(paper, '#ffffff', dark ? 0.05 : 0.5))
    out['--w-raised'] = page(mix(paper, '#ffffff', dark ? 0.1 : 0.7))
    out['--w-sunken'] = page(mix(paper, ink, 0.05))
    out['--w-well'] = mix(paper, dark ? '#000000' : '#ffffff', dark ? 0.3 : 0.7)
    out['--w-text'] = ink
    if (!style.frame) {
      out['--f-bg'] = page(mix(paper, '#000000', dark ? 0.35 : 0.08))
      out['--f-surface'] = page(mix(out['--f-bg'], paper, 0.55))
      out['--f-raised'] = page(mix(paper, '#ffffff', dark ? 0.08 : 0.4))
    }
  }
  if (style.frame) {
    const lift = isDark(style.frame) ? 0.07 : 0.35
    const frame = legible(style.frame)
    out['--f-bg'] = frame
    out['--f-surface'] = legible(mix(frame, '#ffffff', lift), frame)
    out['--f-raised'] = legible(mix(frame, '#ffffff', lift * 1.8), frame)
  }
  const page = [now('--w-bg'), now('--w-surface'), now('--w-raised'), now('--w-sunken')]
  const frame = [now('--f-bg'), now('--f-surface'), now('--f-raised')]
  if (style.paper || style.ink) {
    out['--w-text'] = readable(style.ink ?? now('--w-text'), page, 5)
    out['--w-muted'] = readable(mix(out['--w-text'], page[0], 0.35), page, 4.6)
    out['--w-edge'] = readable(mix(out['--w-text'], page[0], 0.55), page[0], 3.1)
  }
  if (style.paper || style.frame || style.ink) {
    out['--f-text'] = readable(style.ink ?? inkFor(frame[0]), frame, 5)
    out['--f-muted'] = readable(mix(out['--f-text'], frame[0], 0.3), frame, 4.6)
  }
  if (style.accent) {
    out['--w-solid'] = style.accent
    out['--w-on-solid'] = inkFor(style.accent)
    out['--c2'] = style.accent
  }
  if (style.accent || style.paper) {
    // Small text in the accent also sits on a wash of itself.
    const wash = mix(page[0], style.accent ?? base['--w-accent'], 0.13)
    out['--w-accent'] = readable(style.accent ?? base['--w-accent'], [...page, wash], 4.6)
    out['--w-on-accent'] = inkFor(out['--w-accent'])
  }
  if (style.accent || style.paper || style.frame) out['--f-accent'] = readable(style.accent ?? base['--f-accent'], frame, 4.6)
  if (style.paper || style.frame) {
    for (const [name, colour] of Object.entries(STATES[theme])) {
      if (style.paper) out[`--${name}`] = readable(colour, [...page, mix(page[0], colour, 0.2)], 4.5)
      out[`--f-${name}`] = readable(colour, frame, 4.5)
    }
  }
  return out
}
/** Whether a colour someone picked had to be moved to stay readable. */
export const nudged = (picked: string | undefined, used: string) => Boolean(picked && isHex(used) && contrast(picked, used) > 1.15)

let worn: string[] = []
/** Puts the changes on the document, over the theme’s own values. Call it after the theme is set. */
export function wearStyle(style: Style) {
  const root = document.documentElement
  for (const name of worn) root.style.removeProperty(name)
  const from = getComputedStyle(root)
  const base = Object.fromEntries(BASE.map((name) => [name, from.getPropertyValue(name).trim()]))
  const tokens: Tokens = Object.values(base).every(isHex) ? deriveColours(style, root.dataset.theme === 'light' ? 'light' : 'dark', base) : {}
  if (style.font) tokens['--font'] = FONTS[style.font].css
  if (style.title) Object.assign(tokens, { '--display': TITLE_FONTS[style.title].css, '--display-spacing': '-0.01em', '--display-weight': style.title === 'fashion' ? '480' : style.title === 'hand' ? '400' : '650' })
  if (style.corners) ['--radius-s', '--radius', '--radius-l', '--radius-xl', '--pill'].forEach((name, i) => { tokens[name] = `${CORNERS[style.corners!][i]}px` })
  if (style.space) {
    const k = style.space === 'compact' ? 0.72 : 1.25
    Object.entries({ '--s3': 0.75, '--s4': 1, '--s5': 1.5, '--s6': 2, '--s7': 3, '--s8': 4 }).forEach(([name, rem]) => { tokens[name] = `${rem * k}rem` })
    if (style.space === 'compact' && !matchMedia('(pointer: coarse)').matches) tokens['--control'] = '2rem'
  }
  if (style.width) tokens['--page-width'] = style.width === 'wide' ? '78rem' : '42rem'
  if (style.motion) Object.assign(tokens, { '--spring': 'var(--rise)', '--pop': 'var(--rise)' })
  if (style.size && style.size !== 100) tokens['font-size'] = `${style.size}%`
  for (const [name, value] of Object.entries(tokens)) root.style.setProperty(name, value)
  worn = Object.keys(tokens)
  root.toggleAttribute('data-own-colours', Boolean(style.paper || style.frame))
  if (style.motion === 'none') root.dataset.motion = 'none'
  else delete root.dataset.motion
  root.dataset.bar = style.bar ?? 'dock'
}
