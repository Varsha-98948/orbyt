import { toDateString } from '../lib/dates'
import type { Holiday } from '../lib/types'

/** Days are `YYYY-MM-DD`, months `YYYY-MM`. Noon keeps every time zone on the right day. */
export const at = (day: string) => new Date(`${day}T12:00:00`)
export const addDays = (day: string, by: number) => { const d = at(day); d.setDate(d.getDate() + by); return toDateString(d) }
export const monthOf = (day: string) => day.slice(0, 7)
export const addMonths = (month: string, by: number) => { const d = at(`${month}-01`); d.setMonth(d.getMonth() + by); return monthOf(toDateString(d)) }

/** Six whole weeks, so the calendar is as tall in every month. `first` is the day a week starts on, 1 for Monday to 7 for Sunday. */
export function weeksOf(month: string, first: number): string[][] {
  const start = `${month}-01`
  const back = (at(start).getDay() - (first % 7) + 7) % 7
  return Array.from({ length: 6 }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(start, w * 7 + d - back)))
}

/** The same day in another month, or that month’s last. */
export function sameDayIn(month: string, day: string): string {
  const wanted = `${month}-${day.slice(8)}`
  return toDateString(at(wanted)) === wanted ? wanted : addDays(`${addMonths(month, 1)}-01`, -1)
}

/** What comes after a day: days off if there are any, otherwise whatever has a name. */
export function nextHolidays(days: Holiday[], after: string, count = 3): Holiday[] {
  const later = days.filter((h) => h.date > after)
  const off = later.filter((h) => h.public)
  return (off.length ? off : later).slice(0, count)
}

export function weekStart(locale = navigator.language): number {
  try {
    const l = new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } }
    return (l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 1
  } catch {
    return 1
  }
}
