import { ArrowUpRight, CalendarPlus, CheckSquare, FileText, Plus, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { daysUntil, formatDue, today } from '../lib/dates'
import { errorMessage } from '../lib/http'
import { pagePath, navigate } from '../lib/router'
import { findDay } from '../lib/when'
import { toast, toastError } from '../state/feedback'
import { actions, useWorkspace } from '../state/workspace'
import { Button, IconButton } from '../ui/Button'
import { Nothing, type BodyProps } from './Nothing'

type Kind = 'task' | 'deadline' | 'page'
const KINDS = [['task', 'Task', CheckSquare], ['deadline', 'Deadline', CalendarPlus], ['page', 'Page', FileText]] as const

/** One line in, the right thing out. A day in the text makes it a deadline, until someone says otherwise. */
export function CaptureBody({ mode }: BodyProps) {
  const { pages } = useWorkspace()
  const [text, setText] = useState('')
  const [chosen, setChosen] = useState<Kind | null>(null)
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const day = findDay(text)
  const kind = chosen ?? (day?.rest ? 'deadline' : 'task')
  const save = async () => {
    const line = text.trim()
    if (!line || busy) return box.current?.focus()
    setBusy(true)
    try {
      if (kind === 'deadline') {
        const title = day?.rest || line
        const due = day?.date ?? today()
        await actions.saveDeadline({ title: title.slice(0, 200), due_date: due, mode })
        toast(`${title.slice(0, 60)} is due ${formatDue(due).replace(/^To/, 'to')}`)
      } else if (kind === 'page') {
        const page = await actions.createPage({ title: line.slice(0, 200), mode, icon: '📝' }, { open: false })
        toast(`New page in ${mode}`, { action: { label: 'Open', run: () => navigate(pagePath(page.id)) } })
      } else {
        const list = pages.find((p) => p.mode === mode && p.title === 'Tasks')
        if (list) await actions.addTask(list.id, line)
        else {
          await actions.createPage({ title: 'Tasks', mode, icon: '🎯', initialBlocks: [{ type: 'checklist', content: line, properties: { checked: false } }] }, { open: false })
          toast('Added to a new page, “Tasks”')
        }
      }
      setText('')
      setChosen(null)
    } catch (err) {
      toastError(errorMessage(err))
    } finally {
      setBusy(false)
      box.current?.focus()
    }
  }
  return (
    <form className="capture" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <textarea
        ref={box} rows={2} value={text} maxLength={500} aria-label="What’s on your mind?" placeholder="Essay on tides, friday"
        onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void save() } }}
      />
      <div className="capture-foot">
        <div className="capture-kinds" role="group" aria-label="Save as">
          {KINDS.map(([id, label, Icon]) => <button key={id} type="button" aria-pressed={kind === id} onClick={() => { setChosen(id); box.current?.focus() }}><Icon aria-hidden />{label}</button>)}
        </div>
        <IconButton type="submit" variant="primary" disabled={busy} label="Save it" icon={<Plus />} />
      </div>
      <p className="capture-hint" aria-live="polite">{text.trim() ? (kind === 'deadline' ? `Due ${day ? formatDue(day.date).toLowerCase() : 'today'}, in ${mode}` : kind === 'page' ? `A new page in ${mode}` : `On your ${mode} task list`) : 'Mention a day and it becomes a deadline.'}</p>
    </form>
  )
}

export function NoteBody({ widget, save }: BodyProps) {
  const stored = widget.settings.text ?? ''
  const [text, setText] = useState(stored)
  const latest = useRef({ text, stored, save })
  useEffect(() => { latest.current = { text, stored, save } })
  useEffect(() => {
    if (text === stored) return
    const timer = setTimeout(() => save({ text }), 700)
    return () => clearTimeout(timer)
  }, [text, stored, save])
  // Leaving within that time still keeps it.
  useEffect(() => () => { const l = latest.current; if (l.text !== l.stored) l.save({ text: l.text }) }, [])
  return <textarea className="note" value={text} maxLength={2000} rows={5} aria-label={widget.title} placeholder="Wi-Fi password, a quote, the thing you keep forgetting…" onChange={(e) => setText(e.target.value)} />
}

