import { useEffect, useState } from 'react'
import { authClient, authErrorMessage } from '../lib/auth'
import { navigate, usePath } from '../lib/router'
import { MODES } from '../lib/types'
import { useStore } from '../state/feedback'
import { checkSession, enterWorkspace, leaveWorkspace, sessionStore } from '../state/session'
import { useWorkspace } from '../state/workspace'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Field } from '../ui/Field'
import { MODE_INFO } from '../lib/modes'
import './auth.css'

type AuthResult = { error?: { code?: string; message?: string; status?: number } | null }

function useAuthForm() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (work: () => Promise<unknown>, done: () => unknown) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const { error: problem } = (await work()) as AuthResult
      if (problem) setError(authErrorMessage(problem))
      else await done()
    } catch (err) {
      setError(authErrorMessage(err as { code?: string; status?: number }))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, setError, submit }
}

export function AuthScreen() {
  const [view, setView] = useState<'sign-in' | 'sign-up' | 'forgot'>('sign-in')
  const [email, setEmail] = useState('')
  return (
    <AuthFrame>
      {view === 'forgot'
        ? <ForgotForm email={email} setEmail={setEmail} back={() => setView('sign-in')} />
        : <SignForm key={view} creating={view === 'sign-up'} email={email} setEmail={setEmail} switchView={setView} />}
    </AuthFrame>
  )
}

function AuthFrame({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    document.title = 'Orbyt'
    document.documentElement.dataset.mode = 'Work'
  }, [])
  return (
    <div className="auth">
      <main className="auth-form"><p className="auth-brand">Orbyt</p>{children}</main>
      <aside className="auth-art" aria-hidden><Orbits /></aside>
    </div>
  )
}

/** The four modes as planets on one drawing. */
function Orbits() {
  return (
    <svg viewBox="-200 -200 400 400" fill="none">
      <circle r="14" fill="var(--text)" />
      {MODES.map((m, i) => {
        const r = 58 + i * 40
        return (
          <g key={m} style={{ color: `var(--${m.toLowerCase()})` }}>
            <circle r={r} stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.5" />
            <g transform={`rotate(${MODE_INFO[m].turn - 40 + i * 25})`}>
              <g className="planet" style={{ animationDuration: `${60 + i * 30}s` }}><circle cx={r} r={13 - i} fill="currentColor" /></g>
            </g>
          </g>
        )
      })}
    </svg>
  )
}

function SignForm({ creating, email, setEmail, switchView }: { creating: boolean; email: string; setEmail: (v: string) => void; switchView: (v: 'sign-in' | 'sign-up' | 'forgot') => void }) {
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [shown, setShown] = useState(false)
  const { busy, error, setError, submit } = useAuthForm()
  const submitForm = (e: React.FormEvent) => {
    e.preventDefault()
    if (creating && password.length < 8) return setError('Use at least 8 characters for your password.')
    void submit(
      () => (creating ? authClient.signUp.email({ name: name.trim() || email.split('@')[0], email: email.trim(), password }) : authClient.signIn.email({ email: email.trim(), password })),
      enterWorkspace
    )
  }
  return (
    <>
      <h1>{creating ? 'Create your account' : 'Sign in'}</h1>
      <p className="muted">{creating ? 'One place for your work, study, projects and everything else.' : 'Pick up where you left off.'}</p>
      <form className="form" onSubmit={submitForm}>
        {creating && <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={100} /></Field>}
        <Field label="Email"><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoCapitalize="none" /></Field>
        <div className="password">
          <Field label="Password" hint={creating ? 'At least 8 characters.' : undefined}>
            <input type={shown ? 'text' : 'password'} required maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={creating ? 'new-password' : 'current-password'} />
          </Field>
          <button type="button" className="text-button" aria-pressed={shown} onClick={() => setShown((s) => !s)}>{shown ? 'Hide' : 'Show'}<span className="visually-hidden"> password</span></button>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <Button type="submit" variant="primary" className="btn-wide" busy={busy}>{creating ? 'Create account' : 'Sign in'}</Button>
      </form>
      <div className="auth-links">
        {!creating && <button type="button" className="text-button" onClick={() => switchView('forgot')}>Forgot your password?</button>}
        <button type="button" className="text-button" onClick={() => switchView(creating ? 'sign-in' : 'sign-up')}>{creating ? 'I already have an account' : 'Create an account'}</button>
      </div>
    </>
  )
}

