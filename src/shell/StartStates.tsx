import { signOut } from '../state/session'
import { Button } from '../ui/Button'
import { ModeGlyph } from '../ui/Mode'

export function StartSkeleton() {
  return (
    <div className="start" role="status" aria-label="Opening your workspace">
      <ModeGlyph mode="Personal" className="start-glyph" />
    </div>
  )
}

export function StartError({ message, onRetry, action = 'Try again', canSignOut, inline }: { message: string; onRetry: () => void; action?: string; canSignOut?: boolean; inline?: boolean }) {
  const Tag = inline ? 'div' : 'main'
  return (
    <Tag className="start start-error" role="alert">
      <h1>Something’s not right</h1>
      <p className="muted">{message}</p>
      <div className="row">
        <Button variant="primary" onClick={onRetry}>{action}</Button>
        {canSignOut && <Button onClick={() => void signOut()}>Sign out</Button>}
      </div>
    </Tag>
  )
}
