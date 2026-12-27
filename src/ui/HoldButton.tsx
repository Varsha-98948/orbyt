import { useEffect, useId, useRef, useState } from 'react'

const HOLD_MS = 800

/**
 * For things that cannot be taken back: it has to be held, by pointer, Enter or Space. Assistive
 * technology that can only press gets a second press instead.
 */
export function HoldButton({ children, onConfirm, disabled }: { children: string; onConfirm: () => void; disabled?: boolean }) {
  const [state, setState] = useState<'rest' | 'holding' | 'short' | 'again'>('rest')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const heldAt = useRef(-Infinity)
  const id = useId()
  useEffect(() => () => clearTimeout(timer.current), [])
  const start = () => {
    if (disabled) return
    clearTimeout(timer.current)
    setState('holding')
    timer.current = setTimeout(() => { setState('rest'); onConfirm() }, HOLD_MS)
  }
  const stop = () => {
    clearTimeout(timer.current)
    if (state !== 'holding') return
    heldAt.current = performance.now()
    setState('short')
  }
  return (
    <span className="hold-wrap">
      <span id={id} className="hold-note" role="status">{state === 'short' ? 'Keep holding until it fills' : state === 'again' ? 'Press again to confirm' : 'Press and hold'}</span>
      <button
        type="button" className="btn btn-danger hold" data-state={state} aria-describedby={id} disabled={disabled} style={{ '--hold': `${HOLD_MS}ms` } as React.CSSProperties}
        onPointerDown={(e) => { if (e.button === 0) start() }}
        onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onBlur={stop}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return
          e.preventDefault()
          if (!e.repeat) start()
        }}
        onKeyUp={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); stop() } }}
        onClick={(e) => {
          // A press with no pointer or key behind it, such as from a screen reader.
          if (e.detail !== 0 || performance.now() - heldAt.current < 500) return
          if (state === 'again') onConfirm()
          else setState('again')
        }}
      >
        <i aria-hidden /><span>{children}</span>
      </button>
    </span>
  )
}
