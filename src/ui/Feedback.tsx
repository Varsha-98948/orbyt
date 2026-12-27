import { CircleAlert, TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { confirmStore, dismissToast, toastStore, useStore } from '../state/feedback'
import { Button } from './Button'
import { Dialog } from './Dialog'
import { Field } from './Field'
import { HoldButton } from './HoldButton'
import { still } from './motion'

export function EmptyState({ title, children, actions, level: Heading = 'h2' }: { title: string; children?: ReactNode; actions?: ReactNode; level?: 'h1' | 'h2' | 'h3' }) {
  return (
    <div className="empty">
      <Heading>{title}</Heading>
      {children && <p>{children}</p>}
      {actions && <div className="actions">{actions}</div>}
    </div>
  )
}

export function ErrorNotice({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="notice notice-danger" role="alert">
      <CircleAlert aria-hidden />
      <p>{message}</p>
      {onRetry && <Button size="small" onClick={onRetry}>Try again</Button>}
    </div>
  )
}

export const WarningNotice = ({ children, actions }: { children: ReactNode; actions?: ReactNode }) => (
  <div className="notice" role="status">
    <TriangleAlert aria-hidden />
    <p>{children}</p>
    {actions}
  </div>
)

/** Placeholder shown while content loads. */
export function Skeleton({ lines = 4, label = 'Loading' }: { lines?: number; label?: string }) {
  return (
    <div className="skeleton-lines" role="status" aria-label={label}>
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="skeleton" style={{ height: '1rem', width: `${[92, 74, 84, 58][i % 4]}%` }} />
      ))}
    </div>
  )
}

/** Shows a placeholder until the content is there, then lets one dissolve into the other. */
export function Handoff({ ready, skeleton, className = '', children }: { ready: boolean; skeleton: ReactNode; className?: string; children: ReactNode }) {
  const [phase, setPhase] = useState<'waiting' | 'handing' | 'done'>(ready ? 'done' : 'waiting')
  if (ready && phase === 'waiting') setPhase(still() ? 'done' : 'handing')
  if (!ready && phase !== 'waiting') setPhase('waiting')
  useEffect(() => {
    if (phase !== 'handing') return
    const timer = setTimeout(() => setPhase('done'), 320)
    return () => clearTimeout(timer)
  }, [phase])
  if (!ready) return skeleton
  return (
    <div className={`handoff ${phase === 'handing' ? 'is-handing' : ''} ${className}`}>
      {children}
      {phase === 'handing' && <div className="handoff-out" inert>{skeleton}</div>}
    </div>
  )
}

/** A count that jumps a little when it changes. */
export function Count({ value, label }: { value: number; label?: string }) {
  const [shown, setShown] = useState({ value, changes: 0 })
  if (shown.value !== value) setShown({ value, changes: shown.changes + 1 })
  if (!value) return null
  return <span key={shown.changes} className={`count${shown.changes ? ' is-popping' : ''}`}>{value}{label && <span className="visually-hidden"> {label}</span>}</span>
}

export function Toasts() {
  const toasts = useStore(toastStore)
  const ref = useRef<HTMLDivElement>(null)
  // Opening it again moves it above any dialog that has opened since.
  useEffect(() => {
    const el = ref.current
    if (!el?.showPopover) return
    if (el.matches(':popover-open')) el.hidePopover()
    if (toasts.length) el.showPopover()
  }, [toasts])
  return (
    <>
      <div className="visually-hidden" role="status" aria-live="polite">{toasts.at(-1)?.message}</div>
      <div ref={ref} popover="manual" className="toasts">
        {toasts.map((t, i) => (
          // The newest lies on top. Pointing at the stack, or moving focus into it, spreads it out.
          <div key={t.id} className={`toast${t.kind === 'error' ? ' toast-error' : ''}`} style={{ '--behind': toasts.length - 1 - i } as CSSProperties}>
            <span>{t.message}</span>
            {t.action && (
              <button type="button" onClick={() => { dismissToast(t.id); t.action!.run() }}>{t.action.label}</button>
            )}
            <button type="button" aria-label="Dismiss" onClick={() => dismissToast(t.id)}><X aria-hidden /></button>
          </div>
        ))}
      </div>
    </>
  )
}

/** Answers calls to `confirm()`. */
export function ConfirmDialog() {
  const request = useStore(confirmStore)
  return request ? <ConfirmBody key={request.id} request={request} /> : null
}

function ConfirmBody({ request }: { request: NonNullable<ReturnType<typeof confirmStore.get>> }) {
  const [typed, setTyped] = useState('')
  const ready = !request.typeToConfirm || typed === request.typeToConfirm
  return (
    <Dialog
      title={request.title} onClose={() => request.answer(false)} onSubmit={() => { if (ready && !request.danger) request.answer(true) }}
      footer={
        <>
          <Button onClick={() => request.answer(false)} data-autofocus={request.typeToConfirm ? undefined : true}>Cancel</Button>
          {request.danger
            ? <HoldButton disabled={!ready} onConfirm={() => request.answer(true)}>{request.action}</HoldButton>
            : <Button type="submit" variant="primary">{request.action}</Button>}
        </>
      }
    >
      <div className="form">
        <p className="muted">{request.body}</p>
        {request.typeToConfirm && (
          <Field label={`Type “${request.typeToConfirm}” to confirm`}>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" data-autofocus />
          </Field>
        )}
      </div>
    </Dialog>
  )
}
