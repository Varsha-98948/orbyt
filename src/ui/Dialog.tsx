import { X } from 'lucide-react'
import { useId, useLayoutEffect, useRef, type FormEvent, type ReactNode } from 'react'
import { IconButton } from './Button'

interface DialogProps {
  title: string
  description?: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  /** Makes the whole dialog a form, so Enter submits it. */
  onSubmit?: () => void
  wide?: boolean
  className?: string
  /** Clicking outside closes it. Leave off when text could be lost. */
  lightDismiss?: boolean
  hideHeader?: boolean
  /** Set for a dialog that must be answered. */
  required?: boolean
}

/**
 * Built on the browser's own modal dialog, which keeps focus inside, makes the page behind it
 * inert, closes on Escape and returns focus afterwards. Render it only while it is open.
 */
export function Dialog({ title, description, onClose, children, footer, onSubmit, wide, className = '', lightDismiss, hideHeader, required }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  // A layout effect, because it has to close before it leaves the page for focus to be returned.
  useLayoutEffect(() => {
    const dialog = ref.current!
    if (!dialog.open) dialog.showModal()
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    return () => dialog.close()
  }, [])

  const content = (
    <>
      <div className={hideHeader ? 'visually-hidden' : 'dialog-head'}>
        <div>
          <h2 id={titleId}>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        {!hideHeader && !required && <IconButton label="Close" icon={<X />} onClick={onClose} />}
      </div>
      <div className="dialog-body">{children}</div>
      {footer && <div className="dialog-foot">{footer}</div>}
    </>
  )
  return (
    <dialog
      ref={ref}
      className={`dialog ${wide ? 'dialog-wide' : ''} ${className}`}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        if (!required && e.target === e.currentTarget) onClose()
      }}
      onKeyDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => {
        if (lightDismiss && e.target === ref.current) onClose()
      }}
    >
      {onSubmit ? (
        <form
          style={{ display: 'contents' }}
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            onSubmit()
          }}
        >
          {content}
        </form>
      ) : content}
    </dialog>
  )
}
