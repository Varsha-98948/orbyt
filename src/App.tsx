import { useState, useEffect, useCallback } from 'react'
import { authClient } from './lib/auth'
import { AuthScreen } from './components/AuthScreen'
import {
  fetchUserWorkspace,
  fetchWorkspacePages,
  createWorkspacePage,
  deleteWorkspacePage,
  type UserProfile,
  type Workspace,
  type WorkspacePage,
  type OrbytMode,
} from './lib/api'
import './App.css'

type NavSection = 'home' | 'pages' | 'automations' | 'settings'

const MODES: { id: OrbytMode; label: string; icon: string; description: string; color: string }[] = [
  { id: 'Personal', label: 'Personal', icon: '🪐', description: 'Personal reflections, ideas & daily notes', color: '#8b5cf6' },
  { id: 'Study', label: 'Study', icon: '📚', description: 'Research, literature notes & knowledge base', color: '#3b82f6' },
  { id: 'Build', label: 'Build', icon: '🛠️', description: 'Systems architecture, design & project planning', color: '#00e599' },
  { id: 'Focus', label: 'Focus', icon: '🎯', description: 'Deep work sessions, milestones & priority execution', color: '#f59e0b' },
]

export default function App() {
  const [sessionLoading, setSessionLoading] = useState(true)
  const [sessionToken, setSessionToken] = useState<string | null>(null)
  const [user, setUser] = useState<UserProfile | null>(null)
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  const [activeMode, setActiveMode] = useState<OrbytMode>('Personal')
  const [activeSection, setActiveSection] = useState<NavSection>('home')

  // Pages state
  const [pages, setPages] = useState<WorkspacePage[]>([])
  const [loadingPages, setLoadingPages] = useState(false)
  const [selectedPage, setSelectedPage] = useState<WorkspacePage | null>(null)
  const [newPageTitle, setNewPageTitle] = useState('')
  const [newPageContent, setNewPageContent] = useState('')
  const [showNewPageModal, setShowNewPageModal] = useState(false)
  const [creatingPage, setCreatingPage] = useState(false)
  const [pageError, setPageError] = useState<string | null>(null)
  const [signingOut, setSigningOut] = useState(false)

  // Initialize and verify session on load
  const loadSession = useCallback(async (tokenOverride?: string) => {
    setSessionLoading(true)
    try {
      const sessionRes = await authClient.getSession()
      if (sessionRes?.data?.user) {
        let token = tokenOverride
        if (!token) {
          token = sessionRes?.data?.session?.token || (await authClient.token())?.data?.token
        }

        setSessionToken(token || null)
        setUser({
          id: sessionRes.data.user.id,
          email: sessionRes.data.user.email,
          name: sessionRes.data.user.name || sessionRes.data.user.email.split('@')[0],
        })

        // Fetch or auto-initialize workspace
        const wsRes = await fetchUserWorkspace(token)
        if (wsRes.ok && wsRes.workspace) {
          setWorkspace(wsRes.workspace)
        }
      } else {
        setUser(null)
        setWorkspace(null)
        setSessionToken(null)
      }
    } catch (err) {
      console.error('Session load error:', err)
      setUser(null)
    } finally {
      setSessionLoading(false)
    }
  }, [])

  useEffect(() => {
    loadSession()
  }, [loadSession])

  // Load pages when workspace or active mode changes
  const loadPages = useCallback(async () => {
    if (!user) return
    setLoadingPages(true)
    try {
      const data = await fetchWorkspacePages(undefined, sessionToken || undefined)
      setPages(data)
    } catch (err) {
      console.error('Failed to load pages:', err)
    } finally {
      setLoadingPages(false)
    }
  }, [user, sessionToken])

  useEffect(() => {
    if (user) {
      loadPages()
    }
  }, [user, loadPages])

  const handleSignOut = async () => {
    setSigningOut(true)
    try {
      await authClient.signOut()
      setUser(null)
      setWorkspace(null)
      setSessionToken(null)
      setPages([])
      setSelectedPage(null)
    } catch (err) {
      console.error('Sign out error:', err)
    } finally {
      setSigningOut(false)
    }
  }

  const handleCreatePage = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newPageTitle.trim() || creatingPage) return

    setCreatingPage(true)
    setPageError(null)

    const modeConfig = MODES.find((m) => m.id === activeMode)
    const icon = modeConfig ? modeConfig.icon : '📄'

    try {
      const newPage = await createWorkspacePage(
        {
          title: newPageTitle.trim(),
          content: newPageContent.trim(),
          icon,
          mode: activeMode,
        },
        sessionToken || undefined
      )
      setPages((prev) => [newPage, ...prev])
      setNewPageTitle('')
      setNewPageContent('')
      setShowNewPageModal(false)
      setSelectedPage(newPage)
    } catch (err: unknown) {
      setPageError(err instanceof Error ? err.message : 'Failed to create page')
    } finally {
      setCreatingPage(false)
    }
  }

  const handleDeletePage = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation()
    try {
      await deleteWorkspacePage(id, sessionToken || undefined)
      setPages((prev) => prev.filter((p) => p.id !== id))
      if (selectedPage?.id === id) {
        setSelectedPage(null)
      }
    } catch (err) {
      console.error('Failed to delete page:', err)
    }
  }

  if (sessionLoading) {
    return (
      <div className="loading-screen">
        <div className="auth-logo-orbit">
          <span className="auth-planet" />
        </div>
        <p>Connecting to Orbyt & Neon Auth...</p>
      </div>
    )
  }

  // If unauthenticated, show the real Auth Screen
  if (!user) {
    return (
      <AuthScreen
        onSuccess={(token) => {
          loadSession(token)
        }}
      />
    )
  }

  const filteredPages = pages.filter((p) => p.mode === activeMode)
  const currentModeInfo = MODES.find((m) => m.id === activeMode)!

  return (
    <div className="orbyt-shell">
      {/* Top Header */}
      <header className="orbyt-header">
        <div className="header-left">
          <div className="orbyt-brand">
            <div className="mini-orbit">
              <span className="mini-planet" />
            </div>
            <span className="brand-name">Orbyt</span>
            <span className="phase-pill">Phase 1</span>
          </div>

          <div className="workspace-badge" title="Persistent user workspace in Neon Postgres">
            <span className="ws-dot" />
            <span className="ws-name">{workspace?.name || 'Personal Workspace'}</span>
          </div>
        </div>

        {/* Mode Selector */}
        <div className="mode-selector-bar">
          {MODES.map((mode) => (
            <button
              key={mode.id}
              type="button"
              className={`mode-btn ${activeMode === mode.id ? 'active' : ''}`}
              style={{
                borderColor: activeMode === mode.id ? mode.color : 'transparent',
              }}
              onClick={() => setActiveMode(mode.id)}
              title={mode.description}
            >
              <span className="mode-icon">{mode.icon}</span>
              <span className="mode-label">{mode.label}</span>
            </button>
          ))}
        </div>

        <div className="header-right">
          <button
            type="button"
            className="quick-add-btn"
            onClick={() => setShowNewPageModal(true)}
          >
            + New Page
          </button>
          <div className="user-profile-menu">
            <span className="user-avatar">{user.name.charAt(0).toUpperCase()}</span>
          </div>
        </div>
      </header>

      {/* Main Body */}
      <div className="orbyt-body">
        {/* Sidebar Navigation */}
        <aside className="orbyt-sidebar">
          <nav className="sidebar-nav">
            <button
              type="button"
              className={`nav-item ${activeSection === 'home' ? 'active' : ''}`}
              onClick={() => {
                setActiveSection('home')
                setSelectedPage(null)
              }}
            >
              <span className="nav-icon">🪐</span>
              <span>Home</span>
            </button>
            <button
              type="button"
              className={`nav-item ${activeSection === 'pages' ? 'active' : ''}`}
              onClick={() => {
                setActiveSection('pages')
                setSelectedPage(null)
              }}
            >
              <span className="nav-icon">📄</span>
              <span>Pages</span>
              <span className="nav-count">{pages.length}</span>
            </button>
            <button
              type="button"
              className={`nav-item ${activeSection === 'automations' ? 'active' : ''}`}
              onClick={() => {
                setActiveSection('automations')
                setSelectedPage(null)
              }}
            >
              <span className="nav-icon">⚡</span>
              <span>Automations</span>
              <span className="badge-soon">Phase 2</span>
            </button>
            <button
              type="button"
              className={`nav-item ${activeSection === 'settings' ? 'active' : ''}`}
              onClick={() => {
                setActiveSection('settings')
                setSelectedPage(null)
              }}
            >
              <span className="nav-icon">⚙️</span>
              <span>Settings</span>
            </button>
          </nav>

          <div className="sidebar-footer">
            <div className="user-account-chip">
              <span className="chip-avatar">{user.name.charAt(0).toUpperCase()}</span>
              <div className="chip-info">
                <span className="chip-name">{user.name}</span>
                <span className="chip-email">{user.email}</span>
              </div>
            </div>
            <button
              type="button"
              className="signout-btn"
              onClick={handleSignOut}
              disabled={signingOut}
            >
              {signingOut ? 'Signing out...' : 'Sign Out'}
            </button>
          </div>
        </aside>

        {/* Content Area */}
        <main className="orbyt-content">
          {/* HOME SECTION */}
          {activeSection === 'home' && !selectedPage && (
            <div className="home-dashboard">
              <div className="welcome-banner">
                <div className="welcome-text">
                  <h1>Welcome to Orbyt, {user.name} 👋</h1>
                  <p>
                    Your private, persistent workspace is online. You are currently in{' '}
                    <strong style={{ color: currentModeInfo.color }}>
                      {currentModeInfo.icon} {currentModeInfo.label} Mode
                    </strong>
                    .
                  </p>
                </div>
                <button
                  type="button"
                  className="welcome-action-btn"
                  onClick={() => setShowNewPageModal(true)}
                >
                  Create {currentModeInfo.label} Page
                </button>
              </div>

              {/* Mode Overview Card */}
              <div className="mode-banner-card" style={{ borderLeftColor: currentModeInfo.color }}>
                <div className="mode-banner-header">
                  <span className="mode-large-icon">{currentModeInfo.icon}</span>
                  <div>
                    <h3>{currentModeInfo.label} Mode Context</h3>
                    <p>{currentModeInfo.description}</p>
                  </div>
                </div>
              </div>

              {/* Stats Grid */}
              <div className="stats-grid">
                <div className="stat-card">
                  <span className="stat-label">Total Private Pages</span>
                  <span className="stat-value">{pages.length}</span>
                  <span className="stat-subtext">Stored in Neon Postgres</span>
                </div>
                <div className="stat-card">
                  <span className="stat-label">Active Mode Pages</span>
                  <span className="stat-value">{filteredPages.length}</span>
                  <span className="stat-subtext">Tagged as {currentModeInfo.label}</span>
                </div>
                <div className="stat-card">
                  <span className="stat-label">Workspace Isolation</span>
                  <span className="stat-value status-online">Enforced</span>
                  <span className="stat-subtext">User ID session verification</span>
                </div>
              </div>

              {/* Recent Pages */}
              <div className="recent-pages-section">
                <div className="section-header">
                  <h2>Recent Pages ({currentModeInfo.label} Mode)</h2>
                  <button
                    type="button"
                    className="view-all-link"
                    onClick={() => setActiveSection('pages')}
                  >
                    View All Pages →
                  </button>
                </div>

                {loadingPages ? (
                  <p className="loading-state">Loading private pages from Neon...</p>
                ) : filteredPages.length === 0 ? (
                  <div className="empty-pages-card">
                    <span className="empty-icon">{currentModeInfo.icon}</span>
                    <h3>No pages yet in {currentModeInfo.label} Mode</h3>
                    <p>Start your thinking by creating a page in this mode.</p>
                    <button
                      type="button"
                      className="primary-btn"
                      onClick={() => setShowNewPageModal(true)}
                    >
                      + Create First Page
                    </button>
                  </div>
                ) : (
                  <div className="pages-grid">
                    {filteredPages.slice(0, 6).map((page) => (
                      <div
                        key={page.id}
                        className="page-card"
                        onClick={() => setSelectedPage(page)}
                      >
                        <div className="page-card-header">
                          <span className="page-icon">{page.icon}</span>
                          <span className="page-mode-tag">{page.mode}</span>
                        </div>
                        <h4 className="page-title">{page.title}</h4>
                        <p className="page-snippet">
                          {page.content ? page.content.slice(0, 100) : 'Empty document...'}
                        </p>
                        <div className="page-card-footer">
                          <span className="page-date">
                            {new Date(page.updated_at).toLocaleDateString()}
                          </span>
                          <button
                            type="button"
                            className="card-delete-btn"
                            onClick={(e) => handleDeletePage(page.id, e)}
                            title="Delete page"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* PAGES SECTION */}
          {activeSection === 'pages' && !selectedPage && (
            <div className="pages-section-view">
              <div className="section-header">
                <div>
                  <h1>Workspace Pages</h1>
                  <p className="section-subtext">
                    All private pages in <strong>{workspace?.name}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => setShowNewPageModal(true)}
                >
                  + Add Page
                </button>
              </div>

              {/* Mode filter pills */}
              <div className="mode-filter-pills">
                <button
                  type="button"
                  className={`pill-btn ${activeMode === 'Personal' ? 'active' : ''}`}
                  onClick={() => setActiveMode('Personal')}
                >
                  🪐 Personal ({pages.filter((p) => p.mode === 'Personal').length})
                </button>
                <button
                  type="button"
                  className={`pill-btn ${activeMode === 'Study' ? 'active' : ''}`}
                  onClick={() => setActiveMode('Study')}
                >
                  📚 Study ({pages.filter((p) => p.mode === 'Study').length})
                </button>
                <button
                  type="button"
                  className={`pill-btn ${activeMode === 'Build' ? 'active' : ''}`}
                  onClick={() => setActiveMode('Build')}
                >
                  🛠️ Build ({pages.filter((p) => p.mode === 'Build').length})
                </button>
                <button
                  type="button"
                  className={`pill-btn ${activeMode === 'Focus' ? 'active' : ''}`}
                  onClick={() => setActiveMode('Focus')}
                >
                  🎯 Focus ({pages.filter((p) => p.mode === 'Focus').length})
                </button>
              </div>

              {filteredPages.length === 0 ? (
                <div className="empty-pages-card">
                  <span className="empty-icon">{currentModeInfo.icon}</span>
                  <h3>No {currentModeInfo.label} pages found</h3>
                  <p>Click below to create a page for this mode.</p>
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={() => setShowNewPageModal(true)}
                  >
                    + Create {currentModeInfo.label} Page
                  </button>
                </div>
              ) : (
                <div className="pages-list">
                  {filteredPages.map((page) => (
                    <div
                      key={page.id}
                      className="page-row"
                      onClick={() => setSelectedPage(page)}
                    >
                      <div className="page-row-left">
                        <span className="row-icon">{page.icon}</span>
                        <div>
                          <div className="row-title">{page.title}</div>
                          <div className="row-preview">
                            {page.content ? page.content.slice(0, 80) : 'No content'}
                          </div>
                        </div>
                      </div>
                      <div className="page-row-right">
                        <span className="row-mode-badge">{page.mode}</span>
                        <span className="row-date">
                          {new Date(page.updated_at).toLocaleDateString()}
                        </span>
                        <button
                          type="button"
                          className="row-delete-btn"
                          onClick={(e) => handleDeletePage(page.id, e)}
                          title="Delete"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* PAGE DETAIL / VIEWER */}
          {selectedPage && (
            <div className="page-detail-view">
              <div className="detail-toolbar">
                <button
                  type="button"
                  className="back-btn"
                  onClick={() => setSelectedPage(null)}
                >
                  ← Back to {activeSection === 'pages' ? 'Pages' : 'Home'}
                </button>
                <div className="detail-meta">
                  <span className="detail-mode-badge">{selectedPage.mode}</span>
                  <button
                    type="button"
                    className="detail-delete-btn"
                    onClick={() => handleDeletePage(selectedPage.id)}
                  >
                    Delete Page
                  </button>
                </div>
              </div>

              <div className="page-content-card">
                <div className="page-title-header">
                  <span className="page-hero-icon">{selectedPage.icon}</span>
                  <h1>{selectedPage.title}</h1>
                </div>
                <div className="page-meta-bar">
                  <span>Created: {new Date(selectedPage.created_at).toLocaleString()}</span>
                  <span>•</span>
                  <span>Last Updated: {new Date(selectedPage.updated_at).toLocaleString()}</span>
                </div>
                <div className="page-body-content">
                  {selectedPage.content ? (
                    <p className="page-text-paragraph">{selectedPage.content}</p>
                  ) : (
                    <p className="empty-content-text">
                      This page is currently empty. Phase 2 will introduce the full collaborative rich text editor.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* AUTOMATIONS (PHASE 2 PLACEHOLDER) */}
          {activeSection === 'automations' && (
            <div className="placeholder-view">
              <div className="placeholder-card">
                <div className="placeholder-icon">⚡</div>
                <h2>Orbyt Automations (Phase 2)</h2>
                <p className="placeholder-description">
                  Workflow automations, background triggers, and scheduled jobs are arriving in Phase 2.
                  Your private workspace database and Neon primitives are configured to support these capabilities:
                </p>

                <div className="feature-preview-grid">
                  <div className="preview-item">
                    <h4>⏱️ Scheduled Triggers</h4>
                    <p>Cron-based triggers running serverless Neon functions close to your data.</p>
                  </div>
                  <div className="preview-item">
                    <h4>📦 Object Storage Webhooks</h4>
                    <p>Automated events dispatched on file upload or storage state changes.</p>
                  </div>
                  <div className="preview-item">
                    <h4>🤖 Agentic Workflows</h4>
                    <p>Integrated LLM gateway routing and background task automation.</p>
                  </div>
                </div>

                <div className="placeholder-status-badge">
                  <span>Workspace Status: Private & Ready</span>
                </div>
              </div>
            </div>
          )}

          {/* SETTINGS SECTION */}
          {activeSection === 'settings' && (
            <div className="settings-view">
              <h1>Settings & Account</h1>
              <p className="section-subtext">Manage your workspace and authentication</p>

              <div className="settings-grid">
                {/* User Account Info */}
                <div className="settings-card">
                  <h3>Account Profile</h3>
                  <div className="setting-row">
                    <span className="setting-label">Name</span>
                    <span className="setting-value">{user.name}</span>
                  </div>
                  <div className="setting-row">
                    <span className="setting-label">Email</span>
                    <span className="setting-value">{user.email}</span>
                  </div>
                  <div className="setting-row">
                    <span className="setting-label">User ID</span>
                    <span className="setting-value code-font">{user.id}</span>
                  </div>
                  <div className="setting-row">
                    <span className="setting-label">Auth Provider</span>
                    <span className="setting-value status-online">Neon Managed Better Auth</span>
                  </div>
                  <div className="setting-actions">
                    <button
                      type="button"
                      className="danger-btn"
                      onClick={handleSignOut}
                      disabled={signingOut}
                    >
                      {signingOut ? 'Signing out...' : 'Sign Out of Orbyt'}
                    </button>
                  </div>
                </div>

                {/* Workspace Info */}
                <div className="settings-card">
                  <h3>Workspace Details</h3>
                  <div className="setting-row">
                    <span className="setting-label">Workspace Name</span>
                    <span className="setting-value">{workspace?.name || 'Personal Workspace'}</span>
                  </div>
                  <div className="setting-row">
                    <span className="setting-label">Workspace ID</span>
                    <span className="setting-value code-font">{workspace?.id || '—'}</span>
                  </div>
                  <div className="setting-row">
                    <span className="setting-label">Created At</span>
                    <span className="setting-value">
                      {workspace?.created_at ? new Date(workspace.created_at).toLocaleDateString() : '—'}
                    </span>
                  </div>
                  <div className="setting-row">
                    <span className="setting-label">Database Branch</span>
                    <span className="setting-value code-font">production</span>
                  </div>
                  <div className="setting-row">
                    <span className="setting-label">Access Policy</span>
                    <span className="setting-value status-online">Strict Private User Ownership</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* CREATE NEW PAGE MODAL */}
      {showNewPageModal && (
        <div className="modal-backdrop" onClick={() => setShowNewPageModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Create Page in {activeMode} Mode</h3>
              <button
                type="button"
                className="modal-close"
                onClick={() => setShowNewPageModal(false)}
              >
                ✕
              </button>
            </div>

            {pageError && <div className="modal-error">{pageError}</div>}

            <form onSubmit={handleCreatePage} className="modal-form">
              <div className="form-group">
                <label htmlFor="page-title">Page Title</label>
                <input
                  id="page-title"
                  type="text"
                  placeholder="e.g., Weekly Sprint Goals, Research Notes..."
                  value={newPageTitle}
                  onChange={(e) => setNewPageTitle(e.target.value)}
                  required
                  autoFocus
                  className="modal-input"
                />
              </div>

              <div className="form-group">
                <label htmlFor="page-content">Initial Notes (Optional)</label>
                <textarea
                  id="page-content"
                  rows={4}
                  placeholder="Jot down preliminary thoughts or outline..."
                  value={newPageContent}
                  onChange={(e) => setNewPageContent(e.target.value)}
                  className="modal-textarea"
                />
              </div>

              <div className="form-group">
                <label>Mode</label>
                <div className="modal-mode-select">
                  {MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={`modal-mode-pill ${activeMode === m.id ? 'active' : ''}`}
                      onClick={() => setActiveMode(m.id)}
                    >
                      {m.icon} {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="modal-actions">
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => setShowNewPageModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="primary-btn"
                  disabled={creatingPage || !newPageTitle.trim()}
                >
                  {creatingPage ? 'Creating...' : 'Save Page'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
