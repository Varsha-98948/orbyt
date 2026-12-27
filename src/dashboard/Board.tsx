import { ArrowLeft, ArrowRight, GripVertical, Plus, RotateCcw, SlidersHorizontal, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { isHex } from '../lib/color'
import { TONES, toneName, toneProps } from '../lib/modes'
import type { DashboardLayout, Mode, TileSize, Widget, WidgetType } from '../lib/types'
import { confirm, toast } from '../state/feedback'
import { customizingStore, openDialog } from '../state/ui'
import { actions, useWorkspace } from '../state/workspace'
import { Button, IconButton } from '../ui/Button'
import { ColourField } from '../ui/ColourField'
import { Count, EmptyState } from '../ui/Feedback'
import { Checkbox, Field, Segments } from '../ui/Field'
import { Popover } from '../ui/Menu'
import { SIZES, TILES, TYPES, newTile, sizeOf } from './catalogue'
import { CalendarBody } from './Calendar'
import { DeadlinesBody, PagesBody, TasksBody } from './lists'
import type { BodyProps } from './Nothing'
import { CaptureBody, CountdownBody, LinksBody, NoteBody, ProgressBody } from './small'
import { useBoard } from './useBoard'
import './dashboard.css'

const BODIES: Record<WidgetType, (props: BodyProps) => ReactNode> = {
  agenda: CalendarBody, capture: CaptureBody, tasks: TasksBody, deadlines: DeadlinesBody,
  recent_pages: PagesBody, pinned_pages: PagesBody, project_shortcuts: PagesBody, note: NoteBody, links: LinksBody, countdown: CountdownBody, progress: ProgressBody,
}
const same = (a: Widget[], b: Widget[]) => a.length === b.length && a.every((w, i) => w === b[i])

export function Board({ mode, layout, editing }: { mode: Mode; layout: DashboardLayout; editing: boolean }) {
  // While a tile is being moved or stretched, the board is ahead of what is saved.
  const [draft, setDraft] = useState<Widget[] | null>(null)
  const widgets = draft ?? layout.widgets
  const shown = widgets.filter((w) => w.enabled)
  const saved = useRef(layout.widgets)
  const ahead = useRef<Widget[] | null>(null)
  useEffect(() => { saved.current = layout.widgets })
  const save = useCallback((next: Widget[]) => void actions.saveDashboard(mode, { widgets: next }), [mode])
  const now = () => ahead.current ?? saved.current
  const plan = (next: Widget[]) => { ahead.current = next; setDraft(next) }

  const move = (list: Widget[], key: string, to: string) => {
    const next = list.filter((w) => w.id !== key)
    const [from, target] = [list.findIndex((w) => w.id === key), list.findIndex((w) => w.id === to)]
    next.splice(next.findIndex((w) => w.id === to) + (from < target ? 1 : 0), 0, list[from])
    return next
  }
  const board = useBoard(shown.map((w) => `${w.id}:${sizeOf(w)}`).join(), {
    onOrder: (key, to) => plan(move(now(), key, to)),
    onSize: (key, size) => plan(now().map((w) => (w.id === key ? { ...w, settings: { ...w.settings, size } } : w))),
    onDrop: () => {
      const next = ahead.current
      ahead.current = null
      setDraft(null)
      if (next && !same(next, saved.current)) save(next)
    },
  })
  const step = (id: string, by: -1 | 1) => {
    const other = shown[shown.findIndex((w) => w.id === id) + by]
    if (other) save(move(saved.current, id, other.id))
  }
  const change = useCallback((id: string, changes: Partial<Widget>) => save(saved.current.map((w) => (w.id === id ? { ...w, ...changes } : w))), [save])
  const remove = (tile: Widget) => {
    const before = saved.current
    save(before.filter((w) => w.id !== tile.id))
    toast(`Took “${tile.title}” off your home`, { action: { label: 'Undo', run: () => save(before) } })
  }

  return (
    <>
      {shown.length > 0 ? (
        <div className={`board${editing ? ' is-editing' : ''}`} ref={board.ref}>
          {shown.map((w, i) => (
            <Tile
              key={w.id} widget={w} mode={mode} editing={editing} first={i === 0} last={i === shown.length - 1}
              onLift={board.lift} onStretch={board.stretch} onStep={(by) => step(w.id, by)} onChange={change} onRemove={() => remove(w)}
            />
          ))}
        </div>
      ) : !editing && (
        <EmptyState title={`Your ${mode} home is empty`} actions={<><Button variant="primary" onClick={() => customizingStore.set(true)}>Add something</Button><Button onClick={() => void actions.resetInterface('dashboard', mode)}>Use the standard layout</Button></>}>
          Choose what you want to see here first.
        </EmptyState>
      )}
      {editing && <Shelf mode={mode} widgets={widgets} onAdd={(type) => save([...saved.current, newTile(type)])} onShow={(id) => change(id, { enabled: true })} />}
    </>
  )
}

interface TileProps {
  widget: Widget; mode: Mode; editing: boolean; first: boolean; last: boolean
  onLift: (e: ReactPointerEvent<HTMLElement>) => void
  onStretch: (e: ReactPointerEvent<HTMLElement>) => void
  onStep: (by: -1 | 1) => void
  onChange: (id: string, changes: Partial<Widget>) => void
  onRemove: () => void
}

function Tile({ widget, mode, editing, first, last, onLift, onStretch, onStep, onChange, onRemove }: TileProps) {
  const { icon: Icon } = TILES[widget.type]
  const Body = BODIES[widget.type]
  const { settings } = widget
  const latest = useRef(settings)
  useEffect(() => { latest.current = settings })
  const save = useCallback((changes: Partial<Widget['settings']>) => onChange(widget.id, { settings: { ...latest.current, ...changes } }), [onChange, widget.id])
  const tone = settings.tone ? toneProps(settings.tone) : null
  const add = editing ? undefined : { tasks: { label: 'New task', run: () => openDialog({ type: 'new-task' }) }, deadlines: { label: 'New deadline', run: () => openDialog({ type: 'deadline' }) }, recent_pages: { label: 'New page', run: () => openDialog({ type: 'new-page' }) } }[widget.type as string]
  const keys = (e: KeyboardEvent) => {
    const by = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0
    if (by) { e.preventDefault(); onStep(by) }
  }
  return (
    <section className={`tile tile-${widget.type}${tone ? ' is-toned' : ''}`} data-key={widget.id} data-size={sizeOf(widget)} aria-label={widget.title} {...tone}>
      <div className="tile-head">
        {editing ? <button type="button" className="tile-grip" aria-label={`Move ${widget.title}. Use the arrow keys.`} title="Drag to move" onPointerDown={onLift} onKeyDown={keys}><GripVertical aria-hidden /></button> : <Icon className="tile-icon" aria-hidden />}
        <h2>{widget.title}</h2>
        {!editing && <TileCount widget={widget} mode={mode} />}
        <span className="tile-tools">
          {add && <IconButton size="small" label={add.label} icon={<Plus />} onClick={add.run} />}
          {editing && (
            <>
              <Popover label={`Settings for ${widget.title}`} align="end" className="tile-settings" trigger={(props) => <IconButton size="small" label={`Change ${widget.title}`} icon={<SlidersHorizontal />} {...props} />}>
                {() => <TileSettings widget={widget} first={first} last={last} onStep={onStep} onChange={onChange} save={save} />}
              </Popover>
              <IconButton size="small" label={`Remove ${widget.title}`} icon={<Trash2 />} onClick={onRemove} />
            </>
          )}
        </span>
      </div>
      <div className="tile-body" inert={editing && widget.type !== 'links' && widget.type !== 'countdown'}><Body widget={widget} mode={mode} save={save} /></div>
      {editing && <span className="tile-stretch" aria-hidden title="Drag to resize" onPointerDown={onStretch} />}
    </section>
  )
}

function TileCount({ widget, mode }: { widget: Widget; mode: Mode }) {
  const { tasks, deadlines } = useWorkspace()
  const from = widget.settings.mode ?? mode
  const count = widget.type === 'tasks' ? tasks.filter((t) => (from === 'all' || t.page_mode === from) && !t.properties.checked).length
    : widget.type === 'deadlines' ? deadlines.filter((d) => (from === 'all' || d.mode === from) && d.status === 'pending').length : 0
  return <Count value={count} label="open" />
}

function TileSettings({ widget: w, first, last, onStep, onChange, save }: Pick<TileProps, 'widget' | 'first' | 'last' | 'onStep' | 'onChange'> & { save: BodyProps['save'] }) {
  const { modes } = useWorkspace()
  const { settings } = w
  const { scope } = TILES[w.type]
  const own = isHex(settings.tone) ? settings.tone : undefined
  return (
    <div className="form tile-form">
      <TitleField widget={w} onSave={(title) => onChange(w.id, { title })} />
      <Segments label="Width" hideLabel={false} wide value={String(sizeOf(w)) as '2'} options={SIZES.map((s) => ({ value: String(s.value) as '2', label: s.label }))} onChange={(v) => save({ size: Number(v) as TileSize })} />
      {(settings.limit !== undefined || scope || w.type === 'agenda') && <div className="tile-pair">
        {settings.limit !== undefined && (
          <Field label="Show up to"><select value={settings.limit} onChange={(e) => save({ limit: Number(e.target.value) })}>{[...new Set([3, 5, 6, 8, 10, 15, 20, settings.limit])].sort((a, b) => a - b).map((n) => <option key={n}>{n}</option>)}</select></Field>
        )}
        {(scope || w.type === 'agenda') && (
          <Field label={w.type === 'agenda' ? 'Deadlines from' : 'From'}>
            <select value={settings.mode ?? (scope === 'mode' ? '' : 'all')} onChange={(e) => save({ mode: e.target.value || undefined })}>
              {scope === 'mode' && <option value="">The mode I’m in</option>}
              <option value="all">{w.type === 'recent_pages' ? 'The mode I’m in' : w.type === 'project_shortcuts' ? 'All other modes' : 'All modes'}</option>
              {modes.map((m) => <option key={m.name}>{m.name}</option>)}
            </select>
          </Field>
        )}
      </div>}
      {scope === 'mode' && <Checkbox label="Include finished ones" checked={settings.showCompleted === true} onChange={(e) => save({ showCompleted: e.target.checked })} />}
      <fieldset className="tile-tones">
        <legend>Colour</legend>
        <button type="button" className="tone-dot is-plain" aria-label="No colour" title="No colour" aria-pressed={!settings.tone} onClick={() => save({ tone: undefined })} />
        {TONES.map((t) => <button key={t} type="button" className="tone-dot" data-tone={t} aria-label={toneName(t)} title={toneName(t)} aria-pressed={settings.tone === t} onClick={() => save({ tone: t })} />)}
        <ColourField label="Your own" value={own} shown={own ?? '#8a7bd8'} onChange={(tone) => save({ tone })} />
      </fieldset>
      <div className="row"><Button size="small" icon={<ArrowLeft aria-hidden />} disabled={first} onClick={() => onStep(-1)}>Earlier</Button><Button size="small" icon={<ArrowRight aria-hidden />} disabled={last} onClick={() => onStep(1)}>Later</Button></div>
    </div>
  )
}

function TitleField({ widget, onSave }: { widget: Widget; onSave: (title: string) => void }) {
  const [value, setValue] = useState(widget.title)
  const commit = () => {
    const title = value.trim() || TILES[widget.type].name
    setValue(title)
    if (title !== widget.title) onSave(title)
  }
  return <Field label="Title"><input value={value} maxLength={60} onChange={(e) => setValue(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit() }} /></Field>
}

/** Everything that can be put on the board. */
function Shelf({ mode, widgets, onAdd, onShow }: { mode: Mode; widgets: Widget[]; onAdd: (type: WidgetType) => void; onShow: (id: string) => void }) {
  const { settings } = useWorkspace()
  const hidden = widgets.filter((w) => !w.enabled)
  const reset = async () => {
    const yes = await confirm({ title: `Reset your ${mode} home?`, body: 'It goes back to the standard layout. Your pages, tasks and deadlines stay, and other modes don’t change.', action: 'Reset' })
    if (yes) await actions.resetInterface('dashboard', mode)
  }
  return (
    <section className="shelf" aria-labelledby="shelf-title">
      <div className="shelf-head">
        <div><h2 id="shelf-title">Add to your {mode} home</h2><p className="muted">Drag tiles by their dots and pull their right edge to resize. Every mode keeps a home of its own.</p></div>
        <div className="row">
          {settings.can_undo && <Button variant="ghost" onClick={() => void actions.undoInterface()}>Undo last reset</Button>}
          <Button variant="ghost" icon={<RotateCcw aria-hidden />} onClick={() => void reset()}>Reset</Button>
        </div>
      </div>
      <ul>
        {hidden.map((w) => { const { icon: Icon } = TILES[w.type]; return <li key={w.id}><button type="button" onClick={() => onShow(w.id)}><Icon aria-hidden /><span><strong>{w.title}</strong><small>Hidden. Press to show it again</small></span></button></li> })}
        {TYPES.map((type) => {
          const { icon: Icon, name, about, many } = TILES[type]
          const has = widgets.some((w) => w.type === type)
          if (hidden.some((w) => w.type === type) && !many) return null
          return <li key={type}><button type="button" disabled={has && !many} onClick={() => onAdd(type)}><Icon aria-hidden /><span><strong>{name}</strong><small>{has && !many ? 'Already on your home' : about}</small></span></button></li>
        })}
      </ul>
    </section>
  )
}
