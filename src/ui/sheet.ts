import { useCallback, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import { still } from './motion'

/* A dialog is a sheet on a spring. It comes up from the bottom edge, can be pulled about by its head at
   any width, keeps the speed it is let go with, and falls away when it is closed. */

const STIFFNESS = 300
const DAMPING = 24
const FRAME = 1 / 120

/** Where a weight on a spring is, 60 times a second, until it rests at 0. `speed` is in pixels per second. */
export function springFrames(from: number, speed = 0): number[] {
  const out = [from]
  let x = from
  let v = speed
  for (let i = 1; i < 240; i++) {
    v += (-STIFFNESS * x - DAMPING * v) * FRAME
    x += v * FRAME
    if (i % 2) continue
    out.push(x)
    if (Math.abs(x) < 0.3 && Math.abs(v) < 4) break
  }
  out[out.length - 1] = 0
  return out
}

/** How far down it is now, wherever an animation has got to. */
const offsetOf = (el: HTMLElement) => parseFloat(getComputedStyle(el).translate.split(' ')[1] ?? '') || 0

function settle(sheet: HTMLElement, from: number, speed = 0) {
  const frames = springFrames(from, speed)
  sheet.style.translate = ''
  return sheet.animate(frames.map((y) => ({ translate: `0 ${y.toFixed(1)}px` })), { duration: (frames.length - 1) * (1000 / 60), id: 'sheet' })
}

const backdrop = (sheet: HTMLElement, frames: Keyframe[], duration: number) => sheet.animate(frames, { duration, easing: 'ease-out', fill: 'forwards', pseudoElement: '::backdrop' })

/** The dialog itself is gone at once, so nothing waits for this copy to fall away. */
function leaveBehind(dialog: HTMLDialogElement, falls: boolean) {
  const from = offsetOf(dialog)
  const { height, top } = dialog.getBoundingClientRect()
  const scroll = dialog.querySelector('.dialog-body')?.scrollTop ?? 0
  const ghost = dialog.cloneNode(true) as HTMLDialogElement
  ghost.removeAttribute('open')
  for (const el of [ghost, ...ghost.querySelectorAll('*')]) for (const name of ['id', 'name', 'autofocus', 'aria-live', 'role']) el.removeAttribute(name)
  ghost.setAttribute('popover', 'manual')
  ghost.setAttribute('aria-hidden', 'true')
  ghost.inert = true
  ghost.classList.add('is-ghost')
  ghost.style.height = `${height}px`
  return () => {
    document.body.append(ghost)
    try {
      ghost.showPopover()
    } catch {
      return ghost.remove()
    }
    ghost.querySelector('.dialog-body')?.scrollTo(0, scroll)
    const leaving = falls
      ? ghost.animate([{ translate: `0 ${from}px` }, { translate: `0 ${window.innerHeight - top + from + 80}px` }], { duration: 260, easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)', fill: 'forwards' })
      : ghost.animate([{ opacity: 1, scale: 1 }, { opacity: 0, scale: 0.97 }], { duration: 130, easing: 'ease-out', fill: 'forwards' })
    backdrop(ghost, [{ opacity: 1 }, { opacity: 0 }], 260)
    leaving.finished.catch(() => {}).then(() => ghost.remove())
  }
}

/** Opens the dialog, and returns the handler that lets its head be pulled. `grows` leaves the way in to the caller. */
export function useSheet(ref: RefObject<HTMLDialogElement | null>, close: () => void, { enabled, grows }: { enabled: boolean; grows: boolean }) {
  const thrown = useRef(false)
  useLayoutEffect(() => {
    const dialog = ref.current!
    if (!dialog.open) dialog.showModal()
    thrown.current = false
    const since = performance.now()
    if (!still() && !grows) settle(dialog, window.innerHeight - dialog.getBoundingClientRect().top)
    return () => {
      // Development builds open everything twice.
      const ghost = !still() && !thrown.current && performance.now() - since > 80 && typeof dialog.showPopover === 'function' ? leaveBehind(dialog, !grows) : null
      // Closed before it leaves the page, so that focus is returned.
      dialog.close()
      ghost?.()
    }
  }, [ref, grows])

  return useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const sheet = ref.current
    if (!sheet || grows || e.button !== 0 || (e.target as Element).closest('button, input, select, textarea, a')) return
    // Caught in the air, it stays where it is.
    const caught = offsetOf(sheet)
    for (const a of sheet.getAnimations()) if (a.id === 'sheet') a.cancel()
    const startY = e.clientY - caught
    let y = caught
    let speed = 0
    let at = e.timeStamp
    const place = () => {
      // Upwards, and on a sheet that must be answered, it only gives a little.
      const drawn = y > 0 && enabled ? y : Math.sign(y) * 40 * (1 - Math.exp(-Math.abs(y) / 160))
      sheet.style.translate = `0 ${drawn}px`
      return drawn
    }
    place()
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      const next = ev.clientY - startY
      const now = ((next - y) / Math.max(1, ev.timeStamp - at)) * 1000
      speed = speed * 0.4 + now * 0.6
      at = ev.timeStamp
      y = next
      place()
    }
    const done = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', done)
      removeEventListener('pointercancel', done)
      if (ev.timeStamp - at > 80) speed = 0
      const drawn = place()
      const height = sheet.offsetHeight
      const away = enabled && ev.type === 'pointerup' && (y > Math.min(160, height * 0.4) || (y > 20 && speed > 550))
      if (!away) {
        if (still()) sheet.style.translate = ''
        else if (drawn) settle(sheet, drawn, enabled || drawn < 0 ? speed / 4 : 0)
        return
      }
      if (still()) return close()
      thrown.current = true
      const left = window.innerHeight - sheet.getBoundingClientRect().top
      const time = Math.max(110, Math.min(260, (left / Math.max(speed, 900)) * 1000))
      backdrop(sheet, [{ opacity: 1 }, { opacity: 0 }], time)
      // Whoever refuses to close gets their sheet back.
      const back = () => { close(); requestAnimationFrame(() => { if (sheet.isConnected && sheet.open) { thrown.current = false; for (const a of sheet.getAnimations({ subtree: true })) a.cancel(); settle(sheet, left) } }) }
      sheet.animate([{ translate: `0 ${drawn}px` }, { translate: `0 ${drawn + left + 40}px` }], { duration: time, easing: 'cubic-bezier(0.3, 0.3, 0.8, 0.8)', fill: 'forwards' }).finished.then(back, back)
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', done)
    addEventListener('pointercancel', done)
  }, [ref, close, enabled, grows])
}
