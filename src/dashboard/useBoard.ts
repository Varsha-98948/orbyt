import { useCallback, useEffect, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import type { TileSize } from '../lib/types'
import { still } from '../ui/motion'

const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'
const EDGE = 72

interface Held { key: string; gx: number; gy: number; x: number; y: number; over: string | null }

const scrollerOf = (el: Element): HTMLElement | null => {
  for (let p = el.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p
  return null
}

/**
 * A board of tiles. A tile that is picked up follows the pointer while the others make room for it, and any change
 * of order or size is seen as movement. Tiles need a `data-key`.
 */
export function useBoard(order: string, { onOrder, onDrop, onSize }: { onOrder: (key: string, before: string) => void; onDrop: () => void; onSize: (key: string, size: TileSize) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const places = useRef(new Map<string, { x: number; y: number }>())
  const held = useRef<Held | null>(null)
  const act = useRef({ onOrder, onDrop, onSize })
  useLayoutEffect(() => { act.current = { onOrder, onDrop, onSize } })

  const tiles = () => [...(ref.current?.querySelectorAll<HTMLElement>(':scope > [data-key]') ?? [])]
  const follow = useCallback(() => {
    const h = held.current
    const box = ref.current?.getBoundingClientRect()
    const tile = h && tiles().find((t) => t.dataset.key === h.key)
    if (h && box && tile) tile.style.translate = `${h.x - box.left - h.gx - tile.offsetLeft}px ${h.y - box.top - h.gy - tile.offsetTop}px`
  }, [])

  useLayoutEffect(() => {
    const before = places.current
    const after = new Map<string, { x: number; y: number }>()
    for (const t of tiles()) {
      const key = t.dataset.key!
      const to = { x: t.offsetLeft, y: t.offsetTop }
      after.set(key, to)
      const from = before.get(key)
      if (!before.size || still() || key === held.current?.key) continue
      if (!from) t.animate([{ opacity: 0, scale: 0.92 }, { opacity: 1, scale: 1 }], { duration: 420, easing: EASE })
      else if (from.x !== to.x || from.y !== to.y) t.animate([{ translate: `${from.x - to.x}px ${from.y - to.y}px` }, { translate: '0 0' }], { duration: 460, easing: EASE })
    }
    places.current = after
    follow()
  }, [order, follow])

  // A window that changed size moves everything, which is not worth animating.
  useEffect(() => {
    const watch = new ResizeObserver(() => { places.current = new Map(tiles().map((t) => [t.dataset.key!, { x: t.offsetLeft, y: t.offsetTop }])) })
    if (ref.current) watch.observe(ref.current)
    return () => watch.disconnect()
  }, [])

  const lift = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const box = ref.current
    const tile = (e.currentTarget as Element).closest<HTMLElement>('[data-key]')
    if (e.button !== 0 || !box || !tile) return
    const handle = e.currentTarget
    const at = box.getBoundingClientRect()
    const from = { x: e.clientX, y: e.clientY }
    const scroller = scrollerOf(box)
    let frame = 0
    const look = () => {
      const h = held.current
      if (!h) return
      const r = box.getBoundingClientRect()
      const x = h.x - r.left
      const y = h.y - r.top
      const over = tiles().find((t) => t.dataset.key !== h.key && x > t.offsetLeft && x < t.offsetLeft + t.offsetWidth && y > t.offsetTop && y < t.offsetTop + t.offsetHeight)?.dataset.key ?? null
      // Tiles differ in size, so the one just passed can end up under the pointer again. Once is enough.
      if (over !== h.over) { h.over = over; if (over) act.current.onOrder(h.key, over) }
      follow()
    }
    const tick = () => {
      const h = held.current
      if (scroller && h) {
        const r = scroller.getBoundingClientRect()
        const by = h.y < r.top + EDGE ? -9 : h.y > r.bottom - EDGE ? 9 : 0
        if (by) { scroller.scrollTop += by; look() }
      }
      frame = requestAnimationFrame(tick)
    }
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      if (!held.current) {
        if (Math.hypot(ev.clientX - from.x, ev.clientY - from.y) < 5) return
        held.current = { key: tile.dataset.key!, gx: from.x - at.left - tile.offsetLeft, gy: from.y - at.top - tile.offsetTop, x: ev.clientX, y: ev.clientY, over: null }
        tile.classList.add('is-lifted')
        frame = requestAnimationFrame(tick)
      }
      ev.preventDefault()
      held.current.x = ev.clientX
      held.current.y = ev.clientY
      look()
    }
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      cancelAnimationFrame(frame)
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', end)
      handle.removeEventListener('pointercancel', end)
      if (!held.current) return
      held.current = null
      const now = tiles().find((t) => t.dataset.key === tile.dataset.key)
      if (now) {
        const { translate } = now.style
        now.style.translate = ''
        now.classList.remove('is-lifted')
        if (!still()) now.animate([{ translate, scale: 1.02 }, { translate: '0 0', scale: 1 }], { duration: 420, easing: 'cubic-bezier(0.2, 1.3, 0.4, 1)' })
      }
      act.current.onDrop()
    }
    handle.setPointerCapture(e.pointerId)
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', end)
    handle.addEventListener('pointercancel', end)
  }, [follow])

  /** Dragging the edge of a tile, which settles on the nearest width there is. */
  const stretch = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const box = ref.current
    const tile = (e.currentTarget as Element).closest<HTMLElement>('[data-key]')
    if (e.button !== 0 || !box || !tile) return
    const handle = e.currentTarget
    const column = box.clientWidth / 6
    let last: TileSize | null = null
    const move = (ev: PointerEvent) => {
      const wide = (ev.clientX - tile.getBoundingClientRect().left) / column
      const size = ([2, 3, 4, 6] as TileSize[]).reduce((a, b) => (Math.abs(b - wide) < Math.abs(a - wide) ? b : a))
      if (size !== last) { last = size; act.current.onSize(tile.dataset.key!, size) }
    }
    const end = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', end); handle.removeEventListener('pointercancel', end); act.current.onDrop() }
    handle.setPointerCapture(e.pointerId)
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', end)
    handle.addEventListener('pointercancel', end)
    e.preventDefault()
  }, [])

  return { ref, lift, stretch }
}
