import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { authClient } from './lib/auth'
import { AuthScreen } from './components/AuthScreen'
import { BlockEditor } from './components/BlockEditor'
import { ResourceLinks } from './components/ResourceLinks'
import { PageTreeView } from './components/PageTreeView'
import { DashboardBuilder } from './components/widgets/DashboardBuilder'
import { SidebarCustomizerModal } from './components/widgets/SidebarCustomizerModal'
import { CommandPalette } from './components/CommandPalette'
import { AutomationsManager } from './components/AutomationsManager'
import { BlueprintsManager } from './components/BlueprintsManager'
import { NaturalLanguageAssistant } from './components/NaturalLanguageAssistant'
import { PageRevisionsModal } from './components/PageRevisionsModal'
import { PageBacklinks } from './components/PageBacklinks'
import { WorkspaceAnalyticsModal } from './components/WorkspaceAnalyticsModal'
import { Navbar } from './components/Navbar'
import { actionRegistry, safeOpenExternalTool, type ActionContext } from './lib/actions'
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
  updateActiveMode,
  togglePagePinned,
  fetchWorkspaceTasks,
  toggleWorkspaceTask,
  fetchWorkspaceDeadlines,
  createWorkspaceDeadline,
  updateWorkspaceDeadline,
  deleteWorkspaceDeadline,
  fetchPageBlocks,
  savePageBlocks,
  fetchWorkspaceRecipes,
  runWorkspaceRecipe,
  fetchWorkspaceBlueprints,
  applyWorkspaceBlueprint,
  type PageBlock,
  type UserProfile,
  type Workspace,
  type WorkspacePage,
  type OrbytMode,
  type InterfaceSettings,
  type DashboardLayout,
  type SidebarPreferences,
  type SidebarSectionConfig,
  type WorkspaceTask,
  type WorkspaceDeadline,
  type WorkspaceRecipe,
  type WorkspaceBlueprint,
} from './lib/api'
import './App.css'

type NavSection = 'home' | 'pages' | 'automations' | 'blueprints' | 'settings'

const MODES: { id: OrbytMode; label: string; icon: string; description: string; color: string }[] = [
  { id: 'Work', label: 'Work', icon: '💼', description: 'Professional tasks, deliverables & team priorities', color: '#38bdf8' },
  { id: 'Personal', label: 'Personal', icon: '🪐', description: 'Personal reflections, ideas & daily notes', color: '#a855f7' },
  { id: 'Study', label: 'Study', icon: '📚', description: 'Research, literature notes & knowledge base', color: '#3b82f6' },
  { id: 'Projects', label: 'Projects', icon: '🛠️', description: 'Systems architecture, design & technical roadmaps', color: '#10b981' },
]

const AVAILABLE_ICONS = ['📄', '🪐', '🛠️', '🎯', '📚', '💡', '⚡', '📝', '🚀', '🧪', '🔖', '🗂️']

