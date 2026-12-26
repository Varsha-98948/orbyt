import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'normal' | 'small'
  busy?: boolean
  icon?: ReactNode
  ref?: Ref<HTMLButtonElement>
}

const classes = (variant: string, size: string, extra = '') => `btn btn-${variant}${size === 'small' ? ' btn-small' : ''} ${extra}`.trim()

export function Button({ variant = 'secondary', size = 'normal', busy = false, icon, className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} className={classes(variant, size, className)} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy ? <span className="spinner" aria-hidden /> : icon}
      {children}
    </button>
  )
}

/** A button showing only an icon. The label is announced and shown as a tooltip. */
export function IconButton({ label, icon, variant = 'ghost', size = 'normal', className = '', type = 'button', title, ...rest }: Omit<ButtonProps, 'children'> & { label: string; icon: ReactNode }) {
  return (
    <button type={type} className={classes(variant, size, `btn-icon ${className}`)} aria-label={label} title={title ?? label} {...rest}>
      {icon}
    </button>
  )
}
