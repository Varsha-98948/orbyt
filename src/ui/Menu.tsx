import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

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

interface TriggerProps {
  'aria-haspopup': 'menu'
  'aria-expanded': boolean
  'aria-controls': string | undefined
  onClick: () => void
}

/** A button that opens a list of actions. Arrow keys move, Escape closes, focus returns to the button. */
export function Menu({ trigger, children, align = 'start', label }: {
  trigger: (props: TriggerProps) => ReactNode
  children: ReactNode
  align?: 'start' | 'end'
  label: string
}) {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLSpanElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const id = useId()

  const items = () => [...(panel.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)') ?? [])]
  const close = (refocus = true) => {
    setOpen(false)
    if (refocus) wrap.current?.querySelector('button')?.focus()
  }

  useLayoutEffect(() => {
    if (!open || !panel.current || !wrap.current) return
    panel.current.showPopover?.()
    placeNear(panel.current, wrap.current.firstElementChild!.getBoundingClientRect(), align)
    items()[0]?.focus({ preventScroll: true })
  }, [open, align])

  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => {
      if (!panel.current?.contains(e.target as Node) && !wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    const moved = (e: Event) => {
      if (!panel.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', moved)
    window.addEventListener('scroll', moved, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', moved)
      window.removeEventListener('scroll', moved, true)
    }
  }, [open])

  return (
    <span ref={wrap} style={{ display: 'contents' }}>
      {trigger({ 'aria-haspopup': 'menu', 'aria-expanded': open, 'aria-controls': open ? id : undefined, onClick: () => setOpen((o) => !o) })}
      {open && (
        <div
          ref={panel} id={id} role="menu" aria-label={label} popover="manual" className="menu"
          onClick={(e) => {
            const item = (e.target as HTMLElement).closest('[role^="menuitem"]')
            // Moving focus back before the action runs lets a dialog it opens take focus.
            if (item) close()
          }}
          onKeyDown={(e) => {
            const list = items()
            const at = list.indexOf(document.activeElement as HTMLElement)
            const go = (i: number) => {
              e.preventDefault()
              list[(i + list.length) % list.length]?.focus()
            }
            e.stopPropagation()
            if (e.key === 'ArrowDown') go(at + 1)
            else if (e.key === 'ArrowUp') go(at - 1)
            else if (e.key === 'Home') go(0)
            else if (e.key === 'End') go(list.length - 1)
            else if (e.key === 'Escape') {
              e.preventDefault()
              close()
            } else if (e.key === 'Tab') setOpen(false)
          }}
        >
          {children}
        </div>
      )}
    </span>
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

export const MenuDivider = () => <div role="separator" className="menu-divider" />
export const MenuLabel = ({ children }: { children: ReactNode }) => <div className="menu-label" role="presentation">{children}</div>
