import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createStore, useStore } from '../state/feedback'

/** Places a floating panel next to an element, inside the window. */
export function placeNear(panel: HTMLElement, anchor: DOMRect, align: 'start' | 'end' = 'start') {
  // Not the drawn size, which is smaller while the panel is still opening.
  const { offsetWidth: width, offsetHeight: height } = panel
  const gap = 4
  const left = align === 'end' ? anchor.right - width : anchor.left
  const below = anchor.bottom + gap
  const top = below + height > window.innerHeight - 8 && anchor.top - gap - height > 8 ? anchor.top - gap - height : below
  const x = Math.max(8, Math.min(left, window.innerWidth - width - 8))
  const y = Math.max(8, Math.min(top, window.innerHeight - height - 8))
  panel.style.left = `${x}px`
  panel.style.top = `${y}px`
  // It grows out of the control that opened it.
  panel.style.transformOrigin = `${Math.max(0, Math.min(width, anchor.left + Math.min(anchor.width, 48) / 2 - x))}px ${y < anchor.top ? '100%' : '0'}`
}

/** Up and down inside a grid of tiles go to the tile above or below. Null anywhere else. */
function tileStep(list: HTMLElement[], at: number, key: string): number | null {
  if ((key !== 'ArrowDown' && key !== 'ArrowUp') || !list[at]?.matches('.menu-tile')) return null
  const from = list[at].getBoundingClientRect()
  const by = key === 'ArrowDown' ? 1 : -1
  for (let i = at + by; list[i]; i += by) {
    const box = list[i].getBoundingClientRect()
    if (!list[i].matches('.menu-tile') || (Math.abs(box.left - from.left) < 4 && box.top !== from.top)) return i
  }
  return null
}

interface TriggerProps {
  'aria-haspopup': 'menu' | 'dialog'
  'aria-expanded': boolean
  'aria-controls': string | undefined
  onClick: () => void
}

/** Still on screen while it shrinks back into its button. */
function useLeaving(open: boolean) {
  const [leaving, setLeaving] = useState(false)
  useEffect(() => {
    if (open) return () => setLeaving(true)
  }, [open])
  useEffect(() => {
    if (!leaving) return
    const timer = setTimeout(() => setLeaving(false), 160)
    return () => clearTimeout(timer)
  }, [leaving])
  return leaving
}

interface PanelProps {
  id?: string
  open: boolean
  anchor: () => DOMRect
  /** The control it belongs to. Pressing that is not pressing outside. */
  owner: () => Element | null
  align?: 'start' | 'end'
  label: string
  className?: string
  /** `refocus` is false when the reader has already gone somewhere else. */
  onClose: (refocus: boolean) => void
  children: ReactNode
}

/** What menus and small panels share: they grow out of a control, stay in the window, and close when left. */
function useFloating(panel: React.RefObject<HTMLDivElement | null>, { open, anchor, owner, align = 'start', onClose }: PanelProps) {
  const latest = useRef({ anchor, owner, onClose })
  useLayoutEffect(() => { latest.current = { anchor, owner, onClose } })
  useLayoutEffect(() => {
    const el = panel.current
    if (!open || !el) return
    el.showPopover?.()
    placeNear(el, latest.current.anchor(), align)
    // What it holds may still be loading. The corner it grew from stays put.
    const watch = new ResizeObserver(() => placeNear(el, latest.current.anchor(), align))
    watch.observe(el)
    return () => watch.disconnect()
  }, [open, align, panel])
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => {
      if (!panel.current?.contains(e.target as Node) && !latest.current.owner()?.contains(e.target as Node)) latest.current.onClose(false)
    }
    const since = performance.now()
    const moved = (e: Event) => {
      const el = panel.current
      if (el?.contains(e.target as Node)) return
      // The page may still be coming to rest from before the press. Then it goes along.
      if (el && e.type === 'scroll' && performance.now() - since < 500) placeNear(el, latest.current.anchor(), align)
      else latest.current.onClose(false)
    }
    // A keyboard sliding up on a phone also resizes the window.
    const resized = (e: Event) => { if (!panel.current?.contains(document.activeElement)) moved(e) }
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', resized)
    window.addEventListener('scroll', moved, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', resized)
      window.removeEventListener('scroll', moved, true)
    }
  }, [open, align, panel])
}

function MenuPanel(props: PanelProps) {
  const { id, open, label, className = '', onClose, children } = props
  const panel = useRef<HTMLDivElement>(null)
  useFloating(panel, props)
  const items = () => [...(panel.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)') ?? [])]
  useLayoutEffect(() => { if (open) items()[0]?.focus({ preventScroll: true }) }, [open])
  return (
    <div
      ref={panel} id={id} role="menu" aria-label={label} popover="manual" className={`menu ${className}${open ? '' : ' is-leaving'}`} inert={!open}
      onClick={(e) => {
        const item = (e.target as HTMLElement).closest('[role^="menuitem"]')
        // Moving focus back before the action runs lets a dialog it opens take focus.
        if (item) onClose(true)
      }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        const list = items()
        const at = list.indexOf(document.activeElement as HTMLElement)
        const go = (i: number) => {
          e.preventDefault()
          list[(i + list.length) % list.length]?.focus()
        }
        e.stopPropagation()
        const step = tileStep(list, at, e.key)
        if (step !== null) go(step)
        else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') go(at + 1)
        else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') go(at - 1)
        else if (e.key === 'Home') go(0)
        else if (e.key === 'End') go(list.length - 1)
        else if (e.key === 'Escape') {
          e.preventDefault()
          onClose(true)
        } else if (e.key === 'Tab') onClose(false)
      }}
    >
      {children}
    </div>
  )
}

