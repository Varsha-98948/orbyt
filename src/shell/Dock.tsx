import { ArrowUpRight, ChevronUp, Ellipsis, FileText, Plus, Search, UsersRound } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { MOD } from '../lib/commands'
import { MAX_MODES, styleOf, toneProps } from '../lib/modes'
import { navigate, useRoute } from '../lib/router'
import { openDialog } from '../state/ui'
import { actions, useWorkspace } from '../state/workspace'
import { Count } from '../ui/Feedback'
import { Link } from '../ui/Link'
import { Popover } from '../ui/Menu'
import { Sign, useInShared } from '../ui/Mode'
import { useGlide } from '../ui/motion'
import { switchMode } from '../ui/reveal'
import { PageGroup, PageTree, SharedGroup } from './PageNav'
import { NAV } from './Sidebar'
import { modeMenu } from './things'
import './dock.css'

/*
 * The bar everything is reached from. Your mode is a planet and the bar is its ring: press the planet and the
 * other modes swing out round it.
 */
export function Dock() {
  const { settings, modes, shared, sharedModes } = useWorkspace()
  const route = useRoute()
  const inShared = useInShared()
  const ref = useGlide<HTMLElement>('.dock-item[aria-current]')
  const tucked = useTucked()
  const mode = styleOf(modes, settings.active_mode)
  const sections = settings.sidebar_preferences.sections
  const label = (id: string) => sections.find((s) => s.id === id)?.label ?? ''
  const waiting = shared.filter((p) => p.unopened).length + sharedModes.filter((m) => m.unopened).length

  const items = sections.filter((s) => s.visible && NAV[s.id]).map((s) => {
    const { to, icon: Icon, route: at } = NAV[s.id]
    // Settings live with the account, unless they are all that is left on this side.
    if (s.id === 'nav_settings') return null
    if (s.id === 'nav_pages') return <PagesTray key={s.id} label={s.label} current={at.includes(route.name) || (route.name === 'page' && !inShared)} />
    return <Item key={s.id} to={to} label={s.label} current={at.includes(route.name)} icon={<Icon aria-hidden />} />
  }).filter((i) => i !== null)
  if (!sections.some((s) => s.id === 'nav_pages' && s.visible)) items.push(<PagesTray key="pages" label={label('nav_pages') || 'Pages'} current={route.name === 'page' && !inShared} />)
  items.splice(Math.min(2, items.length), 0, <Item key="shared" to="/shared" label="Shared" current={inShared} icon={<UsersRound aria-hidden />} badge={waiting} />)
  items.push(
    <button key="search" type="button" className="dock-item" onClick={() => openDialog({ type: 'palette' })} aria-label="Search" title={`Search (${MOD} K)`}><Search aria-hidden /><span className="dock-label" aria-hidden>Search</span></button>
  )
  const half = Math.ceil(items.length / 2)

  return (
    <nav className="dock sky" aria-label="Main" ref={ref} data-tucked={tucked || undefined}>
      <i className="glide" aria-hidden />
      <div className="dock-side">{items.slice(0, half)}</div>
      <Planet tone={mode.tone} symbol={mode.symbol} name={mode.name} />
      <div className="dock-side">{items.slice(half)}</div>
    </nav>
  )
}

const Item = ({ to, label, current, icon, badge = 0 }: { to: string; label: string; current: boolean; icon: ReactNode; badge?: number }) => (
  <Link to={to} className="dock-item" aria-current={current ? 'page' : undefined} aria-label={badge ? `${label}, ${badge} new` : label}>
    {icon}<span className="dock-label" aria-hidden>{label}</span>{badge > 0 && <span className="mode-badge" aria-hidden><Count value={badge} /></span>}
  </Link>
)

/** Writing gets the whole screen: the bar sinks away while keys are pressed, and is back at the first move of the pointer. */
function useTucked() {
  const [tucked, setTucked] = useState(false)
  useEffect(() => {
    const writes = (t: EventTarget | null) => t instanceof HTMLElement && t.matches('.editor textarea, .editor [contenteditable], .page-title textarea')
    const type = (e: Event) => { if (writes(e.target)) setTucked(true) }
    const back = (e: Event) => { if (!(e.type === 'focusin' && writes(e.target))) setTucked(false) }
    // A finger moving over the page is scrolling, not reaching for the bar.
    const move = (e: PointerEvent) => { if (e.pointerType === 'mouse' && Math.hypot(e.movementX, e.movementY) > 2) setTucked(false) }
    document.addEventListener('input', type)
    document.addEventListener('focusin', back)
    document.addEventListener('focusout', back)
    document.addEventListener('pointermove', move, { passive: true })
    return () => {
      document.removeEventListener('input', type)
      document.removeEventListener('focusin', back)
      document.removeEventListener('focusout', back)
      document.removeEventListener('pointermove', move)
    }
  }, [])
  return tucked
}

