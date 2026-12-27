import { CalendarClock, ExternalLink, LoaderCircle, Search, Sparkle, SquareCheck } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { api } from '../lib/api'
import { commands as allCommands, shortcutLabel, type Command } from '../lib/commands'
import { formatDue } from '../lib/dates'
import { errorMessage } from '../lib/http'
import { navigate, pagePath } from '../lib/router'
import { plainText } from '../editor/inline'
import type { SearchResult } from '../lib/types'
import { openDialog } from '../state/ui'
import { actions, useWorkspace } from '../state/workspace'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Segments } from '../ui/Field'
import { ModeGlyph } from '../ui/Mode'

interface Option { id: string; label: ReactNode; note?: ReactNode; icon?: ReactNode; end?: ReactNode; run: () => void }
interface Group { title: string; options: Option[] }

const DELAY_MS = 160

/** How well a command matches: 0 is best, null is no match. */
function rank(command: Command, q: string): number | null {
  const label = command.label.toLowerCase()
  if (label.startsWith(q)) return 0
  if (label.includes(` ${q}`)) return 1
  if (q.split(/\s+/).every((w) => `${label} ${command.keywords ?? ''}`.includes(w))) return 2
  return null
}

function Marked({ text, query }: { text: string; query: string }) {
  const at = text.toLowerCase().indexOf(query.toLowerCase())
  if (!query || at < 0) return text
  return <>{text.slice(0, at)}<mark>{text.slice(at, at + query.length)}</mark>{text.slice(at + query.length)}</>
}

