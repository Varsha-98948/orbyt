import type { ModeInfo } from './types'

/** Always there, and where the contents of a deleted mode go. */
export const HOME_MODE = 'Personal'
export const MAX_MODES = 12

/** The server keeps the same lists. */
export const TONES = ['indigo', 'rose', 'amber', 'green', 'violet', 'teal', 'coral', 'sky', 'lime', 'silver'] as const
export const SYMBOLS = ['bands', 'crescent', 'ring', 'moon', 'star', 'comet', 'twins', 'burst', 'eclipse', 'orbit'] as const

const TONE_NAMES: Record<string, string> = { indigo: 'Indigo', rose: 'Rose', amber: 'Amber', green: 'Green', violet: 'Violet', teal: 'Teal', coral: 'Coral', sky: 'Sky', lime: 'Lime', silver: 'Silver' }
export const toneName = (tone: string) => TONE_NAMES[tone] ?? tone
const SYMBOL_NAMES: Record<string, string> = {
  bands: 'Banded planet', crescent: 'Crescent', ring: 'Ringed planet', moon: 'Planet and moon', star: 'Star', comet: 'Comet', twins: 'Twin planets', burst: 'Sunburst', eclipse: 'Eclipse', orbit: 'Orbit',
}
export const symbolName = (symbol: string) => SYMBOL_NAMES[symbol] ?? symbol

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
