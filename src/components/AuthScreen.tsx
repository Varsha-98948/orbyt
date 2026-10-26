import { useState } from 'react'
import { authClient } from '../lib/auth'

interface AuthScreenProps {
  onSuccess: (token?: string) => void
}

export function AuthScreen({ onSuccess }: AuthScreenProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setLoading(true)

    try {
      if (mode === 'signup') {
        if (!name.trim()) {
          setError('Please enter your name.')
          setLoading(false)
          return
        }
        if (password.length < 8) {
          setError('Password must be at least 8 characters long.')
          setLoading(false)
          return
        }

        const res = await authClient.signUp.email({
          email: email.trim(),
          password,
          name: name.trim(),
        })

        if (res.error) {
          setError(res.error.message || 'Failed to create account. Please try again.')
          setLoading(false)
          return
        }

        const sessionRes = await authClient.getSession()
        const token = sessionRes?.data?.session?.token || (await authClient.token())?.data?.token
        onSuccess(token)
      } else {
        const res = await authClient.signIn.email({
          email: email.trim(),
          password,
        })

        if (res.error) {
          setError(res.error.message || 'Invalid email or password.')
          setLoading(false)
          return
        }

        const sessionRes = await authClient.getSession()
        const token = sessionRes?.data?.session?.token || (await authClient.token())?.data?.token
        onSuccess(token)
      }
    } catch (err: unknown) {
      console.error('Auth error:', err)
      setError(err instanceof Error ? err.message : 'Authentication failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="auth-wrapper">
      <div className="auth-card">
        <div className="auth-brand">
          <div className="auth-logo-orbit">
            <span className="auth-planet" />
          </div>
          <h1>Orbyt</h1>
          <p className="auth-subtitle">Personal Knowledge & Action Environment</p>
        </div>

        <div className="auth-tabs">
          <button
            type="button"
            className={`auth-tab ${mode === 'signin' ? 'active' : ''}`}
            onClick={() => {
              setMode('signin')
              setError(null)
            }}
          >
            Sign In
          </button>
          <button
            type="button"
            className={`auth-tab ${mode === 'signup' ? 'active' : ''}`}
            onClick={() => {
              setMode('signup')
              setError(null)
            }}
          >
            Create Account
          </button>
        </div>

        {error && (
          <div className="auth-error-banner" role="alert">
            <span className="error-icon">⚠️</span>
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="auth-form">
          {mode === 'signup' && (
            <div className="form-group">
              <label htmlFor="auth-name">Full Name</label>
              <input
                id="auth-name"
                type="text"
                placeholder="Jane Doe"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                disabled={loading}
                className="auth-input"
              />
            </div>
          )}

          <div className="form-group">
            <label htmlFor="auth-email">Email Address</label>
            <input
              id="auth-email"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              disabled={loading}
              className="auth-input"
            />
          </div>

          <div className="form-group">
            <label htmlFor="auth-password">Password</label>
            <input
              id="auth-password"
              type="password"
              placeholder={mode === 'signup' ? 'Min 8 characters' : 'Enter your password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              disabled={loading}
              className="auth-input"
            />
          </div>

          <button type="submit" className="auth-submit-btn" disabled={loading}>
            {loading ? (
              <span className="btn-spinner-text">
                <span className="inline-spinner" />
                {mode === 'signup' ? 'Creating workspace...' : 'Authenticating...'}
              </span>
            ) : mode === 'signup' ? (
              'Create Private Workspace'
            ) : (
              'Sign In to Orbyt'
            )}
          </button>
        </form>

        <div className="auth-footer-badge">
          <span className="neon-dot" />
          <span>Powered by Neon Managed Better Auth & Lakebase Postgres</span>
        </div>
      </div>
    </div>
  )
}