/** Every page of this mode, a press away from anywhere. */
function PagesTray({ label, current }: { label: string; current: boolean }) {
  const { pages, shared, settings } = useWorkspace()
  const route = useRoute()
  const inShared = useInShared()
  const mode = settings.active_mode
  const openPage = route.name === 'page' ? route.id : null
  const [query, setQuery] = useState('')
  const wanted = query.trim().toLowerCase()
  const inMode = useMemo(() => pages.filter((p) => p.mode === mode), [pages, mode])
  const pinned = pages.filter((p) => p.pinned)
  const found = wanted ? pages.filter((p) => p.title.toLowerCase().includes(wanted)) : []
  return (
    <Popover label={label} className="tray sky" trigger={(props) => (
      <button type="button" className="dock-item" aria-label={label} aria-current={current ? 'page' : undefined} {...props} onClick={() => { setQuery(''); props.onClick() }}><FileText aria-hidden /><span className="dock-label" aria-hidden>{label}</span></button>
    )}>
      {(close) => (
        <div onClick={(e) => { if ((e.target as Element).closest('a, .tray-foot button, .nav-group h2 button')) close(false) }}>
          <input
            className="input" type="search" placeholder="Find a page" aria-label="Find a page" value={query} onChange={(e) => setQuery(e.target.value)} data-autofocus
            onKeyDown={(e) => { if (e.key === 'Enter' && found[0]) { close(false); navigate(`/pages/${found[0].id}`) } }}
          />
          <div className="tray-list">
            {wanted ? (found.length ? <PageGroup label="Found" pages={found} openPage={openPage} /> : <p className="nav-empty">No page is called that.</p>) : <>
              {pinned.length > 0 && <PageGroup label="Pinned" pages={pinned} openPage={openPage} />}
              {inShared && <SharedGroup pages={shared} openPage={openPage} />}
              <PageTree label={mode} pages={inMode} openPage={openPage} />
            </>}
          </div>
          <div className="tray-foot">
            <Link to="/pages" className="btn btn-ghost btn-small"><ArrowUpRight aria-hidden />All pages</Link>
            <button type="button" className="btn btn-primary btn-small" onClick={() => openDialog({ type: 'new-page' })}><Plus aria-hidden />New page</button>
          </div>
        </div>
      )}
    </Popover>
  )
}

/** Puts each orb on an arc over the planet, on as many arcs as it takes. */
function places(count: number, width: number): { x: number; y: number }[] {
  const STEP = 90
  const out: { x: number; y: number }[] = []
  for (let radius = Math.min(144, width / 2 - 44); out.length < count; radius += 96) {
    // Further out, the ends of the arc would leave a narrow screen.
    const reach = Math.min(Math.PI / 2, Math.asin(Math.min(1, (width / 2 - 44) / radius)))
    const fits = Math.max(1, Math.floor((2 * reach * radius) / STEP) + 1)
    const here = Math.min(fits, count - out.length)
    const step = here > 1 ? Math.min((2 * reach) / (here - 1), 1.05) : 0
    for (let i = 0; i < here; i++) {
      const angle = (i - (here - 1) / 2) * step
      out.push({ x: Math.sin(angle) * radius, y: -Math.cos(angle) * radius * 0.96 })
    }
  }
  return out
}

/** Rolls the planet under a finger. Let go past a point and it lands on the next mode. */
function useRoll(land: (by: 1 | -1) => void) {
  const from = useRef<number | null>(null)
  const rolled = useRef(false)
  const body = (e: React.PointerEvent<HTMLElement>) => e.currentTarget.querySelector<HTMLElement>('.planet-body')!
  const end = (e: React.PointerEvent<HTMLElement>, keep: boolean) => {
    if (from.current === null) return
    const by = e.clientX - from.current
    from.current = null
    body(e).style.removeProperty('--roll')
    delete e.currentTarget.dataset.rolling
    if (keep && Math.abs(by) > 34) land(by < 0 ? 1 : -1)
  }
  return {
    /** Whether the press that just ended was a roll, and so not a click. */
    rolled: () => { const was = rolled.current; rolled.current = false; return was },
    props: {
      onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => { if (e.button === 0) { from.current = e.clientX; rolled.current = false } },
      onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => {
        if (from.current === null) return
        const by = e.clientX - from.current
        if (!rolled.current && Math.abs(by) < 8) return
        if (!rolled.current) { rolled.current = true; e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.dataset.rolling = '' }
        body(e).style.setProperty('--roll', String(Math.sign(by) * Math.min(1, Math.abs(by) / 60)))
      },
      onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => end(e, true),
      onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => end(e, false),
    },
  }
}

