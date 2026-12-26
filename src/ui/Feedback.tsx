import { CircleAlert, TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { confirmStore, dismissToast, toastStore, useStore } from '../state/feedback'
import { Button } from './Button'
import { Dialog } from './Dialog'
import { Field } from './Field'

export function EmptyState({ title, children, actions, level: Heading = 'h2' }: { title: string; children?: ReactNode; actions?: ReactNode; level?: 'h2' | 'h3' }) {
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
        {toasts.map((t) => (
          <div key={t.id} className={`toast${t.kind === 'error' ? ' toast-error' : ''}`}>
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
      title={request.title} onClose={() => request.answer(false)} onSubmit={() => ready && request.answer(true)}
      footer={
        <>
          <Button onClick={() => request.answer(false)} data-autofocus={request.typeToConfirm ? undefined : true}>Cancel</Button>
          <Button type="submit" variant={request.danger ? 'danger' : 'primary'} disabled={!ready}>{request.action}</Button>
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
