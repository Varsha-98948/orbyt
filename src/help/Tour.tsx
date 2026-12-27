import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { currentRoute, navigate } from '../lib/router'
import { MOD } from '../lib/commands'
import { markDone } from '../state/firstSteps'
import { useStore } from '../state/feedback'
import { drawerStore, openDialog, pulse, tourStore } from '../state/ui'
import { Button } from '../ui/Button'
import { OrbytMark } from '../ui/Mode'
import './help.css'

interface Stop { at?: string; narrow?: string; title: string; text: string; demo?: boolean }

/** `at` is what it points to, and `narrow` what stands for it when the sidebar is folded away. */
const STOPS: Stop[] = [
  { title: 'Let me show you around', text: 'It takes a minute. You can stop at any time and come back from Help.' },
  { at: '.dock > .planet, .mode-switch', narrow: '.topbar [aria-label="Open menu"]', title: 'Your life, in orbit', text: 'College, office, the gym: each is a mode with its own pages, tasks and home screen. Press this button to go between them, or to make a new one.' },
  { at: '.new-button', title: 'Everything starts with a page', text: 'Lecture notes, a trip, a plan. Press here, give it a name and write.' },
  { demo: true, title: 'One key does the rest', text: 'On any empty line, type / for headings, toggle lists, tables, code and more. Drag the six dots to move a line.' },
  { at: '.dock-item[aria-label="Search"], .search-button', narrow: '.topbar [aria-label="Search"]', title: 'Lost something?', text: `Search looks through all of it. ${MOD} and K opens it from anywhere, and it can do whatever the menus can.` },
  { at: '.bell .btn', title: 'Better with friends', text: 'Share one page, or a whole mode. When a friend shares something with you, the bell rings and it waits in Shared.' },
  { at: '.account-dot, .account', narrow: '.topbar [aria-label="Open menu"]', title: 'Now make it yours', text: 'Pick a quiet theme or a wild one, then change its colours, fonts and shapes until it feels right. Help lives here too.' },
]

/** Points at one thing after another. A modal dialog, so the keyboard stays with it. */
export default function Tour() {
  const step = useStore(tourStore)
  return step === null ? null : <Stage step={step} />
}

function Stage({ step }: { step: number }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [spot, setSpot] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const [card, setCard] = useState<{ x: number; y: number } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const stop = STOPS[step]
  const last = step === STOPS.length - 1
  const end = useCallback((finished: boolean) => {
    tourStore.set(null)
    markDone('tour')
    if (finished) { pulse(true); openDialog({ type: 'look' }) }
  }, [])

  useLayoutEffect(() => {
    const d = dialog.current!
    drawerStore.set(false)
    if (currentRoute().name !== 'home') navigate('/')
    if (!d.open) d.showModal()
    return () => d.close()
  }, [])
  useLayoutEffect(() => {
    const place = () => {
      const seen = (q?: string) => (q ? [...document.querySelectorAll(q)].map((el) => el.getBoundingClientRect()).find((r) => r.width > 0) : undefined)
      const r = seen(stop.at) ?? seen(stop.narrow)
      const { offsetWidth: w, offsetHeight: h } = box.current!
      const W = window.innerWidth, H = window.innerHeight, gap = 18
      setSpot(r ? { x: r.left - 6, y: r.top - 6, w: r.width + 12, h: r.height + 12 } : null)
      if (!r) return setCard({ x: (W - w) / 2, y: (H - h) / 2 })
      const beside = r.right + gap + w < W - 12 && r.width < W * 0.4 && r.left < W / 2
      const x = beside ? r.right + gap : r.left + r.width / 2 - w / 2
      const y = beside ? r.top : r.bottom + gap + h < H - 12 ? r.bottom + gap : r.top - gap - h
      setCard({ x: Math.max(12, Math.min(x, W - w - 12)), y: Math.max(12, Math.min(y, H - h - 12)) })
    }
    place()
    // The home screen may still be on its way.
    const later = setTimeout(place, 350)
    window.addEventListener('resize', place)
    return () => { clearTimeout(later); window.removeEventListener('resize', place) }
  }, [stop])
  useEffect(() => { box.current?.querySelector<HTMLElement>('.btn-primary')?.focus() }, [step])

  const go = (to: number) => (to >= STOPS.length ? end(true) : tourStore.set(Math.max(0, to)))
  return (
    <dialog
      ref={dialog} className="tour" aria-labelledby="tour-title" aria-describedby="tour-text"
      onCancel={(e) => { e.preventDefault(); end(false) }}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'ArrowRight') go(step + 1); if (e.key === 'ArrowLeft') go(step - 1) }}
    >
      <i className="tour-spot" data-on={spot ? '' : undefined} style={spot ? { translate: `${spot.x}px ${spot.y}px`, width: spot.w, height: spot.h } : { translate: `${window.innerWidth / 2}px ${window.innerHeight / 2}px`, width: 0, height: 0 }} aria-hidden />
      <div ref={box} className="tour-card" style={card ? { translate: `${card.x}px ${card.y}px` } : { opacity: 0 }}>
        <OrbytMark className="tour-mark" />
        <div key={step} className="tour-words">
          {stop.demo && <SlashDemo />}
          <h2 id="tour-title">{stop.title}</h2>
          <p id="tour-text">{stop.text}</p>
        </div>
        <div className="tour-foot">
          <span className="tour-dots" role="img" aria-label={`Step ${step + 1} of ${STOPS.length}`}>{STOPS.map((s, i) => <i key={s.title} data-on={i === step ? '' : undefined} />)}</span>
          {step === 0 ? <Button variant="ghost" onClick={() => end(false)}>Not now</Button> : <Button variant="ghost" onClick={() => go(step - 1)}>Back</Button>}
          <Button variant="primary" onClick={() => go(step + 1)}>{step === 0 ? 'Show me' : last ? 'Choose a look' : 'Next'}</Button>
        </div>
        {step > 0 && <button type="button" className="tour-skip text-button" onClick={() => end(false)}>End the tour</button>}
      </div>
    </dialog>
  )
}

/** Someone typing /table, over and over. */
const SlashDemo = () => (
  <div className="tour-demo" aria-hidden>
    <b><span>/table</span></b>
    <table><tbody><tr><td>Mitosis</td><td>2 cells</td></tr><tr><td>Meiosis</td><td>4 cells</td></tr></tbody></table>
  </div>
)
