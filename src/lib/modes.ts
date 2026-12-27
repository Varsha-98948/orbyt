import type { CSSProperties } from 'react'
import { isHex, readable, withLight } from './color'
import type { ModeInfo } from './types'

/** Always there, and where the contents of a deleted mode go. */
export const HOME_MODE = 'Personal'
export const MAX_MODES = 12

/** Ready-made colours and drawn signs. A mode can also have any other colour, as #rrggbb, and any emoji. */
export const TONES = ['indigo', 'rose', 'amber', 'green', 'violet', 'teal', 'coral', 'sky', 'lime', 'silver'] as const
export const SYMBOLS = ['bands', 'crescent', 'ring', 'moon', 'star', 'comet', 'twins', 'burst', 'eclipse', 'orbit'] as const

const TONE_NAMES: Record<string, string> = { indigo: 'Indigo', rose: 'Rose', amber: 'Amber', green: 'Green', violet: 'Violet', teal: 'Teal', coral: 'Coral', sky: 'Sky', lime: 'Lime', silver: 'Silver' }
export const toneName = (tone: string) => TONE_NAMES[tone] ?? tone
/** What an element needs to be in a mode’s colour. A colour of someone’s own brings the shades the styles ask for. */
export function toneProps(tone: string): { 'data-tone': string; style?: CSSProperties } {
  if (!isHex(tone)) return { 'data-tone': tone }
  const shades = { '--tone-air': readable(tone, '#1b1b22'), '--tone-ink': readable(tone, '#f3efe6'), '--tone-sky': withLight(tone, 0.2), '--tone-deep': withLight(tone, 0.13), '--tone-sun': withLight(tone, 0.86) }
  return { 'data-tone': 'own', style: shades as CSSProperties }
}
/** The same for the document itself. */
export function wearTone(tone: string) {
  const root = document.documentElement
  const { style, 'data-tone': name } = toneProps(tone)
  root.dataset.tone = name
  for (const shade of ['air', 'ink', 'sky', 'deep', 'sun']) root.style.setProperty(`--tone-${shade}`, (style as Record<string, string> | undefined)?.[`--tone-${shade}`] ?? '')
}
const SYMBOL_NAMES: Record<string, string> = {
  bands: 'Banded planet', crescent: 'Crescent', ring: 'Ringed planet', moon: 'Planet and moon', star: 'Star', comet: 'Comet', twins: 'Twin planets', burst: 'Sunburst', eclipse: 'Eclipse', orbit: 'Orbit',
}
export const symbolName = (symbol: string) => SYMBOL_NAMES[symbol] ?? symbol
export const isDrawn = (symbol: string) => (SYMBOLS as readonly string[]).includes(symbol)

/** Starting points. Everything about them can be changed. */
export const MODE_IDEAS: (ModeInfo & { about: string })[] = [
  { name: 'College', tone: 'indigo', symbol: 'ring', about: 'Lectures, assignments and exams' },
  { name: 'Office', tone: 'teal', symbol: 'bands', about: 'Meetings, plans and what you owe others' },
  { name: 'Study', tone: 'amber', symbol: 'star', about: 'Reading, courses and revision' },
  { name: 'Projects', tone: 'green', symbol: 'moon', about: 'Things you are building or making' },
  { name: 'Fitness', tone: 'coral', symbol: 'burst', about: 'Training, food and sleep' },
  { name: 'Travel', tone: 'sky', symbol: 'comet', about: 'Trips, bookings and packing lists' },
]

/** The first colour and symbol nobody is using yet, so a new mode looks like itself from the start. */
export const freshStyle = (modes: ModeInfo[]) => ({
  tone: TONES.find((t) => !modes.some((m) => m.tone === t)) ?? 'silver',
  symbol: SYMBOLS.find((s) => !modes.some((m) => m.symbol === s)) ?? 'orbit',
})

/** A mode someone else has, or one that has just been deleted. */
const UNKNOWN = { tone: 'silver', symbol: 'orbit' }
export const styleOf = (modes: ModeInfo[], name: string) => modes.find((m) => m.name === name) ?? { name, ...UNKNOWN }
