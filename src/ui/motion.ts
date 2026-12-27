import { useCallback, useEffect, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import { flushSync } from 'react-dom'

/* Movement that CSS cannot do alone. Everything here is decoration on top of something that already
   works: with reduced motion, or without a pointer, the same result arrives without the journey. */

const query = (q: string) => (typeof matchMedia === 'function' ? matchMedia(q) : null)
export const still = () => query('(prefers-reduced-motion: reduce)')?.matches ?? true
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'

/** Slides one pill under whichever choice is selected. Put `<i className="glide" />` first in the container. */
export function useGlide<T extends HTMLElement>(selected: string) {
  const ref = useRef<T>(null)
  const place = useCallback(() => {
    const box = ref.current
    const pill = box?.querySelector<HTMLElement>(':scope > .glide')
    if (!box || !pill) return
    const on = box.querySelector<HTMLElement>(selected)
    const to = on?.getBoundingClientRect()
    if (!to?.width) {
      pill.classList.remove('is-on', 'is-moving')
      return
    }
    const from = box.getBoundingClientRect()
    pill.style.translate = `${to.left - from.left + box.scrollLeft - box.clientLeft}px ${to.top - from.top + box.scrollTop - box.clientTop}px`
    pill.style.width = `${to.width}px`
    pill.style.height = `${to.height}px`
    // It appears in place the first time and travels from then on.
    if (pill.classList.contains('is-on')) pill.classList.add('is-moving')
    pill.classList.add('is-on')
  }, [selected])
  useLayoutEffect(place)
  useEffect(() => {
    const watch = new ResizeObserver(() => {
      ref.current?.querySelector(':scope > .glide')?.classList.remove('is-moving')
      place()
    })
    if (ref.current) watch.observe(ref.current)
    return () => watch.disconnect()
  }, [place])
  return ref
}

/** Lets rows travel to their new places when a list is filtered or sorted. Rows need a `data-key`. */
export function useReflow<T extends HTMLElement>(order: string) {
  const ref = useRef<T>(null)
  const places = useRef(new Map<string, number>())
  useLayoutEffect(() => {
    const box = ref.current
    if (!box) return void places.current.clear()
    const before = places.current
    const after = new Map<string, number>()
    const move = before.size > 0 && !still()
    let entering = 0
    for (const row of box.querySelectorAll<HTMLElement>(':scope > [data-key]')) {
      const { key } = row.dataset
      const top = row.offsetTop
      after.set(key!, top)
      if (!move) continue
      const from = before.get(key!)
      if (from === undefined) row.animate([{ opacity: 0, scale: 0.97 }, { opacity: 1, scale: 1 }], { duration: 260, delay: Math.min(entering++, 8) * 24, easing: EASE, fill: 'backwards' })
      else if (from !== top) row.animate([{ translate: `0 ${from - top}px` }, { translate: '0 0' }], { duration: 420, easing: EASE })
    }
    places.current = after
  }, [order])
  return ref
}

/** Brings the children in one after another as they are first scrolled to. */
export function useReveal<T extends HTMLElement>(key: unknown = null) {
  const ref = useRef<T>(null)
  useLayoutEffect(() => {
    if (!ref.current || still() || typeof IntersectionObserver !== 'function') return
    const waiting = new Map<Element, Animation>()
    for (const el of ref.current.children) {
      const a = el.animate([{ opacity: 0, translate: '0 18px' }, { opacity: 1, translate: '0 0' }], { duration: 560, easing: EASE, fill: 'backwards' })
      a.pause()
      waiting.set(el, a)
    }
    const watch = new IntersectionObserver((entries) => {
      let order = 0
      for (const { target, isIntersecting } of entries) {
        const a = waiting.get(target)
        if (!isIntersecting || !a) continue
        a.effect!.updateTiming({ delay: Math.min(order++, 8) * 55 })
        a.play()
        waiting.delete(target)
        watch.unobserve(target)
      }
    }, { rootMargin: '0px 0px 40px' })
    for (const el of waiting.keys()) watch.observe(el)
    return () => {
      watch.disconnect()
      for (const a of waiting.values()) a.cancel()
    }
  }, [key])
  return ref
}

/** Main buttons lean a little towards a mouse that comes near. */
export function installMagnets() {
  if (!query('(hover: hover) and (pointer: fine)')?.matches) return
  const REACH = 26
  let queued = false
  let held: HTMLElement | null = null
  let x = 0
  let y = 0
  const release = () => {
    held?.style.removeProperty('translate')
    held = null
  }
  const pull = () => {
    queued = false
    if (still()) return release()
    let found: HTMLElement | null = null
    for (const el of document.querySelectorAll<HTMLElement>('.btn-primary:not(:disabled)')) {
      const r = el.getBoundingClientRect()
      const [dx, dy] = (el.style.translate || '0 0').split(' ').map(parseFloat)
      const fromX = x - (r.left - dx + r.width / 2)
      const fromY = y - (r.top - (dy || 0) + r.height / 2)
      if (Math.abs(fromX) > r.width / 2 + REACH || Math.abs(fromY) > r.height / 2 + REACH) continue
      // Not through a dialog that covers it.
      if (document.querySelector('dialog:modal') && !el.closest('dialog:modal')) continue
      found = el
      if (held !== el) release()
      const limit = (n: number, most: number) => Math.max(-most, Math.min(most, n))
      el.style.translate = `${limit(fromX * 0.14, 7).toFixed(1)}px ${limit(fromY * 0.22, 5).toFixed(1)}px`
      held = el
      break
    }
    if (!found) release()
  }
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return
    x = e.clientX
    y = e.clientY
    if (!queued) { queued = true; requestAnimationFrame(pull) }
  }, { passive: true })
  document.documentElement.addEventListener('pointerleave', release)
}

