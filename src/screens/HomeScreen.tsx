import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil, Plus, RotateCcw, SlidersHorizontal, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { daysUntil, formatDue, formatLongDate, timeAgo } from '../lib/dates'
import { errorMessage } from '../lib/http'
import { MODE_INFO } from '../lib/modes'
import { pagePath } from '../lib/router'
import { MODES, type DashboardLayout, type Deadline, type Mode, type Page, type Task, type Widget, type WidgetType } from '../lib/types'
import { confirm, toastError, useStore } from '../state/feedback'
import { customizingStore, openDialog } from '../state/ui'
import { actions, dashboardFor, useWorkspace } from '../state/workspace'
import { Button, IconButton } from '../ui/Button'
import { EmptyState } from '../ui/Feedback'
import { Checkbox, Field } from '../ui/Field'
import { Link } from '../ui/Link'
import { Menu, MenuItem } from '../ui/Menu'
import { ModeGlyph } from '../ui/Mode'
import './home.css'

const WIDGETS: Record<WidgetType, { name: string; about: string; settings: Widget['settings'] }> = {
  tasks: { name: 'Tasks', about: 'Unfinished checklist items from your pages', settings: { limit: 6, showCompleted: false } },
  deadlines: { name: 'Deadlines', about: 'What is due, soonest first', settings: {} },
  recent_pages: { name: 'Recent pages', about: 'Pages you changed last', settings: { limit: 6, mode: 'all' } },
  pinned_pages: { name: 'Pinned pages', about: 'Pages you pinned', settings: { limit: 6 } },
  project_shortcuts: { name: 'Project pages', about: 'Pages in Projects and Work', settings: { limit: 8 } },
}
const DEFAULT_LIMIT = 6
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function HomeScreen() {
  const { settings, tasks, deadlines, workspace, pages } = useWorkspace()
  const customizing = useStore(customizingStore)
  const mode = settings.active_mode
  const layout = dashboardFor(settings, mode)
  const open = tasks.filter((t) => !t.properties.checked && t.page_mode === mode).length
  const due = deadlines.filter((d) => d.status === 'pending' && d.mode === mode && daysUntil(d.due_date) <= 7)
  const late = due.filter((d) => daysUntil(d.due_date) < 0).length
  const shown = layout.widgets.filter((w) => w.enabled)

  return (
    <div className="screen home">
      <header className="home-head">
        <div>
          <h1>{formatLongDate(new Date())}</h1>
          <p className="muted">
            {[plural(open, 'open task'), `${plural(due.length - late, 'deadline')} this week`, late ? `${late} late` : ''].filter(Boolean).join(', ')} in {mode}.
          </p>
        </div>
        {!customizing && <Button variant="ghost" icon={<SlidersHorizontal aria-hidden />} onClick={() => customizingStore.set(true)}>Customise</Button>}
      </header>

      {!workspace.onboarded_at && <Welcome mode={mode} empty={pages.length === 0} />}
      {customizing ? <Customize mode={mode} layout={layout} /> : shown.length ? (
        <div className="widgets">{shown.map((w) => <WidgetView key={w.id} widget={w} mode={mode} />)}</div>
      ) : (
        <EmptyState title={`Your ${mode} home is empty`} actions={<><Button variant="primary" onClick={() => customizingStore.set(true)}>Add something</Button><Button onClick={() => void actions.resetInterface('dashboard', mode)}>Use the standard layout</Button></>}>
          Choose what you want to see here first.
        </EmptyState>
      )}
    </div>
  )
}

/** Shown until it is dismissed. */
function Welcome({ mode, empty }: { mode: Mode; empty: boolean }) {
  const [busy, setBusy] = useState(false)
  const dismiss = async () => {
    setBusy(true)
    try {
      await actions.updateWorkspace({ onboarded: true })
    } catch (err) {
      toastError(errorMessage(err))
      setBusy(false)
    }
  }
  return (
    <section className="welcome" aria-labelledby="welcome-title">
      <h2 id="welcome-title">Welcome to Orbyt</h2>
      <p>Your workspace has four modes. Each one keeps its own pages, tasks and home screen, so work stays out of the way when you study.</p>
      <ul>
        {MODES.map((m) => (
          <li key={m}>
            <button type="button" aria-pressed={m === mode} onClick={() => void actions.setMode(m)}><ModeGlyph mode={m} /><strong>{m}</strong><small>{MODE_INFO[m].about}</small></button>
          </li>
        ))}
      </ul>
      <div className="row">
        {empty && <Button variant="primary" onClick={() => openDialog({ type: 'new-page' })}>Write your first page</Button>}
        <Button busy={busy} variant={empty ? 'secondary' : 'primary'} onClick={() => void dismiss()}>Got it</Button>
      </div>
    </section>
  )
}