function ForgotForm({ email, setEmail, back }: { email: string; setEmail: (v: string) => void; back: () => void }) {
  const [sent, setSent] = useState(false)
  const { busy, error, submit } = useAuthForm()
  if (sent) {
    return (
      <>
        <h1>Check your email</h1>
        <p className="muted">If there is an account for {email.trim()}, a link to set a new password is on its way. It works for one hour. Look in your spam folder too.</p>
        <div className="form"><Button className="btn-wide" onClick={back}>Back to sign in</Button></div>
      </>
    )
  }
  return (
    <>
      <h1>Reset your password</h1>
      <p className="muted">Enter your email and we’ll send you a link to choose a new one.</p>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          void submit(() => authClient.requestPasswordReset({ email: email.trim(), redirectTo: `${window.location.origin}/reset-password` }), () => setSent(true))
        }}
      >
        <Field label="Email"><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus /></Field>
        {error && <p className="form-error" role="alert">{error}</p>}
        <Button type="submit" variant="primary" className="btn-wide" busy={busy}>Send link</Button>
      </form>
      <div className="auth-links"><button type="button" className="text-button" onClick={back}>Back to sign in</button></div>
    </>
  )
}

/** Opened from the link in the email. */
export function ResetPasswordScreen({ onDone }: { onDone: () => void }) {
  usePath()
  const [params] = useState(() => new URLSearchParams(window.location.search))
  const token = params.get('token')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [done, setDone] = useState(false)
  const { busy, error, setError, submit } = useAuthForm()
  // The link works once. Keep it out of the address bar and browser history.
  useEffect(() => window.history.replaceState(null, '', '/reset-password'), [])

  if (done) {
    return (
      <AuthFrame>
        <h1>Password changed</h1>
        <p className="muted">Sign in with your new password.</p>
        <div className="form"><Button variant="primary" className="btn-wide" onClick={onDone}>Continue</Button></div>
      </AuthFrame>
    )
  }
  if (!token || params.get('error')) {
    return (
      <AuthFrame>
        <h1>This link no longer works</h1>
        <p className="muted">Links to reset a password work once and expire after an hour. Request a new one from the sign-in screen.</p>
        <div className="form"><Button variant="primary" className="btn-wide" onClick={onDone}>Go to sign in</Button></div>
      </AuthFrame>
    )
  }
  return (
    <AuthFrame>
      <h1>Choose a new password</h1>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          if (password.length < 8) return setError('Use at least 8 characters.')
          if (password !== again) return setError('The two passwords don’t match.')
          void submit(() => authClient.resetPassword({ newPassword: password, token }), async () => {
            // Whoever is signed in here signs in again with the new password.
            await authClient.signOut().catch(() => {})
            setDone(true)
          })
        }}
      >
        <Field label="New password" hint="At least 8 characters."><input type="password" required maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" autoFocus /></Field>
        <Field label="Repeat the new password"><input type="password" required maxLength={128} value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" /></Field>
        {error && <p className="form-error" role="alert">{error}</p>}
        <Button type="submit" variant="primary" className="btn-wide" busy={busy}>Save new password</Button>
      </form>
      <div className="auth-links"><button type="button" className="text-button" onClick={() => { navigate('/', { replace: true }); void checkSession() }}>Cancel</button></div>
    </AuthFrame>
  )
}

/** Appears over the work in progress, which stays as it was. */
export function ExpiredSessionDialog() {
  const { user } = useWorkspace()
  const { expired } = useStore(sessionStore)
  const [password, setPassword] = useState('')
  const { busy, error, submit } = useAuthForm()
  if (!expired) return null
  return (
    <Dialog
      required title="Sign in again" onClose={() => {}}
      description="Your session has ended. Nothing you typed is lost."
      onSubmit={() => void submit(() => authClient.signIn.email({ email: user?.email ?? '', password }), enterWorkspace)}
      footer={<><Button className="push" onClick={() => { void authClient.signOut().catch(() => {}); leaveWorkspace() }}>Use another account</Button><Button type="submit" variant="primary" busy={busy}>Sign in</Button></>}
    >
      <div className="form">
        <Field label="Email"><input type="email" readOnly value={user?.email ?? ''} autoComplete="username" /></Field>
        <Field label="Password"><input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" data-autofocus /></Field>
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
    </Dialog>
  )
}