/** A button that opens a list of actions. Arrow keys move, Escape closes, focus returns to the button. */
export function Menu({ trigger, children, align = 'start', label, className = '' }: {
  trigger: (props: TriggerProps) => ReactNode
  children: ReactNode
  align?: 'start' | 'end'
  label: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const leaving = useLeaving(open)
  const wrap = useRef<HTMLSpanElement>(null)
  const id = useId()
  const close = (refocus: boolean) => {
    setOpen(false)
    if (refocus) wrap.current?.querySelector('button')?.focus()
  }
  return (
    <span ref={wrap} style={{ display: 'contents' }}>
      {trigger({ 'aria-haspopup': 'menu', 'aria-expanded': open, 'aria-controls': open ? id : undefined, onClick: () => setOpen((o) => !o) })}
      {(open || leaving) && (
        <MenuPanel id={id} open={open} align={align} label={label} className={className} anchor={() => wrap.current!.firstElementChild!.getBoundingClientRect()} owner={() => wrap.current} onClose={close}>{children}</MenuPanel>
      )}
    </span>
  )
}

/** A button that opens a small panel with controls of its own. */
export function Popover({ trigger, children, align = 'start', label, className = '' }: {
  trigger: (props: TriggerProps) => ReactNode
  children: (close: (refocus?: boolean) => void) => ReactNode
  align?: 'start' | 'end'
  label: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const leaving = useLeaving(open)
  const wrap = useRef<HTMLSpanElement>(null)
  const id = useId()
  const close = (refocus = true) => {
    setOpen(false)
    if (refocus) wrap.current?.querySelector('button')?.focus()
  }
  return (
    <span ref={wrap} style={{ display: 'contents' }}>
      {trigger({ 'aria-haspopup': 'dialog', 'aria-expanded': open, 'aria-controls': open ? id : undefined, onClick: () => setOpen((o) => !o) })}
      {(open || leaving) && (
        <PopPanel id={id} open={open} align={align} label={label} className={className} anchor={() => wrap.current!.firstElementChild!.getBoundingClientRect()} owner={() => wrap.current} onClose={close}>{children(close)}</PopPanel>
      )}
    </span>
  )
}
function PopPanel(props: PanelProps) {
  const { id, open, label, className = '', onClose, children } = props
  const panel = useRef<HTMLDivElement>(null)
  useFloating(panel, props)
  useLayoutEffect(() => { if (open) (panel.current?.querySelector<HTMLElement>('[data-autofocus]') ?? panel.current)?.focus({ preventScroll: true }) }, [open])
  return (
    <div
      ref={panel} id={id} role="dialog" aria-label={label} popover="manual" tabIndex={-1} className={`menu pop ${className}${open ? '' : ' is-leaving'}`} inert={!open}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') { e.preventDefault(); onClose(true) }
      }}
      onBlur={(e) => { if (open && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && !props.owner()?.contains(e.relatedTarget)) onClose(false) }}
    >{children}</div>
  )
}

/** A menu for a thing rather than a button: it opens where the thing was right-clicked, or from its “more” button. */
interface Floating { label: string; items: ReactNode; at: DOMRect; back: HTMLElement | null }
const floatingStore = createStore<Floating | null>(null)
export function openMenu(e: React.MouseEvent<HTMLElement>, label: string, items: ReactNode) {
  e.preventDefault()
  e.stopPropagation()
  const el = e.currentTarget
  const pointed = e.type === 'contextmenu' && (e.clientX > 0 || e.clientY > 0)
  const back = el.matches('a, button') ? el : el.querySelector<HTMLElement>('a, button')
  floatingStore.set({ label, items, back, at: pointed ? new DOMRect(e.clientX, e.clientY, 0, 0) : el.getBoundingClientRect() })
}
export function FloatingMenu() {
  const now = useStore(floatingStore)
  const leaving = useLeaving(now !== null)
  const last = useRef(now)
  useLayoutEffect(() => { if (now) last.current = now })
  const show = now ?? (leaving ? last.current : null)
  if (!show) return null
  return (
    <MenuPanel
      key={`${show.label}${show.at.x}-${show.at.y}`} open={now !== null} label={show.label} anchor={() => show.at} owner={() => null}
      onClose={(refocus) => { floatingStore.set(null); if (refocus && show.back?.isConnected) show.back.focus() }}
    >{show.items}</MenuPanel>
  )
}

export function MenuItem({ icon, children, end, danger, disabled, onSelect, checked }: {
  icon?: ReactNode
  children: ReactNode
  end?: ReactNode
  danger?: boolean
  disabled?: boolean
  checked?: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button" role={checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={checked} className={`menu-item${danger ? ' danger' : ''}`}
      disabled={disabled} tabIndex={-1} onClick={onSelect}
    >
      {icon}
      <span className="truncate">{children}</span>
      {(end || checked) && <span className="end">{end ?? '✓'}</span>}
    </button>
  )
}

/** Choices shown side by side, as small pictures. */
export const MenuTiles = ({ children }: { children: ReactNode }) => <div className="menu-tiles" role="presentation">{children}</div>
export const MenuTile = ({ icon, label, checked, onSelect }: { icon: ReactNode; label: string; checked: boolean; onSelect: () => void }) => (
  <button type="button" role="menuitemradio" aria-checked={checked} className="menu-tile" tabIndex={-1} onClick={onSelect}>{icon}<span>{label}</span></button>
)
export const MenuDivider = () => <div role="separator" className="menu-divider" />
export const MenuLabel = ({ children }: { children: ReactNode }) => <div className="menu-label" role="presentation">{children}</div>