const DEFAULT_SIDEBAR_SECTIONS: SidebarSectionConfig[] = [
  { id: 'nav_home', label: 'Home', visible: true, locked: true },
  { id: 'nav_pages', label: 'Pages Explorer', visible: true },
  { id: 'quick_pinned', label: 'Pinned Shortcuts', visible: true },
  { id: 'pages_tree', label: 'Workspace Pages Tree', visible: true },
  { id: 'nav_automations', label: 'Automations', visible: true },
  { id: 'nav_blueprints', label: 'Blueprints', visible: true },
  { id: 'nav_analytics', label: 'Analytics & Insights', visible: true },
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

  // Phase 5: Command Palette and Quick Action states
  const [showCommandPalette, setShowCommandPalette] = useState(false)
  const [commandPaletteQuery, setCommandPaletteQuery] = useState('')
  const [showNewDeadlineModal, setShowNewDeadlineModal] = useState(false)
  const [newDeadlineTitle, setNewDeadlineTitle] = useState('')
  const [newDeadlineDueDate, setNewDeadlineDueDate] = useState('')
  const [newDeadlineMode, setNewDeadlineMode] = useState<OrbytMode>(activeMode)

  // Phase 6: Automation Recipes state
  const [recipes, setRecipes] = useState<WorkspaceRecipe[]>([])
  const [initialOpenCreateRecipe, setInitialOpenCreateRecipe] = useState(false)

  // Phase 7: Blueprints state
  const [blueprints, setBlueprints] = useState<WorkspaceBlueprint[]>([])
  const [initialOpenCreateBlueprint, setInitialOpenCreateBlueprint] = useState(false)

  // Phase 8: Natural Language & Voice Assistant state
  const [showAssistantModal, setShowAssistantModal] = useState(false)
  const [assistantInitialPrompt, setAssistantInitialPrompt] = useState('')
  const [assistantAutoListen, setAssistantAutoListen] = useState(false)

  // Phase 9: Advanced Capabilities state
  const [showAnalyticsModal, setShowAnalyticsModal] = useState(false)
  const [showRevisionsModal, setShowRevisionsModal] = useState(false)
  const [revisionsVersion, setRevisionsVersion] = useState(0)

  // Mobile navigation and Context side panel state
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false)
  const [showContextPanel, setShowContextPanel] = useState(false)
  const [contextPanelTab, setContextPanelTab] = useState<'backlinks' | 'resources' | 'details'>('backlinks')

  // Initialize and verify session on load
  const loadSession = useCallback(async (tokenOverride?: string) => {
    setSessionLoading(true)
    try {
      const sessionRes = await authClient.getSession({ query: {} })
      if (sessionRes?.data?.user) {
        let token = tokenOverride
        if (!token) {
          token = sessionRes?.data?.session?.token || (await authClient.token({ query: {} }))?.data?.token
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
          if (ifSettings?.active_mode) {
            setActiveMode(ifSettings.active_mode)
          }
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

        try {
          const loadedRecipes = await fetchWorkspaceRecipes('all', token)
          setRecipes(loadedRecipes)
        } catch (e) {
          console.warn('Recipes load fallback:', e)
        }

        try {
          const loadedBlueprints = await fetchWorkspaceBlueprints('all', token)
          setBlueprints(loadedBlueprints)
        } catch (e) {
          console.warn('Blueprints load fallback:', e)
        }
      } else {
        setUser(null)
        setWorkspace(null)
        setSessionToken(null)
        setInterfaceSettings(null)
        setRecipes([])
        setBlueprints([])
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
  const loadPages = useCallback(async (): Promise<WorkspacePage[]> => {
    if (!user) return []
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
      return data
    } catch (err) {
      console.error('Failed to load pages:', err)
      return []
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
      await authClient.signOut({})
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

  // Phase 4: Mode Switching with instant UI and server persistence
  const handleModeSwitch = (newMode: OrbytMode) => {
    if (activeMode === newMode) return

    // Prevent stale content from previous mode from remaining open
    if (selectedPage && selectedPage.mode !== newMode) {
      setSelectedPage(null)
    }

    setActiveMode(newMode)

    // Persist to Neon Postgres
    updateActiveMode(newMode, sessionToken || undefined).catch((err) => {
      console.warn('Failed to persist active mode to server:', err)
    })
  }

  // Select page and sync active mode if navigating across modes (e.g. from pinned shortcuts or automations)
  const handleSelectPageWithModeSync = (page: WorkspacePage) => {
    if (page.mode && page.mode !== activeMode) {
      setActiveMode(page.mode)
      updateActiveMode(page.mode, sessionToken || undefined).catch((err) => {
        console.warn('Failed to persist active mode:', err)
      })
    }
    setActiveSection('pages')
    setSelectedPage(page)
  }

  // Phase 4: Mode-specific Dashboard Layout Customization & Persistence
  const handleUpdateDashboardLayout = (newLayout: DashboardLayout) => {
    if (!interfaceSettings) return
    const currentModePrefs = interfaceSettings.mode_preferences || {}
    const updatedModePrefs = {
      ...currentModePrefs,
      [activeMode]: {
        ...currentModePrefs[activeMode],
        dashboard_layout: newLayout,
      },
    }
    const updatedSettings: InterfaceSettings = {
      ...interfaceSettings,
      mode_preferences: updatedModePrefs,
    }
    setInterfaceSettings(updatedSettings)
    setLayoutSaveStatus('saving')

    if (layoutSaveDebounceRef.current) clearTimeout(layoutSaveDebounceRef.current)
    layoutSaveDebounceRef.current = setTimeout(async () => {
      try {
        await saveInterfaceSettings(
          {
            mode: activeMode,
            dashboard_layout: newLayout,
            mode_preferences: updatedModePrefs,
          },
          sessionToken || undefined
        )
        setLayoutSaveStatus('saved')
      } catch (err) {
        console.error('Failed to save dashboard layout for mode:', activeMode, err)
        setLayoutSaveStatus('error')
      }
    }, 700)
  }

  // Phase 4: Reset Dashboard Layout for active mode
  const handleResetDashboardLayout = async () => {
    try {
      setLayoutSaveStatus('saving')
      const reset = await resetInterfaceSettings(activeMode, sessionToken || undefined)
      setInterfaceSettings(reset)
      setLayoutSaveStatus('saved')
    } catch (err) {
      console.error('Failed to reset dashboard layout for mode:', activeMode, err)
      setLayoutSaveStatus('error')
    }
  }

  // Phase 4: Mode-specific Sidebar Preferences Customization & Persistence
  const handleUpdateSidebarPreferences = (newPrefs: SidebarPreferences) => {
    if (!interfaceSettings) return
    const currentModePrefs = interfaceSettings.mode_preferences || {}
    const updatedModePrefs = {
      ...currentModePrefs,
      [activeMode]: {
        ...currentModePrefs[activeMode],
        sidebar_preferences: newPrefs,
      },
    }
    const updatedSettings: InterfaceSettings = {
      ...interfaceSettings,
      mode_preferences: updatedModePrefs,
    }
    setInterfaceSettings(updatedSettings)

    saveInterfaceSettings(
      {
        mode: activeMode,
        sidebar_preferences: newPrefs,
        mode_preferences: updatedModePrefs,
      },
      sessionToken || undefined
    ).catch((err) => console.error('Failed to save sidebar preferences for mode:', activeMode, err))
  }

  // Phase 4: Reset Sidebar Preferences for active mode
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

  // Phase 5: Action Registry Checklist Creation Handler
  const handleCreateChecklistItem = useCallback(
    async (content: string) => {
      if (!selectedPage) {
        alert('Please open or select a page first to add a checklist task.')
        return
      }
      try {
        const existing = await fetchPageBlocks(selectedPage.id, sessionToken || undefined)
        const newBlock: PageBlock = {
          id: `block-${Date.now()}`,
          page_id: selectedPage.id,
          type: 'checklist',
          content: content || 'New checklist task',
          properties: { checked: false },
          position: existing.length,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }
        await savePageBlocks(selectedPage.id, [...existing, newBlock], sessionToken || undefined)
        const updatedTasks = await fetchWorkspaceTasks(sessionToken || undefined)
        setTasks(updatedTasks)
      } catch (err) {
        console.error('Failed to create checklist item:', err)
      }
    },
    [selectedPage, sessionToken]
  )

  // Phase 6: Run Recipe execution handler (used by both UI and Command Palette)
  const handleRunRecipe = useCallback(
    async (recipeId: string) => {
      const target = recipes.find((r) => r.id === recipeId)
      try {
        const res = await runWorkspaceRecipe(recipeId, sessionToken || undefined)
        let createdPageId: string | null = null
        if (res.run?.step_results) {
          for (const step of res.run.step_results) {
            if (step.status === 'success' && step.result && typeof step.result === 'object') {
              const resObj = step.result as Record<string, unknown>
              if (resObj.clientDispatch === 'open_external_tool' && typeof resObj.toolId === 'string') {
                safeOpenExternalTool(resObj.toolId)
              }
              if (resObj.activeMode && typeof resObj.activeMode === 'string') {
                await handleModeSwitch(resObj.activeMode as OrbytMode)
              }
              if ((step.actionId === 'page:create' || resObj.pageId) && typeof resObj.pageId === 'string') {
                createdPageId = resObj.pageId
              }
            }
          }
        }
        const [refreshedPages] = await Promise.all([
          loadPages(),
          fetchWorkspaceDeadlines(sessionToken || undefined).then(setDeadlines).catch(() => { }),
          fetchWorkspaceTasks(sessionToken || undefined).then(setTasks).catch(() => { }),
          fetchWorkspaceRecipes('all', sessionToken || undefined).then(setRecipes).catch(() => { }),
        ])

        if (createdPageId && refreshedPages) {
          const found = refreshedPages.find((p) => p.id === createdPageId)
          if (found) {
            handleSelectPageWithModeSync(found)
          }
        }

        if (res.stopped) {
          alert(`Automation recipe stopped: ${res.message}`)
        } else if (res.success) {
          alert(`Automation recipe "${target?.name || 'Recipe'}" executed successfully!`)
        } else {
          alert(`Automation recipe "${target?.name || 'Recipe'}" completed with errors. Check Automations tab.`)
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Execution failed'
        alert(`Automation run failed: ${msg}`)
      }
    },
    [recipes, sessionToken, handleModeSwitch, loadPages, handleSelectPageWithModeSync]
  )

  // Phase 7: Apply Blueprint execution handler
  const handleApplyBlueprint = useCallback(
    async (
      blueprintId: string,
      options?: {
        apply_mode?: boolean
        apply_dashboard?: boolean
        apply_sidebar?: boolean
        apply_mode_prefs?: boolean
        apply_content?: boolean
      }
    ) => {
      const target = blueprints.find((b) => b.id === blueprintId)
      try {
        const res = await applyWorkspaceBlueprint(blueprintId, options, sessionToken || undefined)
        if (res.ok) {
          try {
            const ifSettings = await fetchInterfaceSettings(sessionToken || undefined)
            setInterfaceSettings(ifSettings)
            if (options?.apply_mode !== false && res.appliedMode) {
              setActiveMode(res.appliedMode as OrbytMode)
            }
          } catch (e) {
            console.warn('Failed to refresh interface settings after blueprint apply:', e)
          }
          await Promise.all([
            loadPages(),
            fetchWorkspaceDeadlines(sessionToken || undefined).then(setDeadlines).catch(() => { }),
            fetchWorkspaceTasks(sessionToken || undefined).then(setTasks).catch(() => { }),
            fetchWorkspaceBlueprints('all', sessionToken || undefined).then(setBlueprints).catch(() => { }),
          ])
          alert(`Blueprint "${target?.name || 'Workspace Blueprint'}" applied successfully!`)
        } else {
          alert(`Failed to apply blueprint: ${res.message || 'Unknown error'}`)
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Application failed'
        alert(`Blueprint apply failed: ${msg}`)
      }
    },
    [blueprints, sessionToken, loadPages]
  )

  // Phase 5, 6 & 7: Central Action Context
  const actionContext = useMemo<ActionContext>(
    () => ({
      activeMode,
      selectedPage,
      pages,
      sessionToken,
      userId: user?.id,
      openCommandPalette: (query?: string) => {
        setCommandPaletteQuery(query || '')
        setShowCommandPalette(true)
      },
      closeCommandPalette: () => setShowCommandPalette(false),
      openNewPageModal: (parentId?: string | null) => {
        setNewPageParentId(parentId || null)
        setShowNewPageModal(true)
      },
      openDeadlinesModal: () => {
        setNewDeadlineTitle('')
        const defaultDate = new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0]
        setNewDeadlineDueDate(defaultDate)
        setNewDeadlineMode(activeMode)
        setShowNewDeadlineModal(true)
      },
      openDashboardCustomizer: () => {
        setActiveSection('home')
        setSelectedPage(null)
      },
      openSidebarCustomizer: () => setShowSidebarCustomizer(true),
      openSettingsModal: () => {
        setActiveSection('settings')
        setSelectedPage(null)
      },
      switchMode: handleModeSwitch,
      selectPage: handleSelectPageWithModeSync,
      goToDashboard: () => {
        setActiveSection('home')
        setSelectedPage(null)
      },
      createChecklistItem: handleCreateChecklistItem,
      notify: (msg) => alert(msg),
      openAutomationsView: () => {
        setActiveSection('automations')
        setSelectedPage(null)
      },
      openCreateRecipeModal: () => {
        setActiveSection('automations')
        setSelectedPage(null)
        setInitialOpenCreateRecipe(true)
      },
      runRecipe: handleRunRecipe,
      openBlueprintsView: () => {
        setActiveSection('blueprints')
        setSelectedPage(null)
      },
      openCreateBlueprintModal: () => {
        setActiveSection('blueprints')
        setSelectedPage(null)
        setInitialOpenCreateBlueprint(true)
      },
      applyBlueprint: handleApplyBlueprint,
      openAssistantModal: (initialPrompt?: string, autoListen?: boolean) => {
        setAssistantInitialPrompt(initialPrompt || '')
        setAssistantAutoListen(!!autoListen)
        setShowAssistantModal(true)
      },
      deletePage: async (pageId: string) => {
        await handleDeletePage(pageId)
      },
      deleteDeadline: async (deadlineId: string) => {
        await handleDeleteDeadline(deadlineId)
      },
      createDeadline: async (title: string, dueDate: string, mode?: OrbytMode) => {
        await handleAddDeadline(title, dueDate, mode || activeMode)
      },
      // Phase 9 Advanced Capabilities
      openAnalyticsModal: () => setShowAnalyticsModal(true),
      openRevisionsModal: () => {
        if (selectedPage) setShowRevisionsModal(true)
      },
      openBacklinksDrawer: () => {
        setShowContextPanel(true)
        setContextPanelTab('backlinks')
      },
    }),
    [
      activeMode,
      selectedPage,
      pages,
      sessionToken,
      user?.id,
      handleModeSwitch,
      handleSelectPageWithModeSync,
      handleCreateChecklistItem,
      handleRunRecipe,
      handleApplyBlueprint,
      handleDeletePage,
      handleDeleteDeadline,
      handleAddDeadline,
    ]
  )

  // Phase 6: Dynamically register active recipes in action registry so they are directly runnable from Command Palette
  useEffect(() => {
    const registeredIds: string[] = []
    for (const recipe of recipes) {
      if (recipe.enabled) {
        const actionId = `automation:recipe-${recipe.id}`
        registeredIds.push(actionId)
        actionRegistry.register({
          id: actionId,
          label: `Run Recipe: ${recipe.name}`,
          description: recipe.description || `Execute ${recipe.actions.length} action steps in ${recipe.mode}`,
          category: 'automation',
          icon: '⚡',
          keywords: ['recipe', 'automation', 'run', recipe.name.toLowerCase()],
          run: async () => {
            await handleRunRecipe(recipe.id)
          },
        })
      }
    }
    return () => {
      for (const id of registeredIds) {
        actionRegistry.unregister(id)
      }
    }
  }, [recipes, handleRunRecipe])

  // Phase 7: Dynamically register available blueprints in action registry so they can be previewed/applied from Command Palette
  useEffect(() => {
    const registeredIds: string[] = []
    for (const bp of blueprints) {
      const actionId = `blueprint:apply-${bp.id}`
      registeredIds.push(actionId)
      actionRegistry.register({
        id: actionId,
        label: `Apply Blueprint: ${bp.name}`,
        description: bp.description || `Apply workspace layout and configuration for ${bp.target_mode || 'all modes'}`,
        category: 'blueprint',
        icon: '📐',
        keywords: ['blueprint', 'workspace', 'template', 'layout', bp.name.toLowerCase()],
        run: async () => {
          if (confirm(`Apply blueprint "${bp.name}" to your workspace interface?`)) {
            await handleApplyBlueprint(bp.id)
          }
        },
      })
    }
    return () => {
      for (const id of registeredIds) {
        actionRegistry.unregister(id)
      }
    }
  }, [blueprints, handleApplyBlueprint])

  // Phase 5: Global Keyboard Shortcuts (Ctrl+K, Cmd+K, Alt+N, Alt+H, Alt+D, Alt+T, Alt+A, Alt+B, Alt+1-4)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      // 0. Escape: Close modals, drawers, and overlays even when inputs are focused
      if (e.key === 'Escape') {
        if (showNewPageModal) {
          setShowNewPageModal(false)
          return
        }
        if (showNewDeadlineModal) {
          setShowNewDeadlineModal(false)
          return
        }
        if (showSidebarCustomizer) {
          setShowSidebarCustomizer(false)
          return
        }
        if (showContextPanel) {
          setShowContextPanel(false)
          return
        }
        if (isMobileSidebarOpen) {
          setIsMobileSidebarOpen(false)
          return
        }
      }

      // 1. Ctrl+K or Cmd+K: Always toggle Command Palette
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setShowCommandPalette((prev) => !prev)
        return
      }

      // Check if typing in input, textarea, or contentEditable
      const target = e.target as HTMLElement | null
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable ||
          target.getAttribute('contenteditable') === 'true')

      if (isTyping) {
        return
      }

      // 2. Alt+N: Create Page in active mode
      if (e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        actionRegistry.execute('page:create', actionContext)
        return
      }

      // 3. Alt+H: Go to Dashboard
      if (e.altKey && e.key.toLowerCase() === 'h') {
        e.preventDefault()
        actionRegistry.execute('nav:go-dashboard', actionContext)
        return
      }

      // 4. Alt+D: Open Deadlines / Target Milestones modal
      if (e.altKey && e.key.toLowerCase() === 'd') {
        e.preventDefault()
        actionRegistry.execute('task:create-deadline', actionContext)
        return
      }

      // 5. Alt+T: Add Checklist task to active page
      if (e.altKey && e.key.toLowerCase() === 't') {
        e.preventDefault()
        actionRegistry.execute('task:add-checklist-item', actionContext)
        return
      }

      // 6. Alt+A: Open Automations View
      if (e.altKey && (e.key === 'a' || e.key === 'A')) {
        e.preventDefault()
        actionRegistry.execute('automation:open-view', actionContext)
        return
      }

      // 7. Alt+B: Open Blueprints View
      if (e.altKey && (e.key === 'b' || e.key === 'B')) {
        e.preventDefault()
        actionRegistry.execute('blueprint:open-view', actionContext)
        return
      }

      // 8. Alt+L: Open Natural Language & Voice Assistant
      if (e.altKey && (e.key === 'l' || e.key === 'L')) {
        e.preventDefault()
        actionRegistry.execute('assistant:open', actionContext)
        return
      }

      // 9. Alt+1 to Alt+4: Mode switching
      if (e.altKey && e.key === '1') {
        e.preventDefault()
        actionRegistry.execute('mode:switch-work', actionContext)
        return
      }
      if (e.altKey && e.key === '2') {
        e.preventDefault()
        actionRegistry.execute('mode:switch-personal', actionContext)
        return
      }
      if (e.altKey && e.key === '3') {
        e.preventDefault()
        actionRegistry.execute('mode:switch-study', actionContext)
        return
      }
      if (e.altKey && e.key === '4') {
        e.preventDefault()
        actionRegistry.execute('mode:switch-projects', actionContext)
        return
      }

      // 10. Ctrl+Shift+A or Cmd+Shift+A: Workspace Analytics
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'a' || e.key === 'A')) {
        e.preventDefault()
        setShowAnalyticsModal((prev) => !prev)
        return
      }

      // 11. Ctrl+Shift+H or Cmd+Shift+H: Page Revisions
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'h' || e.key === 'H')) {
        if (selectedPage) {
          e.preventDefault()
          setShowRevisionsModal((prev) => !prev)
          return
        }
      }
    }

    window.addEventListener('keydown', handleGlobalKeyDown)
  }, [
    actionContext,
    selectedPage,
    showNewPageModal,
    showNewDeadlineModal,
    showSidebarCustomizer,
    showContextPanel,
    isMobileSidebarOpen,
  ])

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

  // Phase 4: Resolved dashboard layout for the active mode (falling back to global defaults)
  const currentDashboardLayout = useMemo<DashboardLayout>(() => {
    const modePref = interfaceSettings?.mode_preferences?.[activeMode]?.dashboard_layout
    if (modePref && Array.isArray(modePref.widgets)) {
      return modePref
    }
    return interfaceSettings?.dashboard_layout || {
      widgets: [
        { id: 'w-recent-pages', type: 'recent_pages', title: 'Recent Pages', enabled: true, settings: { limit: 6, mode: activeMode } },
        { id: 'w-pinned-pages', type: 'pinned_pages', title: 'Pinned Pages', enabled: true, settings: { limit: 6 } },
        { id: 'w-tasks', type: 'tasks', title: 'Active Workspace Tasks', enabled: true, settings: { showCompleted: true } },
        { id: 'w-shortcuts', type: 'project_shortcuts', title: 'Project Shortcuts', enabled: true, settings: {} },
        { id: 'w-deadlines', type: 'deadlines', title: 'Target Milestones', enabled: true, settings: {} },
      ],
    }
  }, [interfaceSettings, activeMode])

  // Phase 4: Resolved sidebar sections for the active mode (falling back to global defaults)
  const sidebarSections = useMemo(() => {
    let rawSections: SidebarSectionConfig[] = DEFAULT_SIDEBAR_SECTIONS
    const modePref = interfaceSettings?.mode_preferences?.[activeMode]?.sidebar_preferences
    if (modePref && Array.isArray(modePref.sections) && modePref.sections.length > 0) {
      rawSections = modePref.sections
    } else {
      const configured = interfaceSettings?.sidebar_preferences?.sections
      if (configured && configured.length > 0) {
        rawSections = configured
      }
    }

    // Restore Blueprints entry if missing from stored user configuration
    if (!rawSections.some((s) => s.id === 'nav_blueprints')) {
      const copy = [...rawSections]
      const settingsIdx = copy.findIndex((s) => s.id === 'nav_settings')
      const bpSection: SidebarSectionConfig = { id: 'nav_blueprints', label: 'Blueprints', visible: true }
      if (settingsIdx !== -1) {
        copy.splice(settingsIdx, 0, bpSection)
      } else {
        copy.push(bpSection)
      }
      return copy
    }

    return rawSections
  }, [interfaceSettings, activeMode])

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
      {/* Common Navbar across all views */}
      <Navbar
        activeMode={activeMode}
        activeSection={activeSection}
        workspaceName={workspace?.name}
        userName={user.name}
        isMobileSidebarOpen={isMobileSidebarOpen}
        onToggleMobileSidebar={() => setIsMobileSidebarOpen((prev) => !prev)}
        onSelectMode={(mode) => {
          setIsMobileSidebarOpen(false)
          actionRegistry.execute(`mode:switch-${mode.toLowerCase()}`, actionContext)
        }}
        onGoHome={() => {
          setIsMobileSidebarOpen(false)
          setActiveSection('home')
          setSelectedPage(null)
        }}
        onOpenSettings={() => {
          setIsMobileSidebarOpen(false)
          setActiveSection('settings')
          setSelectedPage(null)
        }}
        onOpenAssistant={(autoListen) => {
          setIsMobileSidebarOpen(false)
          setAssistantInitialPrompt('')
          setAssistantAutoListen(!!autoListen)
          setShowAssistantModal(true)
        }}
        onOpenAnalytics={() => {
          setIsMobileSidebarOpen(false)
          setShowAnalyticsModal(true)
        }}
        onOpenSearch={() => {
          setIsMobileSidebarOpen(false)
          actionRegistry.execute('nav:search-pages', actionContext)
        }}
        onNewPage={() => {
          setIsMobileSidebarOpen(false)
          actionRegistry.execute('page:create', actionContext)
        }}
      />

      {/* Main Body */}
      <div className="orbyt-body">
        {/* Mobile Sidebar Backdrop */}
        {isMobileSidebarOpen && (
          <div
            className="mobile-sidebar-backdrop"
            onClick={() => setIsMobileSidebarOpen(false)}
            aria-hidden="true"
          />
        )}

        {/* Dynamic Customizable Sidebar */}
        <aside className={`orbyt-sidebar ${isMobileSidebarOpen ? 'mobile-open' : ''}`}>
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
                      setIsMobileSidebarOpen(false)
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
                      setIsMobileSidebarOpen(false)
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
                          onClick={() => {
                            setIsMobileSidebarOpen(false)
                            handleSelectPageWithModeSync(page)
                          }}
                        >
                          <span className="chip-icon">{page.icon}</span>
                          <span className="chip-label">{page.title}</span>
                          <span className="chip-mode-badge">{page.mode}</span>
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
                          setIsMobileSidebarOpen(false)
                          setNewPageParentId(null)
                          setShowNewPageModal(true)
                        }}
                        title={`Create top-level page in ${currentModeInfo.label} mode`}
                      >
                        +
                      </button>
                    </div>

                    <div className="sidebar-tree-container">
                      {loadingPages ? (
                        <p className="sidebar-loading-text">Loading pages...</p>
                      ) : modeFilteredPages.length === 0 ? (
                        <div className="sidebar-mode-empty">
                          <p className="sidebar-empty-text">No pages in {currentModeInfo.label} yet.</p>
                          <button
                            type="button"
                            className="sidebar-empty-create-btn"
                            onClick={() => {
                              setIsMobileSidebarOpen(false)
                              setNewPageParentId(null)
                              setShowNewPageModal(true)
                            }}
                          >
                            + Create First Page
                          </button>
                        </div>
                      ) : (
                        <PageTreeView
                          pages={modeFilteredPages}
                          selectedPageId={selectedPage?.id}
                          onSelectPage={(p) => {
                            setIsMobileSidebarOpen(false)
                            handleSelectPageWithModeSync(p)
                          }}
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
                      setIsMobileSidebarOpen(false)
                      setActiveSection('automations')
                      setSelectedPage(null)
                    }}
                  >
                    <span className="nav-icon">⚡</span>
                    <span>Automations</span>
                    {recipes.length > 0 && <span className="nav-count">{recipes.length}</span>}
                  </button>
                )
              }

              if (section.id === 'nav_blueprints') {
                return (
                  <button
                    key="nav_blueprints"
                    type="button"
                    className={`nav-item ${activeSection === 'blueprints' && !selectedPage ? 'active' : ''}`}
                    onClick={() => {
                      setIsMobileSidebarOpen(false)
                      setActiveSection('blueprints')
                      setSelectedPage(null)
                    }}
                  >
                    <span className="nav-icon">📐</span>
                    <span>Blueprints</span>
                    {blueprints.length > 0 && <span className="nav-count">{blueprints.length}</span>}
                  </button>
                )
              }

              if (section.id === 'nav_analytics') {
                return (
                  <button
                    key="nav_analytics"
                    type="button"
                    className="nav-item"
                    onClick={() => {
                      setIsMobileSidebarOpen(false)
                      setShowAnalyticsModal(true)
                    }}
                  >
                    <span className="nav-icon">📊</span>
                    <span>Analytics</span>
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
                      setIsMobileSidebarOpen(false)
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
                  <h1>Welcome back, {user.name} 👋</h1>
                  <p>
                    Your intelligent workspace — organize pages, tasks, automations, and AI-powered workflows across all modes.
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
                layout={currentDashboardLayout}
                pages={pages}
                tasks={tasks}
                deadlines={deadlines}
                activeMode={activeMode}
                accentColor={currentModeInfo.color}
                onSelectPage={(p) => handleSelectPageWithModeSync(p)}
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
                {MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`pill-btn ${activeMode === m.id ? 'active' : ''}`}
                    style={{
                      borderColor: activeMode === m.id ? m.color : undefined,
                    }}
                    onClick={() => handleModeSwitch(m.id)}
                  >
                    {m.icon} {m.label} ({pages.filter((p) => p.mode === m.id).length})
                  </button>
                ))}
              </div>

              {modeFilteredPages.length === 0 ? (
                <div className="empty-pages-card" style={{ borderTop: `3px solid ${currentModeInfo.color}` }}>
                  <span className="empty-icon">{currentModeInfo.icon}</span>
                  <h3>No {currentModeInfo.label} pages yet</h3>
                  <p className="empty-mode-desc">{currentModeInfo.description}</p>
                  <p>Click below to create the first page for this mode.</p>
                  <button
                    type="button"
                    className="primary-btn"
                    style={{ backgroundColor: currentModeInfo.color, borderColor: currentModeInfo.color }}
                    onClick={() => {
                      setNewPageParentId(null)
                      setShowNewPageModal(true)
                    }}
                  >
                    + Create First {currentModeInfo.label} Page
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
                    onSelectPage={(p) => handleSelectPageWithModeSync(p)}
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
                            onClick={() => handleSelectPageWithModeSync(item)}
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
                    aria-label={selectedPage.pinned ? 'Unpin page' : 'Pin page'}
                  >
                    📌 {selectedPage.pinned ? 'Pinned' : 'Pin'}
                  </button>

                  <span className="detail-mode-badge" style={{ borderColor: currentModeInfo.color }}>
                    {selectedPage.mode}
                  </span>

                  <button
                    type="button"
                    className="btn-toolbar-history"
                    onClick={() => setShowRevisionsModal(true)}
                    title="Inspect point-in-time snapshots and restore past versions (Ctrl+Shift+H)"
                    aria-label="Page revision history"
                  >
                    <span>⏱️</span> History
                  </button>

                  <button
                    type="button"
                    className={`btn-toolbar-context ${showContextPanel ? 'active' : ''}`}
                    onClick={() => setShowContextPanel((prev) => !prev)}
                    title="Toggle backlinks, page details, and resource links"
                    aria-label="Toggle contextual panel"
                  >
                    <span>🔗</span> Context & Backlinks
                  </button>

                  <button
                    type="button"
                    className="detail-delete-btn"
                    onClick={() => handleDeletePage(selectedPage.id)}
                    title="Delete this page and its nested sub-pages"
                    aria-label="Delete this page"
                  >
                    <span>🗑️</span> Delete
                  </button>
                </div>
              </div>

              {/* Page Workspace Split: Central Editor + Context Sidepanel */}
              <div className="page-workspace-split">
                {/* Central Page Document Card */}
                <div className="page-document-card">
                  {/* Page Title & Icon Strip */}
                  <div className="page-header-strip">
                    <div className="icon-selector-wrap">
                      <select
                        className="icon-dropdown"
                        value={selectedPage.icon}
                        onChange={(e) => handlePageIconChange(e.target.value)}
                        title="Change page icon"
                        aria-label="Change page icon"
                      >
                        {AVAILABLE_ICONS.map((ic) => (
                          <option key={ic} value={ic}>
                            {ic}
                          </option>
                        ))}
                      </select>
                    </div>

                    <input
                      type="text"
                      className="page-hero-title-input"
                      value={pageTitleDraft}
                      onChange={(e) => handlePageTitleChange(e.target.value)}
                      placeholder="Untitled Page..."
                      aria-label="Page Title"
                    />
                  </div>

                  {/* Content Engine: Practical Block Editor */}
                  <div className="block-editor-mount">
                    <BlockEditor
                      key={`${selectedPage.id}-${revisionsVersion}`}
                      pageId={selectedPage.id}
                      pageTitle={selectedPage.title}
                      sessionToken={sessionToken || undefined}
                      accentColor={currentModeInfo.color}
                    />
                  </div>

                  {/* Quick Context Footer Toggle when panel is closed */}
                  {!showContextPanel && (
                    <div className="page-context-peek-bar">
                      <button
                        type="button"
                        className="btn-peek-context"
                        onClick={() => {
                          setShowContextPanel(true)
                          setContextPanelTab('backlinks')
                        }}
                      >
                        <span>🔗</span> View Linked References & Page Details
                      </button>
                    </div>
                  )}
                </div>

                {/* Contextual Side Panel / Drawer */}
                {showContextPanel && (
                  <aside className="page-context-sidepanel" aria-label="Page Context & Backlinks">
                    <div className="context-panel-header">
                      <div className="context-panel-tabs">
                        <button
                          type="button"
                          className={`context-tab-btn ${contextPanelTab === 'backlinks' ? 'active' : ''}`}
                          onClick={() => setContextPanelTab('backlinks')}
                          title="Cross-Page Knowledge Graph & Backlinks"
                        >
                          🔗 Backlinks
                        </button>
                        <button
                          type="button"
                          className={`context-tab-btn ${contextPanelTab === 'resources' ? 'active' : ''}`}
                          onClick={() => setContextPanelTab('resources')}
                          title="Attached Resource Links"
                        >
                          📎 Resources
                        </button>
                        <button
                          type="button"
                          className={`context-tab-btn ${contextPanelTab === 'details' ? 'active' : ''}`}
                          onClick={() => setContextPanelTab('details')}
                          title="Page Nesting & Attributes"
                        >
                          ℹ️ Details
                        </button>
                      </div>
                      <button
                        type="button"
                        className="context-panel-close-btn"
                        onClick={() => setShowContextPanel(false)}
                        title="Close Context Panel (Esc)"
                        aria-label="Close Context Panel"
                      >
                        ✕
                      </button>
                    </div>

                    <div className="context-panel-body">
                      {contextPanelTab === 'backlinks' && (
                        <div className="context-tab-content">
                          <PageBacklinks
                            key={`backlinks-${selectedPage.id}`}
                            pageId={selectedPage.id}
                            pageTitle={selectedPage.title}
                            sessionToken={sessionToken || undefined}
                            accentColor={currentModeInfo.color}
                            onNavigateToPage={(targetPageId, targetMode) => {
                              if (targetMode !== activeMode) {
                                handleModeSwitch(targetMode)
                              }
                              const target = pages.find((p) => p.id === targetPageId)
                              if (target) {
                                setSelectedPage(target)
                              }
                            }}
                          />
                        </div>
                      )}

                      {contextPanelTab === 'resources' && (
                        <div className="context-tab-content">
                          <ResourceLinks
                            key={selectedPage.id}
                            pageId={selectedPage.id}
                            sessionToken={sessionToken || undefined}
                            accentColor={currentModeInfo.color}
                          />
                        </div>
                      )}

                      {contextPanelTab === 'details' && (
                        <div className="context-tab-content page-attributes-panel-side">
                          <h4>Page Details & Nesting</h4>

                          <div className="attr-group">
                            <label htmlFor="attr-parent-page">Parent Page:</label>
                            <select
                              id="attr-parent-page"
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

                          <div className="attr-group">
                            <label htmlFor="attr-page-mode">Mode:</label>
                            <select
                              id="attr-page-mode"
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

                          <div className="attr-group">
                            <span className="attr-label">Created Date:</span>
                            <span className="attr-value">{new Date(selectedPage.created_at).toLocaleDateString()}</span>
                          </div>

                          <div className="attr-group">
                            <span className="attr-label">Status:</span>
                            <span className="attr-value">{selectedPage.pinned ? '📌 Pinned to shortcuts' : 'Standard page'}</span>
                          </div>

                          <div className="attr-actions-group">
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setShowRevisionsModal(true)}
                            >
                              ⏱️ Open Revision History
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </aside>
                )}
              </div>
            </div>
          )}

          {/* AUTOMATIONS (PHASE 6) */}
          {activeSection === 'automations' && !selectedPage && (
            <AutomationsManager
              sessionToken={sessionToken}
              activeMode={activeMode}
              pages={pages}
              deadlines={deadlines}
              onRefreshData={() => {
                loadPages()
                fetchWorkspaceDeadlines(sessionToken || undefined).then(setDeadlines).catch(() => { })
                fetchWorkspaceTasks(sessionToken || undefined).then(setTasks).catch(() => { })
                fetchWorkspaceRecipes('all', sessionToken || undefined).then(setRecipes).catch(() => { })
              }}
              onModeSwitch={handleModeSwitch}
              onSelectPage={handleSelectPageWithModeSync}
              notify={(msg, type) => {
                if (type === 'error') {
                  alert(`Error: ${msg}`)
                } else if (type === 'warning') {
                  alert(`Warning: ${msg}`)
                } else {
                  console.log(`[Notification ${type}]:`, msg)
                }
              }}
              initialOpenCreate={initialOpenCreateRecipe}
              onResetInitialOpenCreate={() => setInitialOpenCreateRecipe(false)}
            />
          )}

          {/* BLUEPRINTS (PHASE 7) */}
          {activeSection === 'blueprints' && !selectedPage && (
            <BlueprintsManager
              sessionToken={sessionToken}
              activeMode={activeMode}
              pages={pages}
              interfaceSettings={interfaceSettings}
              onRefreshData={() => {
                loadPages()
                fetchWorkspaceBlueprints('all', sessionToken || undefined).then(setBlueprints).catch(() => { })
                fetchInterfaceSettings(sessionToken || undefined).then(setInterfaceSettings).catch(() => { })
              }}
              onModeSwitch={handleModeSwitch}
              notify={(msg, type) => {
                if (type === 'error') {
                  alert(`Error: ${msg}`)
                } else if (type === 'warning') {
                  alert(`Warning: ${msg}`)
                } else {
                  console.log(`[Notification ${type}]:`, msg)
                }
              }}
              initialOpenCreate={initialOpenCreateBlueprint}
              onResetInitialOpenCreate={() => setInitialOpenCreateBlueprint(false)}
            />
          )}

          {/* SETTINGS SECTION */}
          {activeSection === 'settings' && !selectedPage && (
            <div className="settings-view">
              <div className="settings-header-nav">
                <button
                  type="button"
                  className="settings-back-btn"
                  onClick={() => {
                    setActiveSection('home')
                    setSelectedPage(null)
                  }}
                  title="Return to Workspace Dashboard"
                >
                  ← Back to Workspace
                </button>
              </div>
              <h1>Settings & Account</h1>
              <p className="section-subtext">Manage your workspace, personal interface, and authentication</p>

              <div className="settings-grid">
                {/* Interface Settings Card */}
                <div className="settings-card">
                  <h3>Modes & Interface Settings</h3>
                  <div className="setting-row">
                    <span className="setting-label">Active Mode</span>
                    <span className="setting-value" style={{ color: currentModeInfo.color, fontWeight: 600 }}>
                      {currentModeInfo.icon} {currentModeInfo.label}
                    </span>
                  </div>
                  <div className="setting-row">
                    <span className="setting-label">Supported Modes</span>
                    <span className="setting-value">Work, Personal, Study, Projects</span>
                  </div>
                  <div className="setting-row">
                    <span className="setting-label">Dashboard Widgets</span>
                    <span className="setting-value">
                      {currentDashboardLayout.widgets?.filter((w) => w.enabled)?.length || 5} active in {currentModeInfo.label}
                    </span>
                  </div>
                  <div className="setting-row">
                    <span className="setting-label">Sidebar Sections</span>
                    <span className="setting-value">
                      {sidebarSections.filter((s) => s.visible).length} visible in {currentModeInfo.label}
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
                      Customize {currentModeInfo.label} Sidebar
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={handleResetDashboardLayout}
                    >
                      Reset {currentModeInfo.label} Dashboard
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
                    <span className="setting-value status-online">Phase 4: Modes</span>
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
          modeName={currentModeInfo.label}
          modeColor={currentModeInfo.color}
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

      {/* PHASE 5: COMMAND PALETTE */}
      <CommandPalette
        isOpen={showCommandPalette}
        onClose={() => setShowCommandPalette(false)}
        context={actionContext}
        registry={actionRegistry}
        initialQuery={commandPaletteQuery}
      />

      {/* PHASE 5: CREATE TARGET MILESTONE / DEADLINE MODAL */}
      {showNewDeadlineModal && (
        <div className="modal-backdrop" onClick={() => setShowNewDeadlineModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Add Target Milestone / Task</h3>
              <button
                type="button"
                className="modal-close"
                onClick={() => setShowNewDeadlineModal(false)}
              >
                ✕
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault()
                if (!newDeadlineTitle.trim() || !newDeadlineDueDate) return
                await handleAddDeadline(newDeadlineTitle.trim(), newDeadlineDueDate, newDeadlineMode)
                setShowNewDeadlineModal(false)
              }}
              className="modal-form"
            >
              <div className="form-group">
                <label htmlFor="deadline-title">Milestone Title</label>
                <input
                  id="deadline-title"
                  type="text"
                  placeholder="e.g., Deploy Production Build, Submit Literature Review..."
                  value={newDeadlineTitle}
                  onChange={(e) => setNewDeadlineTitle(e.target.value)}
                  required
                  autoFocus
                  className="modal-input"
                />
              </div>

              <div className="form-group">
                <label htmlFor="deadline-date">Target Due Date</label>
                <input
                  id="deadline-date"
                  type="date"
                  value={newDeadlineDueDate}
                  onChange={(e) => setNewDeadlineDueDate(e.target.value)}
                  required
                  className="modal-input"
                />
              </div>

              <div className="form-group">
                <label>Mode</label>
                <div className="modal-mode-select">
                  {MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={`modal-mode-pill ${newDeadlineMode === m.id ? 'active' : ''}`}
                      onClick={() => setNewDeadlineMode(m.id)}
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
                  onClick={() => setShowNewDeadlineModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="primary-btn"
                  disabled={!newDeadlineTitle.trim() || !newDeadlineDueDate}
                >
                  Create Milestone
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Phase 8: Natural Language & Voice Assistant Modal */}
      <NaturalLanguageAssistant
        isOpen={showAssistantModal}
        onClose={() => {
          setShowAssistantModal(false)
          setAssistantAutoListen(false)
        }}
        context={actionContext}
        activeMode={activeMode}
        sessionToken={sessionToken}
        pages={pages}
        deadlines={deadlines}
        recipes={recipes}
        blueprints={blueprints}
        onRefreshData={() => {
          loadPages()
          fetchWorkspaceDeadlines(sessionToken || undefined).then(setDeadlines).catch(() => { })
          fetchWorkspaceTasks(sessionToken || undefined).then(setTasks).catch(() => { })
          fetchWorkspaceRecipes('all', sessionToken || undefined).then(setRecipes).catch(() => { })
          fetchWorkspaceBlueprints('all', sessionToken || undefined).then(setBlueprints).catch(() => { })
          fetchInterfaceSettings(sessionToken || undefined).then(setInterfaceSettings).catch(() => { })
        }}
        initialPrompt={assistantInitialPrompt}
        autoListen={assistantAutoListen}
      />

      {/* Phase 9: Page Revisions Modal */}
      {selectedPage && (
        <PageRevisionsModal
          isOpen={showRevisionsModal}
          onClose={() => setShowRevisionsModal(false)}
          pageId={selectedPage.id}
          pageTitle={selectedPage.title}
          sessionToken={sessionToken || undefined}
          accentColor={currentModeInfo.color}
          onRevisionRestored={() => {
            setRevisionsVersion((v) => v + 1)
            loadPages()
          }}
          notify={(msg, type) => {
            console.log(`[${type || 'info'}] ${msg}`)
          }}
        />
      )}

      {/* Phase 9: Workspace Analytics & Momentum Matrix Modal */}
      <WorkspaceAnalyticsModal
        isOpen={showAnalyticsModal}
        onClose={() => setShowAnalyticsModal(false)}
        sessionToken={sessionToken || undefined}
        accentColor={currentModeInfo.color}
        onSwitchMode={(mode) => handleModeSwitch(mode)}
        onOpenAutomations={() => {
          setActiveSection('automations')
          setSelectedPage(null)
        }}
        onOpenBlueprints={() => {
          setActiveSection('blueprints')
          setSelectedPage(null)
        }}
      />
    </div>
  )
}