function WidgetView({ widget, mode }: { widget: Widget; mode: Mode }) {
  const add: Partial<Record<WidgetType, { label: string; run: () => void }>> = {
    tasks: { label: 'New task', run: () => openDialog({ type: 'new-task' }) },
    deadlines: { label: 'New deadline', run: () => openDialog({ type: 'deadline' }) },
    recent_pages: { label: 'New page', run: () => openDialog({ type: 'new-page' }) },
  }
  const action = add[widget.type]
  const Body = BODIES[widget.type]
  return (
    <section className={`widget widget-${widget.type}`} aria-label={widget.title}>
      <div className="widget-head">
        <h2>{widget.title}</h2>
        {action && <IconButton size="small" label={action.label} icon={<Plus />} onClick={action.run} />}
      </div>
      <Body widget={widget} mode={mode} />
    </section>
  )
}

interface BodyProps { widget: Widget; mode: Mode }
const Nothing = ({ children }: { children: ReactNode }) => <p className="widget-empty">{children}</p>

const PageRows = ({ pages, note }: { pages: Page[]; note: (p: Page) => string }) => (
  <ul className="row-list">
    {pages.map((p) => (
      <li key={p.id}><Link to={pagePath(p.id)} className="item"><span className="page-icon" aria-hidden>{p.icon}</span><span className="truncate">{p.title}</span><small>{note(p)}</small></Link></li>
    ))}
  </ul>
)

function PagesBody({ widget, mode }: BodyProps) {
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
    const projects = recent.filter((p) => p.mode === 'Projects' || p.mode === 'Work').slice(0, widget.settings.limit ?? 8)
    return projects.length ? <PageRows pages={projects} note={(p) => p.mode} /> : <Nothing>Pages you create in Projects or Work appear here.</Nothing>
  }
  const list = recent.filter((p) => p.mode === wanted).slice(0, limit)
  return list.length ? <PageRows pages={list} note={(p) => timeAgo(p.updated_at)} /> : <Nothing>No pages in {wanted} yet.</Nothing>
}

function TasksBody({ widget, mode }: BodyProps) {
  const { tasks } = useWorkspace()
  // A task ticked here stays visible until you leave, so a slip is easy to undo.
  const [justDone, setJustDone] = useState<Set<string>>(new Set())
  const inMode = tasks.filter((t) => t.page_mode === mode && (widget.settings.showCompleted || !t.properties.checked || justDone.has(t.id)))
  const shown = inMode.slice(0, widget.settings.limit ?? DEFAULT_LIMIT)
  const toggle = (t: Task) => {
    setJustDone((s) => new Set(s).add(t.id))
    void actions.toggleTask(t)
  }
  if (!shown.length) return <Nothing>Nothing to do in {mode}. Checklist items from your pages show up here.</Nothing>
  return (
    <>
      <ul className="row-list">
        {shown.map((t) => (
          <li key={t.id} className={`item${t.properties.checked ? ' is-done' : ''}`}>
            <input type="checkbox" className="check" checked={t.properties.checked === true} aria-label={t.content} onChange={() => toggle(t)} />
            <span className="item-text">{t.content}</span>
            <Link to={pagePath(t.page_id)} className="item-from truncate">{t.page_title}</Link>
          </li>
        ))}
      </ul>
      {inMode.length > shown.length && <p className="widget-more">{plural(inMode.length - shown.length, 'more task')} on your pages</p>}
    </>
  )
}

function DeadlinesBody({ widget, mode }: BodyProps) {
  const { deadlines } = useWorkspace()
  const [all, setAll] = useState(false)
  const list = deadlines.filter((d) => d.mode === mode)
  const open = list.filter((d) => d.status === 'pending')
  const done = list.filter((d) => d.status === 'completed').reverse()
  const limit = widget.settings.limit ?? 8
  const shown = [...(all ? open : open.slice(0, limit)), ...(all || widget.settings.showCompleted ? done : [])]
  return (
    <>
      {shown.length ? <ul className="row-list">{shown.map((d) => <DeadlineRow key={d.id} deadline={d} />)}</ul> : <Nothing>No open deadlines in {mode}.</Nothing>}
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
    <li className={`item${done ? ' is-done' : ''}`}>
      <input type="checkbox" className="check" checked={done} aria-label={d.title} onChange={() => void actions.toggleDeadline(d)} />
      <span className="item-text">{d.title}</span>
      <small className={`due${tone}`}>{formatDue(d.due_date)}</small>
      <IconButton size="small" label={`Edit ${d.title}`} icon={<Pencil />} onClick={() => openDialog({ type: 'deadline', deadline: d })} />
    </li>
  )
}

const BODIES: Record<WidgetType, (props: BodyProps) => ReactNode> = {
  tasks: TasksBody, deadlines: DeadlinesBody, recent_pages: PagesBody, pinned_pages: PagesBody, project_shortcuts: PagesBody,
}

