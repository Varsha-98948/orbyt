import type { Mode } from './types'

/** Everything the interface needs to know about a mode, in one place. */
export const MODE_INFO: Record<Mode, { turn: number; about: string }> = {
  Work: { turn: 0, about: 'Meetings, plans and things you owe other people.' },
  Personal: { turn: 90, about: 'Notes, ideas and life outside work.' },
  Study: { turn: 180, about: 'Reading, courses and what you are learning.' },
  Projects: { turn: 270, about: 'Things you are building or making.' },
}
