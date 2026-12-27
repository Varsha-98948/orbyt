import { useRef, type ReactNode } from 'react'
import { still } from './motion'

export interface SwipeAction { label: string; icon: ReactNode; tone?: 'good' | 'danger' | 'plain'; run: () => void }

const NEEDED = 88

/**
 * A row that can be swiped with a finger: right for one action, left for another. It is a shortcut
 * only. The same actions are always on the row or in its menu.
 */
export function SwipeRow({ right, left, className = '', children, ...rest }: {
  right?: SwipeAction
  left?: SwipeAction
  className?: string
  children: ReactNode
  'data-key'?: string
  style?: React.CSSProperties
}) {
  const row = useRef<HTMLLIElement>(null)
  const face = useRef<HTMLDivElement>(null)
  const start = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch' || !row.current || !face.current) return
    const li = row.current
    const el = face.current
    const { clientX: x, clientY: y, pointerId } = e
    let dx = 0
    let sideways = false
    const action = () => (dx > 0 ? right : left)
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      dx = ev.clientX - x
      if (!sideways) {
        if (Math.abs(dx) < 10 && Math.abs(ev.clientY - y) < 10) return
        if (Math.abs(dx) <= Math.abs(ev.clientY - y)) return stop()
        sideways = true
        li.classList.add('is-swiping')
      }
      // It resists where there is nothing to do, and past the point where letting go is enough.
      const far = Math.abs(dx)
      const by = !action() ? far / 6 : far < NEEDED ? far : NEEDED + (far - NEEDED) / 2.5
      el.style.translate = `${Math.sign(dx) * by}px 0`
      li.dataset.side = dx > 0 ? 'right' : 'left'
      li.classList.toggle('is-ready', far >= NEEDED && !!action())
    }
    const stop = () => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', end)
      removeEventListener('pointercancel', end)
    }
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      stop()
      if (!sideways) return
      const swallow = (c: Event) => { c.stopPropagation(); c.preventDefault() }
      addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => removeEventListener('click', swallow, true), 60)
      const run = ev.type === 'pointerup' && Math.abs(dx) >= NEEDED ? action()?.run : undefined
      const from = el.style.translate
      el.style.translate = ''
      const rest = () => { li.classList.remove('is-swiping', 'is-ready'); delete li.dataset.side }
      if (still()) rest()
      else el.animate([{ translate: from }, { translate: '0 0' }], { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }).finished.then(rest, rest)
      run?.()
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', end)
    addEventListener('pointercancel', end)
  }
  const under = (side: 'left' | 'right', a?: SwipeAction) => a && <span className={`swipe-under swipe-${side} tone-${a.tone ?? 'plain'}`} aria-hidden>{a.icon}<span>{a.label}</span></span>
  return (
    <li ref={row} className="swipe" {...rest}>
      {under('right', right)}{under('left', left)}
      <div ref={face} className={`swipe-face ${className}`} onPointerDown={start}>{children}</div>
    </li>
  )
}
