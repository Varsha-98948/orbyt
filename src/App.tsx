import { useState, useEffect } from 'react'
import heroImg from './assets/hero.png'
import reactLogo from './assets/react.svg'
import viteLogo from './assets/vite.svg'
import {
  fetchNeonHealth,
  fetchDemoItems,
  addDemoItem,
  deleteDemoItem,
  type NeonHealthResponse,
  type DemoItem,
} from './lib/neon'
import './App.css'

function App() {
  const [health, setHealth] = useState<NeonHealthResponse | null>(null)
  const [loadingHealth, setLoadingHealth] = useState<boolean>(true)
  const [healthError, setHealthError] = useState<string | null>(null)
  const [pingMs, setPingMs] = useState<number | null>(null)

  const [items, setItems] = useState<DemoItem[]>([])
  const [loadingItems, setLoadingItems] = useState<boolean>(true)
  const [newItemTitle, setNewItemTitle] = useState<string>('')
  const [submitting, setSubmitting] = useState<boolean>(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const checkConnection = async () => {
    setLoadingHealth(true)
    setHealthError(null)
    const start = performance.now()
    try {
      const data = await fetchNeonHealth()
      setPingMs(Math.round(performance.now() - start))
      if (data.ok) {
        setHealth(data)
      } else {
        setHealthError(data.error || 'Failed to connect to Neon')
      }
    } catch (err: unknown) {
      setHealthError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoadingHealth(false)
    }
  }

  const loadItems = async () => {
    setLoadingItems(true)
    try {
      const data = await fetchDemoItems()
      setItems(data)
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoadingItems(false)
    }
  }

  useEffect(() => {
    checkConnection()
    loadItems()
  }, [])

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newItemTitle.trim() || submitting) return

    setSubmitting(true)
    setActionError(null)
    try {
      const item = await addDemoItem(newItemTitle.trim())
      setItems((prev) => [item, ...prev])
      setNewItemTitle('')
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  const handleDeleteItem = async (id: number) => {
    try {
      await deleteDemoItem(id)
      setItems((prev) => prev.filter((item) => item.id !== id))
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <>
      <section id="center">
        <div className="hero">
          <img src={heroImg} className="base" width="170" height="179" alt="" />
          <img src={reactLogo} className="framework" alt="React logo" />
          <img src={viteLogo} className="vite" alt="Vite logo" />
        </div>

        <div>
          <h1>Orbyt + Neon</h1>
          <p>
            Vite & React powered by <strong>Neon Lakebase Postgres</strong>
          </p>
        </div>

        {/* Neon Status Badge */}
        <div className="neon-card" id="neon-status-card">
          <div className="card-header">
            <div className="badge-wrapper">
              <span className={`status-indicator ${health?.ok ? 'online' : 'loading'}`} />
              <h3>Neon Postgres Service</h3>
            </div>
            <button
              type="button"
              className="refresh-btn"
              onClick={() => {
                checkConnection()
                loadItems()
              }}
              disabled={loadingHealth}
            >
              {loadingHealth ? 'Checking...' : 'Refresh'}
            </button>
          </div>

          {loadingHealth && !health && (
            <p className="card-subtext">Connecting to Neon database endpoint...</p>
          )}

          {healthError && (
            <div className="error-banner">
              <strong>Connection Error:</strong> {healthError}
            </div>
          )}

          {health?.ok && (
            <div className="neon-details-grid">
              <div className="detail-item">
                <span className="detail-label">Status</span>
                <span className="detail-value status-tag">Connected</span>
              </div>
              <div className="detail-item">
                <span className="detail-label">Branch</span>
                <span className="detail-value code-font">{health.branch || 'production'}</span>
              </div>
              <div className="detail-item">
                <span className="detail-label">Database</span>
                <span className="detail-value code-font">{health.database}</span>
              </div>
              <div className="detail-item">
                <span className="detail-label">Latency</span>
                <span className="detail-value">{pingMs !== null ? `${pingMs}ms` : '—'}</span>
              </div>
              <div className="detail-item full-width">
                <span className="detail-label">Server Version</span>
                <span className="detail-value small-code">{health.version}</span>
              </div>
            </div>
          )}
        </div>

        {/* Live Interactive Database Section */}
        <div className="neon-card interactive-section" id="neon-interactive-card">
          <h3>Live Postgres Operations</h3>
          <p className="card-subtext">
            Test end-to-end database writes & reads on table <code>demo_items</code>
          </p>

          <form onSubmit={handleAddItem} className="add-item-form">
            <input
              type="text"
              value={newItemTitle}
              onChange={(e) => setNewItemTitle(e.target.value)}
              placeholder="Enter an item or record title..."
              disabled={submitting}
              className="neon-input"
            />
            <button type="submit" className="neon-btn" disabled={submitting || !newItemTitle.trim()}>
              {submitting ? 'Writing...' : 'Add to Database'}
            </button>
          </form>

          {actionError && (
            <div className="error-banner">
              <strong>Error:</strong> {actionError}
            </div>
          )}

          <div className="items-container">
            {loadingItems && items.length === 0 ? (
              <p className="empty-state">Loading records from Postgres...</p>
            ) : items.length === 0 ? (
              <p className="empty-state">No records yet. Add one above to test live insertion!</p>
            ) : (
              <ul className="items-list">
                {items.map((item) => (
                  <li key={item.id} className="item-row">
                    <div className="item-info">
                      <span className="item-id">#{item.id}</span>
                      <span className="item-title">{item.title}</span>
                      <span className="item-time">
                        {new Date(item.created_at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="delete-btn"
                      onClick={() => handleDeleteItem(item.id)}
                      title="Delete record"
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      <div className="ticks"></div>

      <section id="next-steps">
        <div id="docs">
          <svg className="icon" role="presentation" aria-hidden="true">
            <use href="/icons.svg#documentation-icon"></use>
          </svg>
          <h2>Neon Resources</h2>
          <p>Managed Lakebase Postgres architecture</p>
          <ul>
            <li>
              <a href="https://neon.com/docs" target="_blank" rel="noreferrer">
                Explore Neon Docs
              </a>
            </li>
            <li>
              <a href="https://neon.com/docs/introduction/branching" target="_blank" rel="noreferrer">
                Branching Guide
              </a>
            </li>
          </ul>
        </div>
        <div id="social">
          <svg className="icon" role="presentation" aria-hidden="true">
            <use href="/icons.svg#social-icon"></use>
          </svg>
          <h2>Frameworks</h2>
          <p>Vite + React + Neon Serverless</p>
          <ul>
            <li>
              <a href="https://vite.dev/" target="_blank" rel="noreferrer">
                <img className="logo" src={viteLogo} alt="" />
                Vite
              </a>
            </li>
            <li>
              <a href="https://react.dev/" target="_blank" rel="noreferrer">
                <img className="button-icon" src={reactLogo} alt="" />
                React 19
              </a>
            </li>
          </ul>
        </div>
      </section>

      <div className="ticks"></div>
      <section id="spacer"></section>
    </>
  )
}

export default App
