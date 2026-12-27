import { Check } from 'lucide-react'
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { still } from '../ui/motion'
import './desk.css'

const nextSaturday = () => {
  const day = new Date()
  day.setDate(day.getDate() + (((6 - day.getDay() + 7) % 7) || 7))
  return day
}
const say = (date: Date, options: Intl.DateTimeFormatOptions) => date.toLocaleDateString(undefined, options)

/** Where each thing lies, as a share of the desk from its middle: on a wide desk, and above the form on a phone. */
const THINGS: { kind: string; wide: [x: number, y: number, tilt: number]; tall: [x: number, y: number, tilt: number]; what: () => ReactNode }[] = [
  { kind: 'record', wide: [0.12, 0.76, 0], tall: [0.12, 0.13, 0], what: () => <i /> },
  {
    kind: 'flash', wide: [0.165, 0.23, -7], tall: [0.62, 0.1, 5],
    what: () => <><div><b>Cell division</b><p>What happens in mitosis?</p><small>Tap to turn over</small></div><div><b>Answer</b><p>One cell becomes two identical ones.</p></div></>,
  },
  { kind: 'ticket', wide: [0.835, 0.79, 5], tall: [0.62, 0.315, 6], what: () => { const day = nextSaturday(); return <><div><small>Night bus, seat 14</small><b>Hampi</b><small>Leaves at 10:40 pm</small></div><div><small>{say(day, { weekday: 'short' })}</small><b>{day.getDate()}</b></div></> } },
  { kind: 'today', wide: [0.85, 0.2, 6], tall: [0.19, 0.27, -8], what: () => { const day = new Date(); return <><small>{say(day, { month: 'long' })}</small><b>{day.getDate()}</b><small>{say(day, { weekday: 'long' })}</small></> } },
  { kind: 'note', wide: [0.765, 0.49, -5], tall: [0.83, 0.205, 9], what: () => <p>Rehearsal moved to 7. Bring the good cable!</p> },
  { kind: 'task', wide: [0.245, 0.52, -4], tall: [0.42, 0.205, -5], what: () => <><i><Check /></i>Finish the slides</> },
]

interface Thing { el: HTMLElement; x: number; y: number; tilt: number; vx: number; vy: number; spin: number; lift: number; moved: boolean }