function Customize({ mode, layout }: { mode: Mode; layout: DashboardLayout }) {
  const { settings } = useWorkspace()
  const { widgets } = layout
  const save = (next: Widget[]) => void actions.saveDashboard(mode, { widgets: next })
  const change = (id: string, changes: Partial<Widget>) => save(widgets.map((w) => (w.id === id ? { ...w, ...changes } : w)))
  const move = (i: number, by: -1 | 1) => {
    const next = [...widgets]
    ;[next[i], next[i + by]] = [next[i + by], next[i]]
    save(next)
  }
  const reset = async () => {
    const yes = await confirm({ title: `Reset your ${mode} home?`, body: 'It goes back to the standard layout. Your pages, tasks and deadlines stay, and other modes don’t change.', action: 'Reset' })
    if (yes) await actions.resetInterface('dashboard', mode)
  }
  return (
    <section className="customize" aria-labelledby="customize-title">
      <div className="customize-head">
        <div><h2 id="customize-title">Customise your {mode} home</h2><p className="muted">Changes are saved as you make them. Other modes keep their own layout.</p></div>
        <div className="row">
          {settings.can_undo && <Button variant="ghost" onClick={() => void actions.undoInterface()}>Undo last reset</Button>}
          <Button variant="ghost" icon={<RotateCcw aria-hidden />} onClick={() => void reset()}>Reset</Button>
          <Button variant="primary" onClick={() => customizingStore.set(false)}>Done</Button>
        </div>
      </div>
      <ol>
        {widgets.map((w, i) => (
          <li key={w.id} className={w.enabled ? '' : 'is-hidden'}>
            <div className="customize-row">
              <TitleField widget={w} onSave={(title) => change(w.id, { title })} />
              <IconButton label={w.enabled ? `Hide ${w.title}` : `Show ${w.title}`} icon={w.enabled ? <Eye /> : <EyeOff />} onClick={() => change(w.id, { enabled: !w.enabled })} />
              <IconButton label={`Move ${w.title} up`} icon={<ArrowUp />} disabled={i === 0} onClick={() => move(i, -1)} />
              <IconButton label={`Move ${w.title} down`} icon={<ArrowDown />} disabled={i === widgets.length - 1} onClick={() => move(i, 1)} />
              <IconButton label={`Remove ${w.title}`} icon={<Trash2 />} onClick={() => save(widgets.filter((x) => x.id !== w.id))} />
            </div>
            <div className="customize-options">
              <span className="muted">{WIDGETS[w.type].about}</span>
              {w.type !== 'deadlines' && (
                <label>Show up to <select className="input input-compact" value={w.settings.limit ?? DEFAULT_LIMIT} onChange={(e) => change(w.id, { settings: { ...w.settings, limit: Number(e.target.value) } })}>
                  {[...new Set([3, 5, 6, 8, 10, 15, 20, w.settings.limit ?? DEFAULT_LIMIT])].sort((a, b) => a - b).map((n) => <option key={n}>{n}</option>)}
                </select></label>
              )}
              {(w.type === 'recent_pages' || w.type === 'pinned_pages') && (
                <label>From <select className="input input-compact" value={w.settings.mode ?? 'all'} onChange={(e) => change(w.id, { settings: { ...w.settings, mode: e.target.value as Mode | 'all' } })}>
                  <option value="all">{w.type === 'recent_pages' ? 'this mode' : 'all modes'}</option>{MODES.map((m) => <option key={m}>{m}</option>)}
                </select></label>
              )}
              {(w.type === 'tasks' || w.type === 'deadlines') && <Checkbox label="Include finished ones" checked={w.settings.showCompleted === true} onChange={(e) => change(w.id, { settings: { ...w.settings, showCompleted: e.target.checked } })} />}
            </div>
          </li>
        ))}
      </ol>
      <Menu label="Add to home" trigger={(props) => <Button icon={<Plus aria-hidden />} {...props}>Add</Button>}>
        {(Object.keys(WIDGETS) as WidgetType[]).map((type) => (
          <MenuItem key={type} onSelect={() => save([...widgets, { id: `w-${crypto.randomUUID().slice(0, 8)}`, type, title: WIDGETS[type].name, enabled: true, settings: WIDGETS[type].settings }])}>{WIDGETS[type].name}</MenuItem>
        ))}
      </Menu>
    </section>
  )
}

function TitleField({ widget, onSave }: { widget: Widget; onSave: (title: string) => void }) {
  const [value, setValue] = useState(widget.title)
  const [stored, setStored] = useState(widget.title)
  if (stored !== widget.title) {
    // Reset or undone elsewhere.
    setStored(widget.title)
    setValue(widget.title)
  }
  const commit = () => {
    const title = value.trim() || WIDGETS[widget.type].name
    setValue(title)
    if (title !== widget.title) onSave(title)
  }
  return (
    <Field label={`Title for ${WIDGETS[widget.type].name.toLowerCase()}`}>
      <input value={value} maxLength={60} onChange={(e) => setValue(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit() }} />
    </Field>
  )
}
