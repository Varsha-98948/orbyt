import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { authClient } from './lib/auth'
import { AuthScreen } from './components/AuthScreen'
import { BlockEditor } from './components/BlockEditor'
import { ResourceLinks } from './components/ResourceLinks'
import { PageTreeView } from './components/PageTreeView'
import { DashboardBuilder } from './components/widgets/DashboardBuilder'
import { SidebarCustomizerModal } from './components/widgets/SidebarCustomizerModal'
import {
  fetchUserWorkspace,
  fetchWorkspacePages,
  createWorkspacePage,
  updateWorkspacePage,
  deleteWorkspacePage,
  getDescendantIds,
  fetchInterfaceSettings,
  saveInterfaceSettings,
  resetInterfaceSettings,
  togglePagePinned,
  fetchWorkspaceTasks,
  toggleWorkspaceTask,
  fetchWorkspaceDeadlines,
  createWorkspaceDeadline,
  updateWorkspaceDeadline,
  deleteWorkspaceDeadline,
  type UserProfile,
  type Workspace,
  type WorkspacePage,
  type OrbytMode,
  type InterfaceSettings,
  type DashboardLayout,
  type SidebarPreferences,
  type WorkspaceTask,
  type WorkspaceDeadline,
} from './lib/api'
import './App.css'

type NavSection = 'home' | 'pages' | 'automations' | 'settings'

const MODES: { id: OrbytMode; label: string; icon: string; description: string; color: string }[] = [
  { id: 'Personal', label: 'Personal', icon: '🪐', description: 'Personal reflections, ideas & daily notes', color: '#8b5cf6' },
  { id: 'Study', label: 'Study', icon: '📚', description: 'Research, literature notes & knowledge base', color: '#3b82f6' },
  { id: 'Build', label: 'Build', icon: '🛠️', description: 'Systems architecture, design & project planning', color: '#00e599' },
  { id: 'Focus', label: 'Focus', icon: '🎯', description: 'Deep work sessions, milestones & priority execution', color: '#f59e0b' },
]

const AVAILABLE_ICONS = ['📄', '🪐', '🛠️', '🎯', '📚', '💡', '⚡', '📝', '🚀', '🧪', '🔖', '🗂️']