const AUTOSCROLL = 56
const scrollerOf = (el: HTMLElement | null): HTMLElement | null => {
  for (let p = el; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight) return p
  return null
}

/**
 * Lifts a row by its handle and lets the others make room. Rows are the children with `data-key`.
 * Buttons or keys that do the same must exist beside it.
 */
export function useDragLift<T extends HTMLElement>(ref: RefObject<T | null>, onMove: (from: number, to: number) => void) {
  const latest = useRef(onMove)
  useLayoutEffect(() => { latest.current = onMove })
  return useCallback((e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || !ref.current) return
    const handle = e.currentTarget
    const rows = [...ref.current.querySelectorAll<HTMLElement>(':scope > [data-key]')]
    const from = rows.findIndex((r) => r.contains(handle))
    if (from < 0) return
    const row = rows[from]
    const scroller = scrollerOf(row)
    const startY = e.clientY
    const startScroll = scroller?.scrollTop ?? 0
    let boxes: { top: number; height: number }[] = []
    let to = from
    let lifted = false
    let frame = 0
    let pointer = startY

    const update = () => {
      const dy = pointer - startY + (scroller?.scrollTop ?? 0) - startScroll
      row.style.translate = `0 ${dy}px`
      const middle = boxes[from].top + boxes[from].height / 2 + dy
      to = from
      for (let i = 0; i < rows.length; i++) {
        const half = boxes[i].top + boxes[i].height / 2
        if (i < from && middle < half) { to = i; break }
        if (i > from && middle > half) to = i
      }
      const step = from < rows.length - 1 ? boxes[from + 1].top - boxes[from].top : from ? boxes[from].top + boxes[from].height - boxes[from - 1].top - boxes[from - 1].height : 0
      rows.forEach((r, i) => {
        if (i === from) return
        r.style.translate = i > from && i <= to ? `0 ${-step}px` : i < from && i >= to ? `0 ${step}px` : ''
      })
    }
    const tick = () => {
      if (scroller) {
        const r = scroller.getBoundingClientRect()
        const by = pointer < r.top + AUTOSCROLL ? -8 : pointer > r.bottom - AUTOSCROLL ? 8 : 0
        if (by) { scroller.scrollTop += by; update() }
      }
      frame = requestAnimationFrame(tick)
    }
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      pointer = ev.clientY
      if (!lifted) {
        if (Math.abs(pointer - startY) < 5) return
        lifted = true
        boxes = rows.map((r) => ({ top: r.offsetTop, height: r.offsetHeight }))
        row.classList.add('is-lifted')
        ref.current?.classList.add('is-sorting')
        frame = requestAnimationFrame(tick)
      }
      ev.preventDefault()
      update()
    }
    const finish = (cancelled: boolean) => {
      cancelAnimationFrame(frame)
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      removeEventListener('pointercancel', cancel)
      removeEventListener('keydown', key, true)
      if (!lifted) return
      // The handle may also be a button; this was not a press of it.
      const swallow = (ev: Event) => { ev.stopPropagation(); ev.preventDefault() }
      addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => removeEventListener('click', swallow, true))
      const last = row.getBoundingClientRect().top
      ref.current?.classList.remove('is-sorting')
      row.classList.remove('is-lifted')
      for (const r of rows) r.style.translate = ''
      if (!cancelled && to !== from) flushSync(() => latest.current(from, to))
      const settle = last - row.getBoundingClientRect().top
      if (!still() && settle) row.animate([{ translate: `0 ${settle}px`, scale: 1.015 }, { translate: '0 0', scale: 1 }], { duration: 300, easing: EASE })
    }
    const up = (ev: PointerEvent) => { if (ev.pointerId === e.pointerId) finish(false) }
    const cancel = (ev: PointerEvent) => { if (ev.pointerId === e.pointerId) finish(true) }
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || !lifted) return
      ev.preventDefault()
      ev.stopPropagation()
      finish(true)
    }
    addEventListener('pointermove', move, { passive: false })
    addEventListener('pointerup', up)
    addEventListener('pointercancel', cancel)
    addEventListener('keydown', key, true)
  }, [ref])
}