const siteName = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url } }
/** Turns “github.com/x” into an address, or nothing. */
function readUrl(text: string): string | null {
  const t = text.trim()
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`)
    return ['http:', 'https:'].includes(url.protocol) && url.hostname.includes('.') ? url.href : null
  } catch {
    return null
  }
}

export function LinksBody({ widget, save }: BodyProps) {
  const links = widget.settings.links ?? []
  const [adding, setAdding] = useState(false)
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [wrong, setWrong] = useState(false)
  const add = () => {
    const address = readUrl(url)
    if (!address) return setWrong(true)
    save({ links: [...links, { url: address, title: title.trim() || siteName(address) }] })
    setUrl(''); setTitle(''); setWrong(false); setAdding(false)
  }
  return (
    <div className="links">
      {links.length > 0 && (
        <ul>
          {links.map((l, i) => (
            <li key={`${l.url}${i}`}>
              <a href={l.url} target="_blank" rel="noopener noreferrer"><span className="link-letter" aria-hidden>{l.title.slice(0, 1).toUpperCase()}</span><span className="truncate">{l.title}</span><ArrowUpRight aria-hidden /></a>
              <IconButton size="small" label={`Remove ${l.title}`} icon={<X />} onClick={() => save({ links: links.filter((_, n) => n !== i) })} />
            </li>
          ))}
        </ul>
      )}
      {adding || !links.length ? (
        <form onSubmit={(e) => { e.preventDefault(); add() }}>
          <input className="input" aria-label="Web address" placeholder="wikipedia.org" value={url} maxLength={500} autoFocus={adding} aria-invalid={wrong || undefined} onChange={(e) => { setUrl(e.target.value); setWrong(false) }} />
          <input className="input" aria-label="Name for it" placeholder="Name" value={title} maxLength={40} onChange={(e) => setTitle(e.target.value)} />
          {wrong && <p className="form-error" role="alert">That isn’t a web address. Try one like example.com.</p>}
          <span className="row"><Button size="small" type="submit" variant="primary">Add</Button>{links.length > 0 && <Button size="small" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>}</span>
        </form>
      ) : links.length < 12 && <Button size="small" variant="ghost" icon={<Plus aria-hidden />} onClick={() => setAdding(true)}>Add a site</Button>}
    </div>
  )
}

export function CountdownBody({ widget, save }: BodyProps) {
  const { date } = widget.settings
  const days = date ? daysUntil(date) : null
  return (
    <div className="countdown">
      {days === null ? <Nothing>Which day are you counting to?</Nothing> : (
        <p><b>{Math.abs(days)}</b> <span>{days === 0 ? 'It’s today' : `${Math.abs(days) === 1 ? 'day' : 'days'} ${days < 0 ? 'ago' : 'to go'}`}</span></p>
      )}
      <input className="input input-compact" type="date" aria-label={`Date for ${widget.title}`} value={date ?? ''} onChange={(e) => save({ date: e.target.value || undefined })} />
    </div>
  )
}

export function ProgressBody({ mode }: BodyProps) {
  const { tasks, deadlines } = useWorkspace()
  const mine = tasks.filter((t) => t.page_mode === mode)
  const due = deadlines.filter((d) => d.mode === mode)
  const rings = [
    { name: 'Tasks', done: mine.filter((t) => t.properties.checked).length, all: mine.length },
    { name: 'Deadlines', done: due.filter((d) => d.status === 'completed').length, all: due.length },
  ]
  if (!mine.length && !due.length) return <Nothing>Add a task or a deadline in {mode} and watch the rings close.</Nothing>
  return (
    <ul className="rings">
      {rings.map((r) => (
        <li key={r.name}>
          <svg viewBox="0 0 80 80" role="img" aria-label={`${r.done} of ${r.all} ${r.name.toLowerCase()} done`}>
            <circle cx="40" cy="40" r="34" /><circle cx="40" cy="40" r="34" pathLength="1" strokeDasharray={`${r.all ? r.done / r.all : 0} 1`} />
            <text x="40" y="46">{r.all ? `${Math.round((r.done / r.all) * 100)}%` : '–'}</text>
          </svg>
          <span><strong>{r.name}</strong><small>{r.done} of {r.all}</small></span>
        </li>
      ))}
    </ul>
  )
}