const DEFAULT_SIDEBAR_SECTIONS = [
  { id: 'nav_home', label: 'Home', visible: true, locked: true },
  { id: 'nav_pages', label: 'Pages Explorer', visible: true },
  { id: 'quick_pinned', label: 'Pinned Shortcuts', visible: true },
  { id: 'pages_tree', label: 'Workspace Pages Tree', visible: true },
  { id: 'nav_automations', label: 'Automations', visible: true },
  { id: 'nav_settings', label: 'Settings', visible: true },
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
  const [expandedPageIds, setExpandedPageIds] = useState<Set<string>>(new Set())

  // Phase 3: Interface builder state
  const [interfaceSettings, setInterfaceSettings] = useState<InterfaceSettings | null>(null)
  const [layoutSaveStatus, setLayoutSaveStatus] = useState<'saved' | 'saving' | 'error' | 'idle'>('idle')
  const [tasks, setTasks] = useState<WorkspaceTask[]>([])
  const [deadlines, setDeadlines] = useState<WorkspaceDeadline[]>([])
  const [showSidebarCustomizer, setShowSidebarCustomizer] = useState(false)
  const layoutSaveDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Create page modal state
  const [newPageTitle, setNewPageTitle] = useState('')
  const [newPageParentId, setNewPageParentId] = useState<string | null>(null)
  const [showNewPageModal, setShowNewPageModal] = useState(false)
  const [creatingPage, setCreatingPage] = useState(false)
  const [pageError, setPageError] = useState<string | null>(null)
  const [signingOut, setSigningOut] = useState(false)

  // Page title inline editing state
  const [pageTitleDraft, setPageTitleDraft] = useState('')
  const titleDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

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

        // Fetch workspace
        const wsRes = await fetchUserWorkspace(token)
        if (wsRes.ok && wsRes.workspace) {
          setWorkspace(wsRes.workspace)
        }

        // Fetch interface settings, tasks, and deadlines
        try {
          const ifSettings = await fetchInterfaceSettings(token)
          setInterfaceSettings(ifSettings)
        } catch (e) {
          console.warn('Interface settings load fallback:', e)
        }

        try {
          const loadedTasks = await fetchWorkspaceTasks(token)
          setTasks(loadedTasks)
        } catch (e) {
          console.warn('Tasks load fallback:', e)
        }

        try {
          const loadedDeadlines = await fetchWorkspaceDeadlines(token)
          setDeadlines(loadedDeadlines)
        } catch (e) {
          console.warn('Deadlines load fallback:', e)
        }
      } else {
        setUser(null)
        setWorkspace(null)
        setSessionToken(null)
        setInterfaceSettings(null)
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

  // Load pages
  const loadPages = useCallback(async () => {
    if (!user) return
    setLoadingPages(true)
    try {
      const data = await fetchWorkspacePages(undefined, sessionToken || undefined)
      setPages(data)
      const parentIds = new Set<string>()
      for (const p of data) {
        if (p.parent_page_id) {
          parentIds.add(p.parent_page_id)
        }
      }
      setExpandedPageIds(parentIds)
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

  // Sync title draft when selected page changes
  useEffect(() => {
    if (selectedPage) {
      setPageTitleDraft(selectedPage.title)
    }
  }, [selectedPage])

  const handleSignOut = async () => {
    setSigningOut(true)
    try {
      await authClient.signOut()
      setUser(null)
      setWorkspace(null)
      setSessionToken(null)
      setPages([])
      setSelectedPage(null)
      setInterfaceSettings(null)
      setTasks([])
      setDeadlines([])
    } catch (err) {
      console.error('Sign out error:', err)
    } finally {
      setSigningOut(false)
    }
  }

  // Toggle tree node expansion
  const toggleExpand = (pageId: string) => {
    setExpandedPageIds((prev) => {
      const next = new Set(prev)
      if (next.has(pageId)) {
        next.delete(pageId)
      } else {
        next.add(pageId)
      }
      return next
    })
  }

  // Open modal for sub-page
  const handleOpenAddSubPage = (parentPage: WorkspacePage, e?: React.MouseEvent) => {
    if (e) e.stopPropagation()
    setNewPageParentId(parentPage.id)
    setActiveMode(parentPage.mode)
    setNewPageTitle('')
    setPageError(null)
    setShowNewPageModal(true)
  }

  // Create page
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
          icon,
          mode: activeMode,
          parent_page_id: newPageParentId,
        },
        sessionToken || undefined
      )
      setPages((prev) => [...prev, newPage])
      if (newPageParentId) {
        setExpandedPageIds((prev) => new Set(prev).add(newPageParentId))
      }
      setNewPageTitle('')
      setNewPageParentId(null)
      setShowNewPageModal(false)
      setSelectedPage(newPage)
    } catch (err: unknown) {
      setPageError(err instanceof Error ? err.message : 'Failed to create page')
    } finally {
      setCreatingPage(false)
    }
  }

  // Safe recursive deletion of page and descendants
  const handleDeletePage = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation()
    const targetPage = pages.find((p) => p.id === id)
    const promptMsg = targetPage
      ? `Delete "${targetPage.title}" and any nested child pages? This cannot be undone.`
      : 'Delete this page?'

    if (!window.confirm(promptMsg)) {
      return
    }

    try {
      await deleteWorkspacePage(id, sessionToken || undefined)

      const descendantIds = getDescendantIds(id, pages)
      const allDeletedIds = new Set([id, ...descendantIds])

      setPages((prev) => prev.filter((p) => !allDeletedIds.has(p.id)))

      if (selectedPage && allDeletedIds.has(selectedPage.id)) {
        setSelectedPage(null)
      }
    } catch (err) {
      console.error('Failed to delete page:', err)
    }
  }

  // Rename page (autosaved on change)
  const handlePageTitleChange = (newTitle: string) => {
    setPageTitleDraft(newTitle)
    if (!selectedPage) return

    const updatedPage = { ...selectedPage, title: newTitle }
    setSelectedPage(updatedPage)
    setPages((prev) => prev.map((p) => (p.id === selectedPage.id ? { ...p, title: newTitle } : p)))

    if (titleDebounceRef.current) clearTimeout(titleDebounceRef.current)
    titleDebounceRef.current = setTimeout(async () => {
      try {
        await updateWorkspacePage(
          selectedPage.id,
          { title: newTitle.trim() || 'Untitled Page' },
          sessionToken || undefined
        )
      } catch (err) {
        console.error('Failed to sync page title:', err)
      }
    }, 600)
  }

  // Change page parent (with cycle prevention)
  const handlePageParentChange = async (targetParentId: string | null) => {
    if (!selectedPage) return
    if (targetParentId === selectedPage.id) return

    try {
      const updated = await updateWorkspacePage(
        selectedPage.id,
        { parent_page_id: targetParentId },
        sessionToken || undefined
      )
      setSelectedPage(updated)
      setPages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
      if (targetParentId) {
        setExpandedPageIds((prev) => new Set(prev).add(targetParentId))
      }
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to update parent page')
    }
  }

  // Change page icon
  const handlePageIconChange = async (icon: string) => {
    if (!selectedPage) return
    try {
      const updated = await updateWorkspacePage(
        selectedPage.id,
        { icon },
        sessionToken || undefined
      )
      setSelectedPage(updated)
      setPages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
    } catch (err: unknown) {
      console.error('Failed to update page icon:', err)
    }
  }

  // Change page mode
  const handlePageModeChange = async (mode: OrbytMode) => {
    if (!selectedPage) return
    try {
      const updated = await updateWorkspacePage(
        selectedPage.id,
        { mode },
        sessionToken || undefined
      )
      setSelectedPage(updated)
      setPages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
    } catch (err: unknown) {
      console.error('Failed to update page mode:', err)
    }
  }

  // Phase 3: Toggle page pin status
  const handleTogglePin = async (pageId: string, currentPinned?: boolean) => {
    try {
      const updated = await togglePagePinned(pageId, !currentPinned, sessionToken || undefined)
      setPages((prev) => prev.map((p) => (p.id === pageId ? { ...p, pinned: updated.pinned } : p)))
      if (selectedPage?.id === pageId) {
        setSelectedPage((prev) => (prev ? { ...prev, pinned: updated.pinned } : prev))
      }
    } catch (err) {
      console.error('Failed to toggle pinned status:', err)
    }
  }

  // Phase 3: Dashboard Layout Customization & Persistence
  const handleUpdateDashboardLayout = (newLayout: DashboardLayout) => {
    if (!interfaceSettings) return
    const updatedSettings: InterfaceSettings = {
      ...interfaceSettings,
      dashboard_layout: newLayout,
    }
    setInterfaceSettings(updatedSettings)
    setLayoutSaveStatus('saving')

    if (layoutSaveDebounceRef.current) clearTimeout(layoutSaveDebounceRef.current)
    layoutSaveDebounceRef.current = setTimeout(async () => {
      try {
        await saveInterfaceSettings(
          { dashboard_layout: newLayout },
          sessionToken || undefined
        )
        setLayoutSaveStatus('saved')
      } catch (err) {
        console.error('Failed to save dashboard layout:', err)
        setLayoutSaveStatus('error')
      }
    }, 700)
  }

  // Phase 3: Reset Dashboard Layout
  const handleResetDashboardLayout = async () => {
    try {
      setLayoutSaveStatus('saving')
      const reset = await resetInterfaceSettings(sessionToken || undefined)
      setInterfaceSettings(reset)
      setLayoutSaveStatus('saved')
    } catch (err) {
      console.error('Failed to reset dashboard layout:', err)
      setLayoutSaveStatus('error')
    }
  }

  // Phase 3: Sidebar Preferences Customization & Persistence
  const handleUpdateSidebarPreferences = (newPrefs: SidebarPreferences) => {
    if (!interfaceSettings) return
    const updatedSettings: InterfaceSettings = {
      ...interfaceSettings,
      sidebar_preferences: newPrefs,
    }
    setInterfaceSettings(updatedSettings)

    saveInterfaceSettings(
      { sidebar_preferences: newPrefs },
      sessionToken || undefined
    ).catch((err) => console.error('Failed to save sidebar preferences:', err))
  }

  // Phase 3: Reset Sidebar Preferences
  const handleResetSidebarPreferences = async () => {
    if (!interfaceSettings) return
    const defaultPrefs: SidebarPreferences = {
      sections: DEFAULT_SIDEBAR_SECTIONS,
    }
    handleUpdateSidebarPreferences(defaultPrefs)
  }

  // Phase 3: Tasks Checkbox Toggle
  const handleToggleTask = async (taskId: string, currentChecked: boolean) => {
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId
          ? { ...t, properties: { ...t.properties, checked: !currentChecked } }
          : t
      )
    )
    try {
      await toggleWorkspaceTask(taskId, !currentChecked, sessionToken || undefined)
    } catch (err) {
      console.error('Failed to update task:', err)
      // Rollback on failure
      setTasks((prev) =>
        prev.map((t) =>
          t.id === taskId
            ? { ...t, properties: { ...t.properties, checked: currentChecked } }
            : t
        )
      )
    }
  }

  // Phase 3: Deadlines Handlers
  const handleAddDeadline = async (title: string, dueDate: string, mode: OrbytMode) => {
    try {
      const created = await createWorkspaceDeadline(
        { title, due_date: dueDate, mode },
        sessionToken || undefined
      )
      setDeadlines((prev) => [created, ...prev])
    } catch (err) {
      console.error('Failed to create deadline:', err)
    }
  }

  const handleToggleDeadline = async (deadlineId: string, currentStatus: string) => {
    const nextStatus = currentStatus === 'completed' ? 'pending' : 'completed'
    setDeadlines((prev) =>
      prev.map((d) => (d.id === deadlineId ? { ...d, status: nextStatus } : d))
    )
    try {
      await updateWorkspaceDeadline(
        deadlineId,
        { status: nextStatus },
        sessionToken || undefined
      )
    } catch (err) {
      console.error('Failed to update deadline:', err)
    }
  }

  const handleDeleteDeadline = async (deadlineId: string) => {
    try {
      await deleteWorkspaceDeadline(deadlineId, sessionToken || undefined)
      setDeadlines((prev) => prev.filter((d) => d.id !== deadlineId))
    } catch (err) {
      console.error('Failed to delete deadline:', err)
    }
  }

  // Calculate breadcrumbs for currently selected page
  const breadcrumbTrail = useMemo(() => {
    if (!selectedPage) return []
    const trail: WorkspacePage[] = [selectedPage]
    let current = selectedPage
    const visited = new Set<string>([selectedPage.id])

    while (current.parent_page_id) {
      const parent = pages.find((p) => p.id === current.parent_page_id)
      if (parent && !visited.has(parent.id)) {
        trail.unshift(parent)
        visited.add(parent.id)
        current = parent
      } else {
        break
      }
    }
    return trail
  }, [selectedPage, pages])

  // Candidate parent pages for moving/nesting
  const candidateParents = useMemo(() => {
    if (!selectedPage) return pages
    const disallowed = new Set([selectedPage.id, ...getDescendantIds(selectedPage.id, pages)])
    return pages.filter((p) => !disallowed.has(p.id))
  }, [selectedPage, pages])

  // Mode filtered pages
  const modeFilteredPages = useMemo(() => {
    return pages.filter((p) => p.mode === activeMode)
  }, [pages, activeMode])

  // Pinned pages list
  const pinnedPages = useMemo(() => {
    return pages.filter((p) => p.pinned)
  }, [pages])

  const currentModeInfo = MODES.find((m) => m.id === activeMode) || MODES[0]

  // Resolved sidebar sections based on user preferences
  const sidebarSections = useMemo(() => {
    const configured = interfaceSettings?.sidebar_preferences?.sections
    if (configured && configured.length > 0) {
      return configured
    }
    return DEFAULT_SIDEBAR_SECTIONS
  }, [interfaceSettings])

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

  if (!user) {
    return (
      <AuthScreen
        onSuccess={(token) => {
          loadSession(token)
        }}
      />
    )
  }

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
            <span className="phase-pill">Phase 3: Interface Builder</span>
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
            onClick={() => {
              setNewPageParentId(null)
              setShowNewPageModal(true)
            }}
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
        {/* Dynamic Customizable Sidebar */}
        <aside className="orbyt-sidebar">
          <nav className="sidebar-nav dynamic-sidebar-flow">
            {sidebarSections.map((section) => {
              if (!section.visible) return null

              if (section.id === 'nav_home') {
                return (
                  <button
                    key="nav_home"
                    type="button"
                    className={`nav-item ${activeSection === 'home' && !selectedPage ? 'active' : ''}`}
                    onClick={() => {
                      setActiveSection('home')
                      setSelectedPage(null)
                    }}
                  >
                    <span className="nav-icon">🪐</span>
                    <span>Home</span>
                  </button>
                )
              }

              if (section.id === 'nav_pages') {
                return (
                  <button
                    key="nav_pages"
                    type="button"
                    className={`nav-item ${activeSection === 'pages' && !selectedPage ? 'active' : ''}`}
                    onClick={() => {
                      setActiveSection('pages')
                      setSelectedPage(null)
                    }}
                  >
                    <span className="nav-icon">📄</span>
                    <span>Pages Explorer</span>
                    <span className="nav-count">{pages.length}</span>
                  </button>
                )
              }

              if (section.id === 'quick_pinned') {
                if (pinnedPages.length === 0) return null
                return (
                  <div key="quick_pinned" className="sidebar-pinned-section">
                    <div className="sidebar-section-title-wrap">
                      <span className="sidebar-section-title">📌 Pinned Shortcuts</span>
                    </div>
                    <div className="sidebar-pinned-list">
                      {pinnedPages.map((page) => (
                        <div
                          key={page.id}
                          className={`sidebar-pinned-chip ${selectedPage?.id === page.id ? 'active' : ''}`}
                          onClick={() => setSelectedPage(page)}
                        >
                          <span className="chip-icon">{page.icon}</span>
                          <span className="chip-label">{page.title}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )
              }

              if (section.id === 'pages_tree') {
                return (
                  <div key="pages_tree" className="sidebar-tree-section">
                    <div className="sidebar-tree-header">
                      <span className="tree-header-title">
                        {currentModeInfo.icon} {currentModeInfo.label} Tree
                      </span>
                      <button
                        type="button"
                        className="sidebar-add-page-btn"
                        onClick={() => {
                          setNewPageParentId(null)
                          setShowNewPageModal(true)
                        }}
                        title="Create top-level page in this mode"
                      >
                        +
                      </button>
                    </div>

                    <div className="sidebar-tree-container">
                      {loadingPages ? (
                        <p className="sidebar-loading-text">Loading pages...</p>
                      ) : modeFilteredPages.length === 0 ? (
                        <p className="sidebar-empty-text">No pages in {currentModeInfo.label} mode.</p>
                      ) : (
                        <PageTreeView
                          pages={modeFilteredPages}
                          selectedPageId={selectedPage?.id}
                          onSelectPage={(p) => setSelectedPage(p)}
                          onAddSubPage={(parent, e) => handleOpenAddSubPage(parent, e)}
                          onDeletePage={(id, e) => handleDeletePage(id, e)}
                          expandedIds={expandedPageIds}
                          onToggleExpand={(id) => toggleExpand(id)}
                        />
                      )}
                    </div>
                  </div>
                )
              }

              if (section.id === 'nav_automations') {
                return (
                  <button
                    key="nav_automations"
                    type="button"
                    className={`nav-item ${activeSection === 'automations' && !selectedPage ? 'active' : ''}`}
                    onClick={() => {
                      setActiveSection('automations')
                      setSelectedPage(null)
                    }}
                  >
                    <span className="nav-icon">⚡</span>
                    <span>Automations</span>
                    <span className="badge-soon">Coming</span>
                  </button>
                )
              }

              if (section.id === 'nav_settings') {
                return (
                  <button
                    key="nav_settings"
                    type="button"
                    className={`nav-item ${activeSection === 'settings' && !selectedPage ? 'active' : ''}`}
                    onClick={() => {
                      setActiveSection('settings')
                      setSelectedPage(null)
                    }}
                  >
                    <span className="nav-icon">⚙️</span>
                    <span>Settings</span>
                  </button>
                )
              }

              return null
            })}
          </nav>

          {/* Sidebar Footer with Customize Button */}
          <div className="sidebar-footer">
            <button
              type="button"
              className="sidebar-customize-toggle-btn"
              onClick={() => setShowSidebarCustomizer(true)}
              title="Customize sidebar navigation layout"
            >
              ⚙️ Customize Sidebar
            </button>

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
          {/* HOME SECTION WITH CONFIGURABLE INTERFACE BUILDER DASHBOARD */}
          {activeSection === 'home' && !selectedPage && (
            <div className="home-dashboard">
              <div className="welcome-banner">
                <div className="welcome-text">
                  <h1>Welcome to Orbyt, {user.name} 👋</h1>
                  <p>
                    Phase 3 Personal Interface Builder active. Configure your dashboard widgets and sidebar below.
                  </p>
                </div>
                <button
                  type="button"
                  className="welcome-action-btn"
                  onClick={() => {
                    setNewPageParentId(null)
                    setShowNewPageModal(true)
                  }}
                >
                  Create {currentModeInfo.label} Page
                </button>
              </div>

              {/* Mode Context Banner */}
              <div className="mode-banner-card" style={{ borderLeftColor: currentModeInfo.color }}>
                <div className="mode-banner-header">
                  <span className="mode-large-icon">{currentModeInfo.icon}</span>
                  <div>
                    <h3>{currentModeInfo.label} Mode Context</h3>
                    <p>{currentModeInfo.description}</p>
                  </div>
                </div>
              </div>

              {/* Configurable Widgets Dashboard */}
              <DashboardBuilder
                layout={
                  interfaceSettings?.dashboard_layout || {
                    widgets: [
                      { id: 'w-recent-pages', type: 'recent_pages', title: 'Recent Pages', enabled: true, settings: { limit: 6 } },
                      { id: 'w-pinned-pages', type: 'pinned_pages', title: 'Pinned Pages', enabled: true, settings: { limit: 6 } },
                      { id: 'w-tasks', type: 'tasks', title: 'Active Workspace Tasks', enabled: true, settings: { showCompleted: true } },
                      { id: 'w-shortcuts', type: 'project_shortcuts', title: 'Project Shortcuts', enabled: true, settings: {} },
                      { id: 'w-deadlines', type: 'deadlines', title: 'Target Milestones', enabled: true, settings: {} },
                    ],
                  }
                }
                pages={pages}
                tasks={tasks}
                deadlines={deadlines}
                activeMode={activeMode}
                accentColor={currentModeInfo.color}
                onSelectPage={(p) => setSelectedPage(p)}
                onTogglePin={handleTogglePin}
                onToggleTask={handleToggleTask}
                onAddDeadline={handleAddDeadline}
                onToggleDeadline={handleToggleDeadline}
                onDeleteDeadline={handleDeleteDeadline}
                onUpdateLayout={handleUpdateDashboardLayout}
                onResetLayout={handleResetDashboardLayout}
                saveStatus={layoutSaveStatus}
              />
            </div>
          )}

          {/* PAGES EXPLORER SECTION */}
          {activeSection === 'pages' && !selectedPage && (
            <div className="pages-section-view">
              <div className="section-header">
                <div>
                  <h1>Workspace Pages Explorer</h1>
                  <p className="section-subtext">
                    Hierarchical structure and nesting in <strong>{workspace?.name}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => {
                    setNewPageParentId(null)
                    setShowNewPageModal(true)
                  }}
                >
                  + Add Top-Level Page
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

              {modeFilteredPages.length === 0 ? (
                <div className="empty-pages-card">
                  <span className="empty-icon">{currentModeInfo.icon}</span>
                  <h3>No {currentModeInfo.label} pages found</h3>
                  <p>Click below to create a page for this mode.</p>
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={() => {
                      setNewPageParentId(null)
                      setShowNewPageModal(true)
                    }}
                  >
                    + Create {currentModeInfo.label} Page
                  </button>
                </div>
              ) : (
                <div className="pages-explorer-card">
                  <div className="explorer-card-header">
                    <span className="explorer-title">
                      Tree Structure ({modeFilteredPages.length} pages in {currentModeInfo.label})
                    </span>
                    <span className="explorer-sub">
                      Use '+' on any page to nest sub-pages underneath it. Click 📌 to pin pages to your dashboard.
                    </span>
                  </div>
                  <PageTreeView
                    pages={modeFilteredPages}
                    selectedPageId={undefined}
                    onSelectPage={(p) => setSelectedPage(p)}
                    onAddSubPage={(parent, e) => handleOpenAddSubPage(parent, e)}
                    onDeletePage={(id, e) => handleDeletePage(id, e)}
                    expandedIds={expandedPageIds}
                    onToggleExpand={(id) => toggleExpand(id)}
                  />
                </div>
              )}
            </div>
          )}

          {/* PAGE DETAIL / CONTENT ENGINE VIEW */}
          {selectedPage && (
            <div className="page-detail-view">
              {/* Detail Toolbar & Breadcrumbs */}
              <div className="detail-toolbar">
                <div className="breadcrumb-nav">
                  <button
                    type="button"
                    className="breadcrumb-root-btn"
                    onClick={() => setSelectedPage(null)}
                  >
                    ← All Pages
                  </button>
                  <span className="breadcrumb-separator">/</span>
                  {breadcrumbTrail.map((item, index) => {
                    const isLast = index === breadcrumbTrail.length - 1
                    return (
                      <span key={item.id} className="breadcrumb-step">
                        {isLast ? (
                          <span className="breadcrumb-current">
                            {item.icon} {item.title}
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="breadcrumb-link"
                            onClick={() => setSelectedPage(item)}
                          >
                            {item.icon} {item.title}
                          </button>
                        )}
                        {!isLast && <span className="breadcrumb-separator">/</span>}
                      </span>
                    )
                  })}
                </div>

                <div className="detail-meta">
                  {/* Pin Page Toggle */}
                  <button
                    type="button"
                    className={`detail-pin-btn ${selectedPage.pinned ? 'pinned' : ''}`}
                    onClick={() => handleTogglePin(selectedPage.id, selectedPage.pinned)}
                    title={selectedPage.pinned ? 'Unpin this page' : 'Pin to dashboard and sidebar'}
                  >
                    📌 {selectedPage.pinned ? 'Pinned' : 'Pin Page'}
                  </button>

                  <span className="detail-mode-badge">{selectedPage.mode}</span>
                  <button
                    type="button"
                    className="detail-delete-btn"
                    onClick={() => handleDeletePage(selectedPage.id)}
                    title="Delete this page and its nested sub-pages"
                  >
                    Delete Page
                  </button>
                </div>
              </div>

              {/* Page Document Container */}
              <div className="page-document-card">
                {/* Page Title & Metadata Strip */}
                <div className="page-header-strip">
                  {/* Icon Picker */}
                  <div className="icon-selector-wrap">
                    <select
                      className="icon-dropdown"
                      value={selectedPage.icon}
                      onChange={(e) => handlePageIconChange(e.target.value)}
                      title="Change page icon"
                    >
                      {AVAILABLE_ICONS.map((ic) => (
                        <option key={ic} value={ic}>
                          {ic}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Large In-place Editable Title */}
                  <input
                    type="text"
                    className="page-hero-title-input"
                    value={pageTitleDraft}
                    onChange={(e) => handlePageTitleChange(e.target.value)}
                    placeholder="Untitled Page..."
                  />
                </div>

                {/* Page Nesting & Attributes Panel */}
                <div className="page-attributes-panel">
                  <div className="attribute-item">
                    <span className="attr-label">Parent Page:</span>
                    <select
                      className="attr-select"
                      value={selectedPage.parent_page_id || ''}
                      onChange={(e) => {
                        const val = e.target.value
                        handlePageParentChange(val ? val : null)
                      }}
                      title="Nesting location in hierarchy"
                    >
                      <option value="">(None - Top Level Root)</option>
                      {candidateParents.map((cand) => (
                        <option key={cand.id} value={cand.id}>
                          {cand.icon} {cand.title} ({cand.mode})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="attribute-item">
                    <span className="attr-label">Mode:</span>
                    <select
                      className="attr-select"
                      value={selectedPage.mode}
                      onChange={(e) => handlePageModeChange(e.target.value as OrbytMode)}
                    >
                      {MODES.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.icon} {m.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="attribute-item meta-dates">
                    <span>Created: {new Date(selectedPage.created_at).toLocaleDateString()}</span>
                  </div>
                </div>

                {/* Content Engine: Practical Block Editor */}
                <div className="block-editor-mount">
                  <BlockEditor
                    key={selectedPage.id}
                    pageId={selectedPage.id}
                    pageTitle={selectedPage.title}
                    sessionToken={sessionToken || undefined}
                    accentColor={currentModeInfo.color}
                  />
                </div>

                {/* Attached Resource Links */}
                <div className="resource-links-mount">
                  <ResourceLinks
                    key={selectedPage.id}
                    pageId={selectedPage.id}
                    sessionToken={sessionToken || undefined}
                    accentColor={currentModeInfo.color}
                  />
                </div>
              </div>
            </div>
          )}

          {/* AUTOMATIONS (COMING SOON) */}
          {activeSection === 'automations' && (
            <div className="placeholder-view">
              <div className="placeholder-card">
                <div className="placeholder-icon">⚡</div>
                <h2>Orbyt Automations (Upcoming)</h2>
                <p className="placeholder-description">
                  Workflow automations, background triggers, and scheduled jobs integrate on top of your private Neon Postgres data engine.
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
                  <span>Workspace Status: Private & Connected</span>
                </div>
              </div>
            </div>
          )}

          {/* SETTINGS SECTION */}
          {activeSection === 'settings' && (
            <div className="settings-view">
              <h1>Settings & Account</h1>
              <p className="section-subtext">Manage your workspace, personal interface, and authentication</p>

              <div className="settings-grid">
                {/* Interface Settings Card */}
                <div className="settings-card">
                  <h3>Personal Interface Builder</h3>
                  <div className="setting-row">
                    <span className="setting-label">Dashboard Widgets</span>
                    <span className="setting-value">
                      {interfaceSettings?.dashboard_layout?.widgets?.filter((w) => w.enabled)?.length || 5} active
                    </span>
                  </div>
                  <div className="setting-row">
                    <span className="setting-label">Sidebar Sections</span>
                    <span className="setting-value">
                      {sidebarSections.filter((s) => s.visible).length} visible
                    </span>
                  </div>
                  <div className="setting-row">
                    <span className="setting-label">Pinned Pages</span>
                    <span className="setting-value">{pinnedPages.length} pages</span>
                  </div>
                  <div className="setting-actions">
                    <button
                      type="button"
                      className="primary-btn"
                      onClick={() => setShowSidebarCustomizer(true)}
                    >
                      Customize Sidebar Layout
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={handleResetDashboardLayout}
                    >
                      Reset Dashboard Widgets
                    </button>
                  </div>
                </div>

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

                {/* Workspace Details */}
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
                    <span className="setting-label">Database Persistence</span>
                    <span className="setting-value status-online">Neon Postgres (Isolated Per User)</span>
                  </div>
                  <div className="setting-row">
                    <span className="setting-label">Phase Status</span>
                    <span className="setting-value status-online">Phase 3: Personal Interface Builder</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* SIDEBAR CUSTOMIZATION MODAL */}
      {showSidebarCustomizer && (
        <SidebarCustomizerModal
          preferences={{ sections: sidebarSections }}
          onUpdatePreferences={handleUpdateSidebarPreferences}
          onResetPreferences={handleResetSidebarPreferences}
          onClose={() => setShowSidebarCustomizer(false)}
        />
      )}

      {/* CREATE NEW PAGE MODAL */}
      {showNewPageModal && (
        <div className="modal-backdrop" onClick={() => setShowNewPageModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>
                {newPageParentId ? 'Create Sub-Page' : `Create Page in ${activeMode} Mode`}
              </h3>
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
                  placeholder="e.g., Weekly Sprint Goals, Systems Architecture..."
                  value={newPageTitle}
                  onChange={(e) => setNewPageTitle(e.target.value)}
                  required
                  autoFocus
                  className="modal-input"
                />
              </div>

              <div className="form-group">
                <label htmlFor="page-parent">Parent Page (Nesting)</label>
                <select
                  id="page-parent"
                  className="modal-input"
                  value={newPageParentId || ''}
                  onChange={(e) => setNewPageParentId(e.target.value ? e.target.value : null)}
                >
                  <option value="">(None - Top-level Page)</option>
                  {pages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.icon} {p.title} ({p.mode})
                    </option>
                  ))}
                </select>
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
                  {creatingPage ? 'Creating...' : 'Create Page'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