export default function Palette({ onClose, initialQuery = '' }: { onClose: () => void; initialQuery?: string }) {
  const { pages, shared, settings, deadlines } = useWorkspace()
  const [query, setQuery] = useState(initialQuery)
  const [scope, setScope] = useState<'all' | 'mode'>('all')
  const [active, setActive] = useState(0)
  const [turn, setTurn] = useState(0)
  const [search, setSearch] = useState<{ for: string; results: SearchResult[]; error?: string }>({ for: '', results: [] })
  const listId = useId()
  const list = useRef<HTMLDivElement>(null)
  const immediate = useRef(false)
  const q = query.trim()
  const mode = scope === 'mode' ? settings.active_mode : 'all'
  const key = `${mode}:${q}`

  useEffect(() => {
    if (!q) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      api.search(q, mode, controller.signal).then(
        ({ results }) => setSearch({ for: key, results }),
        (err) => { if (!controller.signal.aborted) setSearch({ for: key, results: [], error: errorMessage(err) }) }
      )
    }, immediate.current ? 0 : DELAY_MS)
    immediate.current = false
    return () => { clearTimeout(timer); controller.abort() }
  }, [q, mode, key, turn])
  useEffect(() => setActive(0), [q, scope])

  const searching = q !== '' && search.for !== key
  const go = (run: () => void) => { onClose(); run() }

  const groups = useMemo<Group[]>(() => {
    const command = (c: Command): Option => ({
      id: c.id, label: c.label, icon: c.icon ? <c.icon aria-hidden /> : c.mode && <ModeGlyph mode={c.mode} />,
      end: shortcutLabel(c)?.map((k) => <kbd key={k}>{k}</kbd>), run: () => go(c.run),
    })
    const openPage = (id: string) => go(() => {
      const page = pages.find((p) => p.id === id)
      if (page) void actions.setMode(page.mode)
      navigate(pagePath(id))
    })
    const available = allCommands().filter((c) => c.available?.() !== false)
    if (!q) {
      const recent = [...pages].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).filter((p) => scope === 'all' || p.mode === settings.active_mode).slice(0, 5)
      return [
        { title: 'Recent pages', options: recent.map((p) => ({ id: p.id, label: p.title, icon: <span aria-hidden>{p.icon}</span>, note: p.mode, run: () => openPage(p.id) })) },
        ...(['This page', 'Create', 'Go to', 'Mode', 'Customise', 'Open'] as const).map((title) => ({ title, options: available.filter((c) => c.group === title).map(command) })),
      ].filter((g) => g.options.length)
    }
    const lower = q.toLowerCase()
    // Titles are already here, so they show without waiting for the server.
    const titles = pages
      .filter((p) => p.title.toLowerCase().includes(lower) && (scope === 'all' || p.mode === settings.active_mode))
      .sort((a, b) => Number(b.title.toLowerCase().startsWith(lower)) - Number(a.title.toLowerCase().startsWith(lower)) || b.updated_at.localeCompare(a.updated_at))
      .slice(0, 8)
    const found = search.for === key ? search.results : []
    const of = (type: SearchResult['type']) => found.filter((r) => r.type === type)
    const commands = available.map((c) => ({ c, r: rank(c, lower) })).filter((x) => x.r !== null).sort((a, b) => a.r! - b.r!).slice(0, 6).map(({ c }) => command(c))
    return [
      { title: 'Pages', options: titles.map((p) => ({ id: p.id, label: <Marked text={p.title} query={q} />, icon: <span aria-hidden>{p.icon}</span>, note: p.mode, run: () => openPage(p.id) })) },
      { title: 'Shared with me', options: shared.filter((p) => scope === 'all' && p.title.toLowerCase().includes(lower)).slice(0, 5).map((p) => ({ id: p.id, label: <Marked text={p.title} query={q} />, icon: <span aria-hidden>{p.icon}</span>, note: p.owner_name, run: () => go(() => navigate(pagePath(p.id))) })) },
      { title: 'In your pages', options: of('content').map((r) => ({ id: r.id, label: <Marked text={plainText((r.snippet ?? '').replace(/\t/g, ' '))} query={q} />, note: r.title, icon: <span aria-hidden>{r.icon}</span>, run: () => openPage(r.pageId!) })) },
      { title: 'Tasks', options: of('task').map((r) => ({ id: r.id, label: <Marked text={r.title} query={q} />, note: `${r.checked ? 'Done · ' : ''}${r.subtitle}`, icon: <SquareCheck aria-hidden />, run: () => openPage(r.pageId!) })) },
      {
        title: 'Deadlines',
        options: of('deadline').map((r) => ({
          id: r.id, label: <Marked text={r.title} query={q} />, note: r.dueDate && formatDue(r.dueDate), icon: <CalendarClock aria-hidden />,
          run: () => go(() => { const deadline = deadlines.find((d) => d.id === r.rawId); if (deadline) openDialog({ type: 'deadline', deadline }) }),
        })),
      },
      { title: 'Links', options: of('link').map((r) => ({ id: r.id, label: <Marked text={r.title} query={q} />, note: r.subtitle, icon: <ExternalLink aria-hidden />, run: () => go(() => window.open(r.url, '_blank', 'noopener,noreferrer')) })) },
      { title: 'Actions', options: commands },
      { title: '', options: [{ id: 'ask', label: `Ask Orbyt: “${q}”`, icon: <Sparkle aria-hidden />, run: () => openDialog({ type: 'assistant', prompt: q }) }] },
    ].filter((g) => g.options.length)
  }, [q, pages, shared, deadlines, scope, settings.active_mode, search, key]) // eslint-disable-line react-hooks/exhaustive-deps

  const options = groups.flatMap((g) => g.options)
  const at = Math.min(active, options.length - 1)
  const nothing = q !== '' && !searching && !search.error && options.length === 1

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [at, groups])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return
    const mod = e.ctrlKey || e.metaKey
    if (mod && e.key.toLowerCase() === 'k') onClose()
    else if (e.key === 'ArrowDown') setActive((at + 1) % options.length)
    else if (e.key === 'ArrowUp') setActive((at - 1 + options.length) % options.length)
    else return
    e.preventDefault()
  }
  const submit = () => {
    // Only the assistant is offered so far: get the answer now instead of guessing.
    if (searching && options.length === 1) {
      immediate.current = true
      return setTurn((t) => t + 1)
    }
    options[at]?.run()
  }

  let index = -1
  return (
    <Dialog growFrom=".search-button, .topbar [aria-label='Search']" hideHeader lightDismiss title="Search and commands" onClose={onClose} onSubmit={submit} className="palette">
      <div className="palette-field">
        {searching ? <LoaderCircle className="spin" aria-hidden /> : <Search aria-hidden />}
        <input
          role="combobox" aria-expanded aria-controls={listId} aria-activedescendant={options.length ? `${listId}-${at}` : undefined} aria-autocomplete="list" aria-label="Search pages, tasks and commands"
          placeholder="Search or type a command" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onKeyDown} maxLength={200} autoComplete="off" spellCheck={false} enterKeyHint="search" data-autofocus
        />
        <Button variant="ghost" size="small" onClick={onClose} aria-label="Esc: close search"><kbd>Esc</kbd></Button>
      </div>
      <div className="palette-scope">
        <Segments label="Search in" value={scope} onChange={setScope} options={[{ value: 'all', label: 'Everything' }, { value: 'mode', label: `Only ${settings.active_mode}` }]} />
        <span className="visually-hidden" role="status">{q && !searching ? `${options.length - 1} ${options.length === 2 ? 'result' : 'results'}` : ''}</span>
      </div>
      {search.error && !searching && q && (
        <div className="palette-note" role="alert"><p>{search.error}</p><Button size="small" onClick={() => { immediate.current = true; setSearch({ for: '', results: [] }); setTurn((t) => t + 1) }}>Try again</Button></div>
      )}
      {nothing && <p className="palette-note">Nothing matches “{q}”{scope === 'mode' ? ` in ${settings.active_mode}. Try everything instead.` : '. Try fewer words.'}</p>}
      <div ref={list} id={listId} role="listbox" aria-label="Results" className="palette-list">
        {groups.map((g) => (
          <div key={g.title || 'ask'} role="group" aria-label={g.title || 'Ask Orbyt'}>
            {g.title && <p className="menu-label" aria-hidden>{g.title}</p>}
            {g.options.map((o) => {
              index++
              const i = index
              return (
                <div
                  key={o.id} id={`${listId}-${i}`} role="option" aria-selected={i === at} className="menu-item"
                  onMouseMove={() => i !== at && setActive(i)} onClick={o.run}
                >
                  <span className="palette-icon">{o.icon}</span>
                  <span className="truncate">{o.label}</span>
                  {(o.note || o.end) && <span className="end">{o.note}{o.end}</span>}
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </Dialog>
  )
}
