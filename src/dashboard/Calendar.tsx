import { CalendarPlus, ChevronLeft, ChevronRight, Target } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { formatDue, toDateString } from '../lib/dates'
import { toneProps } from '../lib/modes'
import type { Deadline, Holiday } from '../lib/types'
import { loadHolidays, useHolidays } from '../state/holidays'
import { openDialog } from '../state/ui'
import { actions, useWorkspace } from '../state/workspace'
import { Button, IconButton } from '../ui/Button'
import { addDays, addMonths, at, monthOf, nextHolidays, sameDayIn, weekStart, weeksOf } from './month'
import { Nothing, type BodyProps } from './Nothing'

/** Today, also after midnight. */
function useToday() {
  const [day, setDay] = useState(() => toDateString(new Date()))
  useEffect(() => {
    const tick = () => setDay(toDateString(new Date()))
    const timer = setInterval(tick, 60_000)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick) }
  }, [])
  return day
}

const say = (day: string, style: Intl.DateTimeFormatOptions) => at(day).toLocaleDateString(undefined, style)
const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }

/** A month with every holiday and deadline in it, and what the chosen day is about. */
export function CalendarBody({ widget, save }: BodyProps) {
  const { deadlines, modes, workspace } = useWorkspace()
  const today = useToday()
  const [picked, setPicked] = useState<string | null>(null)
  const [way, setWay] = useState(0)
  const grid = useRef<HTMLTableElement>(null)
  const follow = useRef(false)
  const day = picked ?? today
  const month = monthOf(day)
  const year = Number(day.slice(0, 4))
  const from = widget.settings.country ?? workspace.timezone ?? 'UTC'
  const holidays = useHolidays(from, year)
  useEffect(() => { void loadHolidays(from, year) }, [from, year])
  // The arrow keys move the focus along with the chosen day.
  useEffect(() => {
    if (follow.current) grid.current?.querySelector<HTMLElement>('[aria-pressed=true]')?.focus()
    follow.current = false
  }, [day])

  const pick = (next: string) => {
    const there = monthOf(next)
    if (there !== month) setWay(there > month ? 1 : -1)
    setPicked(next)
  }
  const turn = (by: number) => { const there = addMonths(month, by); pick(there === monthOf(today) ? today : `${there}-01`) }
  const keys = (e: KeyboardEvent) => {
    const by = STEPS[e.key]
    const to = by ? addDays(day, by) : e.key === 'PageUp' ? sameDayIn(addMonths(month, -1), day) : e.key === 'PageDown' ? sameDayIn(addMonths(month, 1), day) : null
    if (!to || e.ctrlKey || e.metaKey || e.altKey) return
    e.preventDefault()
    follow.current = true
    pick(to)
  }

  const wanted = widget.settings.mode
  const named = new Map<string, Holiday[]>()
  for (const h of holidays?.data?.days ?? []) named.set(h.date, [...(named.get(h.date) ?? []), h])
  const due = new Map<string, Deadline[]>()
  for (const d of deadlines) if (d.status === 'pending' && (!wanted || wanted === 'all' || d.mode === wanted)) due.set(d.due_date, [...(due.get(d.due_date) ?? []), d])
  const toneOf = (d: Deadline) => { const t = toneProps(modes.find((m) => m.name === d.mode)?.tone ?? 'sky'); return { 'data-tone': t['data-tone'], style: t.style } }

  const weeks = weeksOf(month, weekStart())
  const here = named.get(day) ?? []
  const dueHere = due.get(day) ?? []
  const coming = nextHolidays(holidays?.data?.days ?? [], day)
  const { countries = [], country } = holidays?.data ?? {}

  return (
    <div className="calendar">
      <div className="cal-month">
        <div className="cal-head">
          <h3 aria-live="polite">{say(day, { month: 'long', year: 'numeric' })}</h3>
          {day !== today && <Button size="small" onClick={() => pick(today)}>Today</Button>}
          <IconButton label="Previous month" size="small" icon={<ChevronLeft />} onClick={() => turn(-1)} />
          <IconButton label="Next month" size="small" icon={<ChevronRight />} onClick={() => turn(1)} />
        </div>
        <table ref={grid} key={month} className={way ? (way > 0 ? 'is-later' : 'is-earlier') : undefined} aria-label={say(day, { month: 'long', year: 'numeric' })} onKeyDown={keys}>
          <thead><tr>{weeks[0].map((d) => <th key={d} scope="col" aria-label={say(d, { weekday: 'long' })}>{say(d, { weekday: 'short' }).slice(0, 3)}</th>)}</tr></thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={week[0]}>
                {week.map((d) => {
                  const names = named.get(d) ?? []
                  const todo = due.get(d) ?? []
                  const about = [...names.map((h) => h.name), ...todo.map((t) => `${t.title} is due`)]
                  return (
                    <td key={d}>
                      <button
                        type="button" className={`cal-day${monthOf(d) === month ? '' : ' is-other'}${names.some((h) => h.public) ? ' is-off' : ''}`} tabIndex={d === day ? 0 : -1}
                        aria-pressed={d === day} aria-current={d === today ? 'date' : undefined} title={about.join('\n') || undefined}
                        aria-label={[`${Number(d.slice(8))} ${say(d, { month: 'long' })}`, ...about].join(', ')} onClick={() => pick(d)}
                      >
                        <b>{Number(d.slice(8))}</b>
                        <span className="cal-marks" aria-hidden>
                          {names.length > 0 && <i className="is-holiday" />}
                          {todo.slice(0, 3).map((t) => <i key={t.id} {...toneOf(t)} />)}
                        </span>
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="cal-side">
        <h3><span>{say(day, { weekday: 'long' })}</span>{' '}{say(day, { day: 'numeric', month: 'long' })}</h3>
        {here.length + dueHere.length > 0 ? (
          <ul className="cal-list" key={day}>
            {here.map((h) => <li key={h.name} className={h.public ? 'is-off' : undefined}><i className="is-holiday" aria-hidden /><span><strong>{h.name}</strong><small>{h.public ? 'Public holiday' : 'Observance'}{h.note && `. ${h.note}`}</small></span></li>)}
            {dueHere.map((d) => (
              <li key={d.id}>
                <i {...toneOf(d)} aria-hidden />
                <button type="button" onClick={() => openDialog({ type: 'deadline', deadline: d })}><strong>{d.title}</strong><small><Target aria-hidden />Due, {d.mode}</small></button>
                <input type="checkbox" className="check" checked={false} aria-label={`Done: ${d.title}`} onChange={() => void actions.toggleDeadline(d)} />
              </li>
            ))}
          </ul>
        ) : <Nothing>{holidays?.data || holidays?.problem ? day === today ? 'Nothing today.' : 'Nothing on this day.' : 'Loading holidays…'}</Nothing>}
        <Button size="small" icon={<CalendarPlus aria-hidden />} onClick={() => openDialog({ type: 'deadline', date: day })}>Add a deadline</Button>
        {coming.length > 0 && (
          <div className="cal-next">
            <h4>Next holidays</h4>
            <ul>{coming.map((h) => <li key={h.date + h.name}><button type="button" onClick={() => pick(h.date)}><span>{h.name}</span><small>{formatDue(h.date, today)}</small></button></li>)}</ul>
          </div>
        )}
        {holidays?.problem && <p className="cal-problem" role="status">{holidays.problem} <button type="button" onClick={() => void loadHolidays(from, year)}>Try again</button></p>}
        {countries.length > 0 && (
          <label className="cal-country">
            Holidays in
            <select value={country ?? ''} onChange={(e) => save({ country: e.target.value })}>
              {!country && <option value="" disabled>choose a country</option>}
              {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
          </label>
        )}
      </div>
    </div>
  )
}