/** Moves one entry of a list to another place. */
export function moved<T>(list: T[], from: number, to: number): T[] {
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

/** On phones a dialog is a sheet that can be pulled down by its head. */
export function useSheetDrag(ref: RefObject<HTMLDialogElement | null>, close: () => void, enabled: boolean) {
  return useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const sheet = ref.current
    if (!enabled || !sheet || e.button !== 0 || !query('(max-width: 40rem)')?.matches || (e.target as Element).closest('button, input, select, textarea, a')) return
    const startY = e.clientY
    let dy = 0
    let speed = 0
    let at = e.timeStamp
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      const next = ev.clientY - startY
      speed = (next - dy) / Math.max(1, ev.timeStamp - at)
      at = ev.timeStamp
      dy = next
      // Upwards it only gives a little.
      sheet.style.translate = `0 ${dy > 0 ? dy : dy / 6}px`
    }
    const done = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', done)
      removeEventListener('pointercancel', done)
      const away = ev.type === 'pointerup' && (dy > 120 || (dy > 24 && speed > 0.6))
      const from = sheet.style.translate || '0 0'
      if (still()) {
        sheet.style.translate = ''
        if (away) close()
        return
      }
      if (away) {
        sheet.animate([{ translate: from }, { translate: '0 100%' }], { duration: 200, easing: 'ease-in', fill: 'forwards' }).finished.then(close, close)
        return
      }
      sheet.style.translate = ''
      if (dy) sheet.animate([{ translate: from }, { translate: '0 0' }], { duration: 480, easing: getComputedStyle(sheet).getPropertyValue('--spring') || EASE })
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', done)
    addEventListener('pointercancel', done)
  }, [ref, close, enabled])
}
