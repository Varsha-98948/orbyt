import { Check, Pencil } from 'lucide-react'
import { useState } from 'react'
import { plainText } from '../editor/inline'
import { daysUntil, formatDue, timeAgo } from '../lib/dates'
import { pagePath } from '../lib/router'
import type { Deadline, Page, Task } from '../lib/types'
import { openDialog } from '../state/ui'
import { actions, useWorkspace } from '../state/workspace'
import { IconButton } from '../ui/Button'
import { Link } from '../ui/Link'
import { SwipeRow } from '../ui/SwipeRow'
import { useReflow } from '../ui/motion'
import { Nothing, type BodyProps } from './Nothing'

const DEFAULT_LIMIT = 6
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

const PageRows = ({ pages, note }: { pages: Page[]; note: (p: Page) => string }) => (
  <ul className="row-list">
    {pages.map((p) => (
      <li key={p.id}><Link to={pagePath(p.id)} className="item"><span className="page-icon" aria-hidden>{p.icon}</span><span className="truncate">{p.title}</span><small>{note(p)}</small></Link></li>
    ))}
  </ul>
)

export function PagesBody({ widget, mode }: BodyProps) {
  const { pages } = useWorkspace()
  const limit = widget.settings.limit ?? DEFAULT_LIMIT
  // "all" follows the mode you are in; a named mode always shows that one.
  const wanted = !widget.settings.mode || widget.settings.mode === 'all' ? mode : widget.settings.mode
  const recent = [...pages].sort((a, b) => b.updated_at.localeCompare(a.updated_at))
  if (widget.type === 'pinned_pages') {
    const pinned = recent.filter((p) => p.pinned && (!widget.settings.mode || widget.settings.mode === 'all' || p.mode === wanted)).slice(0, limit)
    return pinned.length ? <PageRows pages={pinned} note={(p) => p.mode} /> : <Nothing>Pin a page from its menu to keep it here.</Nothing>
  }
  if (widget.type === 'project_shortcuts') {
    const { mode: from } = widget.settings
    // Before modes could be chosen, this list was about projects and work.
    const wants = (p: Page) => (from === undefined ? p.mode === 'Projects' || p.mode === 'Work' : from === 'all' ? p.mode !== mode : p.mode === from)
    const others = recent.filter(wants).slice(0, widget.settings.limit ?? 8)
    return others.length ? <PageRows pages={others} note={(p) => p.mode} /> : <Nothing>{from && from !== 'all' ? `Pages you create in ${from} appear here.` : 'Pages from your other modes appear here.'}</Nothing>
  }
  const list = recent.filter((p) => p.mode === wanted).slice(0, limit)
  return list.length ? <PageRows pages={list} note={(p) => timeAgo(p.updated_at)} /> : <Nothing>No pages in {wanted} yet.</Nothing>
}

export function TasksBody({ widget, mode }: BodyProps) {
  const { tasks } = useWorkspace()
  // A task ticked here stays visible until you leave, so a slip is easy to undo.
  const [justDone, setJustDone] = useState<Set<string>>(new Set())
  const from = widget.settings.mode ?? mode
  const inMode = tasks.filter((t) => (from === 'all' || t.page_mode === from) && (widget.settings.showCompleted || !t.properties.checked || justDone.has(t.id)))
  const shown = inMode.slice(0, widget.settings.limit ?? DEFAULT_LIMIT)
  const list = useReflow<HTMLUListElement>(shown.map((t) => t.id).join())
  const toggle = (t: Task) => {
    setJustDone((s) => new Set(s).add(t.id))
    void actions.toggleTask(t)
  }
  if (!shown.length) return <Nothing>Nothing to do{from === 'all' ? '' : ` in ${from}`}. Checklist items from your pages show up here.</Nothing>
  return (
    <>
      <ul className="row-list" ref={list}>
        {shown.map((t) => (
          <SwipeRow key={t.id} data-key={t.id} className={`item${t.properties.checked ? ' is-done' : ''}`} right={{ label: t.properties.checked ? 'Not done' : 'Done', icon: <Check />, tone: 'good', run: () => toggle(t) }}>
            <input type="checkbox" className="check" checked={t.properties.checked === true} aria-label={plainText(t.content)} onChange={() => toggle(t)} />
            <span className="item-text">{plainText(t.content)}</span>
            <Link to={pagePath(t.page_id)} className="item-from truncate">{t.page_title}</Link>
          </SwipeRow>
        ))}
      </ul>
      {inMode.length > shown.length && <p className="widget-more">{plural(inMode.length - shown.length, 'more task')} on your pages</p>}
    </>
  )
}

export function DeadlinesBody({ widget, mode }: BodyProps) {
  const { deadlines } = useWorkspace()
  const [all, setAll] = useState(false)
  const from = widget.settings.mode ?? mode
  const list = deadlines.filter((d) => from === 'all' || d.mode === from)
  const open = list.filter((d) => d.status === 'pending')
  const done = list.filter((d) => d.status === 'completed').reverse()
  const limit = widget.settings.limit ?? 8
  const shown = [...(all ? open : open.slice(0, limit)), ...(all || widget.settings.showCompleted ? done : [])]
  const rows = useReflow<HTMLUListElement>(shown.map((d) => d.id).join())
  return (
    <>
      {shown.length ? <ul className="row-list" ref={rows}>{shown.map((d) => <DeadlineRow key={d.id} deadline={d} />)}</ul> : <Nothing>No open deadlines{from === 'all' ? '' : ` in ${from}`}.</Nothing>}
      {(done.length > 0 || open.length > limit) && (
        <p className="widget-more"><button type="button" onClick={() => setAll((a) => !a)}>{all ? 'Show fewer' : open.length > limit ? `Show all ${list.length}` : `Show ${done.length} done`}</button></p>
      )}
    </>
  )
}

function DeadlineRow({ deadline: d }: { deadline: Deadline }) {
  const days = daysUntil(d.due_date)
  const done = d.status === 'completed'
  const tone = done ? '' : days < 0 ? ' is-late' : days <= 1 ? ' is-near' : ''
  return (
    <SwipeRow
      data-key={d.id} className={`item${done ? ' is-done' : ''}`}
      right={{ label: done ? 'Not done' : 'Done', icon: <Check />, tone: 'good', run: () => void actions.toggleDeadline(d) }}
      left={{ label: 'Edit', icon: <Pencil />, run: () => openDialog({ type: 'deadline', deadline: d }) }}
    >
      <input type="checkbox" className="check" checked={done} aria-label={d.title} onChange={() => void actions.toggleDeadline(d)} />
      <span className="item-text">{d.title}</span>
      <small className={`due${tone}`}>{formatDue(d.due_date)}</small>
      <IconButton size="small" label={`Edit ${d.title}`} icon={<Pencil />} onClick={() => openDialog({ type: 'deadline', deadline: d })} />
    </SwipeRow>
  )
}