/** Things on a desk that can be picked up, thrown and pressed. Only for fun, so they are hidden from assistive technology. */
export function Desk() {
  const desk = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = desk.current!
    const calm = still()
    let held: Thing | null = null
    let frame = 0
    let top = 0
    let width = el.clientWidth
    let height = el.clientHeight
    const small = () => width < 800
    // Smaller on a small desk, so nothing hides behind the form.
    const size = () => (small() ? 0.72 : Math.max(0.72, Math.min(1, width / 1200, height / 700)))
    const things: Thing[] = [...el.querySelectorAll<HTMLElement>('.thing')].map((node, i) => {
      const [x, y, tilt] = THINGS[i][small() ? 'tall' : 'wide']
      return { el: node, x: x * width, y: y * height, tilt, vx: 0, vy: 0, spin: 0, lift: 1, moved: false }
    })
    const draw = (t: Thing) => {
      t.el.style.transform = `translate(${t.x}px, ${t.y}px) translate(-50%, -50%) rotate(${t.tilt}deg) scale(${t.lift * size()})`
    }
    let then = 0
    const step = (now: number) => {
      // Counted in sixtieths of a second, so it moves the same on a faster screen.
      const beat = then ? Math.min(3, (now - then) / 16.7) : 1
      then = now
      let busy = false
      for (const t of things) {
        const aim = t === held ? 1.07 : 1
        t.lift += (aim - t.lift) * (1 - 0.84 ** beat)
        if (t !== held) {
          t.x += t.vx * beat
          t.y += t.vy * beat
          // The edge of the desk gives a little.
          if ((t.x < 0 && t.vx < 0) || (t.x > width && t.vx > 0)) t.vx *= -0.55
          if ((t.y < 0 && t.vy < 0) || (t.y > height && t.vy > 0)) t.vy *= -0.55
          t.vx *= 0.94 ** beat
          t.vy *= 0.94 ** beat
        }
        t.tilt += t.spin * beat
        t.spin *= 0.92 ** beat
        if (Math.abs(t.vx) + Math.abs(t.vy) + Math.abs(t.spin) > 0.04 || Math.abs(aim - t.lift) > 0.002) busy = true
        draw(t)
      }
      frame = busy || held ? requestAnimationFrame(step) : 0
      if (!frame) then = 0
    }
    const wake = () => { frame ||= requestAnimationFrame(step) }

    const undo = things.map((t) => {
      let from = { x: 0, y: 0, at: 0 }
      let last = { x: 0, y: 0, at: 0 }
      let far = false
      const down = (e: PointerEvent) => {
        if (e.button !== 0) return
        held = t
        far = false
        from = last = { x: e.clientX, y: e.clientY, at: e.timeStamp }
        t.vx = t.vy = 0
        t.moved = true
        t.el.style.zIndex = String(++top)
        t.el.setPointerCapture(e.pointerId)
        wake()
      }
      const move = (e: PointerEvent) => {
        if (held !== t) return
        const [dx, dy] = [e.clientX - last.x, e.clientY - last.y]
        const frames = Math.max(1, (e.timeStamp - last.at) / 16.7)
        far ||= Math.hypot(e.clientX - from.x, e.clientY - from.y) > 5
        t.x += dx
        t.y += dy
        t.vx = t.vx * 0.5 + (dx / frames) * 0.5
        t.vy = t.vy * 0.5 + (dy / frames) * 0.5
        const box = t.el.getBoundingClientRect()
        t.spin = calm ? 0 : (e.clientY > box.top + box.height / 2 ? -1 : 1) * Math.max(-3, Math.min(3, dx * 0.05))
        last = { x: e.clientX, y: e.clientY, at: e.timeStamp }
      }
      const up = (e: PointerEvent) => {
        if (held !== t) return
        held = null
        // Held still before letting go is putting down, not throwing.
        if (calm || e.timeStamp - last.at > 80) t.vx = t.vy = 0
        if (!far && e.type === 'pointerup') t.el.toggleAttribute('data-on')
        wake()
      }
      t.el.addEventListener('pointerdown', down)
      t.el.addEventListener('pointermove', move)
      t.el.addEventListener('pointerup', up)
      t.el.addEventListener('pointercancel', up)
      return () => {
        t.el.removeEventListener('pointerdown', down)
        t.el.removeEventListener('pointermove', move)
        t.el.removeEventListener('pointerup', up)
        t.el.removeEventListener('pointercancel', up)
      }
    })
    const sized = new ResizeObserver(() => {
      const [w, h, was] = [el.clientWidth, el.clientHeight, small()]
      if (w === width && h === height) return
      const [across, along] = [w / width, h / height]
      width = w
      height = h
      things.forEach((t, i) => {
        const [x, y] = THINGS[i][small() ? 'tall' : 'wide']
        // Whatever nobody has touched goes back to its place.
        t.x = t.moved && was === small() ? t.x * across : x * w
        t.y = t.moved && was === small() ? t.y * along : y * h
        draw(t)
      })
    })
    sized.observe(el)
    things.forEach(draw)
    return () => {
      cancelAnimationFrame(frame)
      sized.disconnect()
      undo.forEach((off) => off())
    }
  }, [])
  return (
    <div className="desk" ref={desk} aria-hidden>
      <p className="desk-name">Orbyt</p>
      {THINGS.map((t, i) => <div key={t.kind} className={`thing thing-${t.kind}`} style={{ '--turn-in': i } as CSSProperties}>{t.what()}</div>)}
    </div>
  )
}