function Planet({ tone, symbol, name }: { tone: string; symbol: string; name: string }) {
  const { modes, settings, shared, sharedModes } = useWorkspace()
  const inShared = useInShared()
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const roll = useRoll((by) => {
    const at = modes.findIndex((m) => m.name === settings.active_mode)
    const next = modes[(at + by + modes.length) % modes.length]
    if (inShared) navigate('/')
    // Without the opening circle, so that the next roll can follow at once.
    if (modes.length > 1) void actions.setMode(next.name)
  })
  const waiting = shared.filter((p) => p.unopened).length + sharedModes.filter((m) => m.unopened).length
  const more = modes.length < MAX_MODES
  const orbs = open ? places(modes.length + 1 + Number(more), window.innerWidth) : []
  const close = (refocus: boolean) => { setOpen(false); if (refocus) button.current?.focus() }

  useLayoutEffect(() => {
    const el = panel.current
    if (!open || !el) return
    el.showPopover?.()
    const { left, top, width, height } = button.current!.getBoundingClientRect()
    el.style.setProperty('--cx', `${left + width / 2}px`)
    el.style.setProperty('--cy', `${top + height / 2}px`)
    ;(el.querySelector<HTMLElement>('.orb[aria-pressed="true"]') ?? el.querySelector<HTMLElement>('.orb'))?.focus({ preventScroll: true })
    const resized = () => close(false)
    window.addEventListener('resize', resized)
    return () => window.removeEventListener('resize', resized)
  }, [open])

  const at = (i: number): CSSProperties => ({ '--x': `${orbs[i].x.toFixed(1)}px`, '--y': `${orbs[i].y.toFixed(1)}px`, '--i': i }) as CSSProperties
  const go = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return close(true) }
    const by = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!by) return
    e.preventDefault()
    const all = [...panel.current!.querySelectorAll<HTMLElement>('.orb')]
    all[(all.indexOf(document.activeElement as HTMLElement) + by + all.length) % all.length]?.focus()
  }
  return (
    <>
      <button
        ref={button} type="button" className="planet" {...toneProps(tone)} aria-haspopup="dialog" aria-expanded={open} aria-label={`${name}. Switch mode`}
        title="Press to see your modes, or swipe it left or right" {...roll.props}
        onClick={() => { if (!roll.rolled()) setOpen((o) => !o) }} onContextMenu={modeMenu(modes.find((m) => m.name === name) ?? modes[0])}
      >
        <span className="planet-body"><Sign tone={tone} symbol={symbol} /><span className="planet-name truncate">{name}</span><ChevronUp className="planet-more" aria-hidden /></span>
      </button>
      {open && (
        <div
          ref={panel} popover="manual" role="dialog" aria-label="Modes" className="orbits sky" onKeyDown={go}
          onClick={(e) => { if (e.target === e.currentTarget) close(true) }}
        >
          <i className="orbit-line" aria-hidden /><i className="orbit-line" aria-hidden />
          <button type="button" className="planet orbit-core" {...toneProps(tone)} aria-label="Close" onClick={() => close(true)}><span className="planet-body"><Sign tone={tone} symbol={symbol} /><span className="planet-name truncate" aria-hidden>{name}</span><ChevronUp className="planet-more" aria-hidden /></span></button>
          {modes.map((m, i) => (
            <span key={m.name} className="orb-place" style={at(i)}>
              <button
                type="button" className="orb" {...toneProps(m.tone)} aria-pressed={!inShared && m.name === settings.active_mode} onContextMenu={modeMenu(m)}
                onClick={(e) => { const from = e.currentTarget; close(true); if (inShared) navigate('/'); switchMode(m.name, from) }}
              ><span className="orb-body"><Sign tone={m.tone} symbol={m.symbol} /></span><span className="orb-name truncate">{m.name}</span></button>
              <button type="button" className="orb-more" aria-label={`More for ${m.name}`} title="Share, edit or delete" onClick={(e) => modeMenu(m)(e)}><Ellipsis aria-hidden /></button>
            </span>
          ))}
          <span className="orb-place" style={at(modes.length)}>
            <button type="button" className="orb" aria-pressed={inShared} onClick={() => { close(true); navigate('/shared') }}>
              <span className="orb-body"><UsersRound aria-hidden /></span><span className="orb-name">Shared</span>{waiting > 0 && <span className="mode-badge"><Count value={waiting} label="new" /></span>}
            </button>
          </span>
          {more && (
            <span className="orb-place" style={at(modes.length + 1)}>
              <button type="button" className="orb orb-add" aria-label="Add a mode" onClick={() => { close(true); openDialog({ type: 'mode' }) }}><span className="orb-body"><Plus aria-hidden /></span><span className="orb-name" aria-hidden>Add</span></button>
            </span>
          )}
        </div>
      )}
    </>
  )
}
