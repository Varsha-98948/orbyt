import { toDateString } from './dates'

/** Finds a day in everyday words, such as “essay friday” or “fees 5 jan”, and gives the rest of the text. */

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const names = (list: string[]) => list.map((n) => `${n}|${n.slice(0, 3)}`).join('|')
const LEAD = '(?:\\b(?:by|on|due|due on|due by|this)\\s+)?'
const end = '(?=$|[\\s,.;!?])'
const find = (body: string) => new RegExp(`(?:^|\\s)${LEAD}${body}${end}`, 'i')

const shift = (from: Date, days: number) => new Date(from.getFullYear(), from.getMonth(), from.getDate() + days)
const index = (list: string[], word: string) => list.findIndex((n) => n.startsWith(word.toLowerCase().slice(0, 3)))

/** A day and month without a year means the next one to come. */
function dayOf(now: Date, day: number, month: number, year?: number): Date | null {
  const make = (y: number) => { const d = new Date(y, month, day); return d.getMonth() === month && d.getDate() === day ? d : null }
  if (year !== undefined) return make(year < 100 ? 2000 + year : year)
  const d = make(now.getFullYear())
  return d && d < shift(now, 0) ? make(now.getFullYear() + 1) : d
}

const RULES: [RegExp, (m: RegExpExecArray, now: Date) => Date | null][] = [
  [find('(?:today|tonight)'), (_, now) => shift(now, 0)],
  [find('(?:day after tomorrow)'), (_, now) => shift(now, 2)],
  [find('(?:tomorrow|tmrw|tmr)'), (_, now) => shift(now, 1)],
  [find('in (\\d{1,3}) (day|week)s?'), (m, now) => shift(now, +m[1] * (m[2].toLowerCase() === 'week' ? 7 : 1))],
  [find('next week'), (_, now) => shift(now, 7)],
  [find(`(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${names(MONTHS)})(?:\\s+(\\d{4}))?`), (m, now) => dayOf(now, +m[1], index(MONTHS, m[2]), m[3] ? +m[3] : undefined)],
  [find(`(${names(MONTHS)})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?`), (m, now) => dayOf(now, +m[2], index(MONTHS, m[1]), m[3] ? +m[3] : undefined)],
  [find('(\\d{4})-(\\d{2})-(\\d{2})'), (m, now) => dayOf(now, +m[3], +m[2] - 1, +m[1])],
  // A weekday is the next one to come. “Next friday” is the one after that.
  // A short name only counts at the end: “buy sun cream” is not about Sunday.
  [find(`(next\\s+)?(${DAYS.join('|')}|(?:sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?=[.!?]?$))`), (m, now) => { const ahead = (index(DAYS, m[2]) - now.getDay() + 7) % 7 || 7; return shift(now, ahead + (m[1] && ahead < 7 ? 7 : 0)) }],
]

export function findDay(text: string, now = new Date()): { date: string; rest: string } | null {
  for (const [pattern, read] of RULES) {
    const m = pattern.exec(text)
    const day = m && read(m, now)
    if (m && day) return { date: toDateString(day), rest: `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`.replace(/\s+/g, ' ').replace(/ (?=[,.;!?])/g, '').replace(/^[\s,.;]+|[\s,;]+$/g, '').trim() }
  }
  return null
}
