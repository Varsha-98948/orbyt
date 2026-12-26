/** Dates are `YYYY-MM-DD` in the user's own calendar. */

const pad = (n: number) => String(n).padStart(2, '0')
export const toDateString = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const today = () => toDateString(new Date())

/** A date-only value at local noon, so no time zone can move it to another day. */
const parse = (date: string) => new Date(`${date}T12:00:00`)

export const daysUntil = (date: string, from = today()) => Math.round((parse(date).getTime() - parse(from).getTime()) / 86_400_000)

export function formatDue(date: string, from = today()): string {
  const days = daysUntil(date, from)
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days === -1) return 'Yesterday'
  if (days < 0) return `${-days} days late`
  if (days < 7) return parse(date).toLocaleDateString(undefined, { weekday: 'long' })
  const sameYear = date.slice(0, 4) === from.slice(0, 4)
  return parse(date).toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })
}

export const formatLongDate = (d: Date) => d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })

export const formatDateTime = (iso: string, timeZone?: string | null) =>
  new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: timeZone ?? undefined })

export function timeAgo(iso: string, now = Date.now()): string {
  const minutes = Math.round((now - new Date(iso).getTime()) / 60_000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  if (days < 7) return days === 1 ? 'Yesterday' : `${days} days ago`
  const d = new Date(iso)
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) })
}
