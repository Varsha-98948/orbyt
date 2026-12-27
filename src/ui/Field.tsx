import { cloneElement, useId, type InputHTMLAttributes, type ReactElement, type ReactNode } from 'react'
import { useGlide } from './motion'

interface ControlProps {
  id?: string
  className?: string
  type?: string
  placeholder?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
}

/**
 * Label, control, hint and error, connected for assistive technology. The label rests inside an
 * empty field and floats up when there is something in it.
 */
export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string | null; children: ReactElement<ControlProps> }) {
  const id = useId()
  const note = error || hint
  const { type, placeholder, className } = children.props
  const rests = (children.type === 'input' || children.type === 'textarea') && !placeholder && !/^(date|time|month|week)$/.test(type ?? '')
  return (
    <div className={`field field-floating${rests ? ' field-rests' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {cloneElement(children, {
        id,
        className: `input ${className ?? ''}`.trim(),
        // Lets the styles see whether the field is empty.
        ...(rests ? { placeholder: ' ' } : {}),
        'aria-describedby': note ? `${id}-note` : undefined,
        'aria-invalid': error ? true : undefined,
      })}
      {note && <p id={`${id}-note`} className={error ? 'field-error' : 'field-hint'}>{note}</p>}
    </div>
  )
}

export function Checkbox({ label, hint, ...input }: { label: ReactNode; hint?: ReactNode } & Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  return (
    <label className="check-row">
      <input type="checkbox" className="check" {...input} />
      <span>{label}{hint && <small>{hint}</small>}</span>
    </label>
  )
}

/** Pick one of a few options. */
export function Segments<T extends string>({ label, value, options, onChange, wide, hideLabel = true }: {
  label: string
  value: T
  options: { value: T; label: ReactNode }[]
  onChange: (value: T) => void
  wide?: boolean
  hideLabel?: boolean
}) {
  const name = useId()
  const ref = useGlide<HTMLDivElement>('label:has(:checked)')
  return (
    <fieldset className="field">
      <legend className={hideLabel ? 'visually-hidden' : 'field-label'} style={hideLabel ? undefined : { fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 'var(--s1)' }}>{label}</legend>
      <div ref={ref} className={`segments${wide ? ' segments-wide' : ''}`}>
        <i className="glide" aria-hidden />
        {options.map((o) => (
          <label key={o.value}>
            <input type="radio" name={name} checked={o.value === value} onChange={() => onChange(o.value)} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function Tabs<T extends string>({ label, value, tabs, onChange }: { label: string; value: T; tabs: { value: T; label: ReactNode }[]; onChange: (value: T) => void }) {
  const ref = useGlide<HTMLDivElement>('[aria-selected="true"]')
  const move = (e: React.KeyboardEvent, by: number) => {
    const next = tabs[(tabs.findIndex((t) => t.value === value) + by + tabs.length) % tabs.length]
    onChange(next.value)
    ;e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[tabs.indexOf(next)].focus()
    e.preventDefault()
  }
  return (
    <div
      ref={ref} role="tablist" aria-label={label} className="tabs"
      onKeyDown={(e) => { if (e.key === 'ArrowRight') move(e, 1); else if (e.key === 'ArrowLeft') move(e, -1) }}
    >
      <i className="glide" aria-hidden />
      {tabs.map((t) => (
        <button key={t.value} type="button" role="tab" aria-selected={t.value === value} tabIndex={t.value === value ? 0 : -1} onClick={() => onChange(t.value)}>
          {t.label}
        </button>
      ))}
    </div>
  )
}
