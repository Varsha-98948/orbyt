import React, { useState, useEffect, useCallback, useMemo } from 'react'
import {
  type WorkspaceBlueprint,
  type BlueprintShare,
  type InterfaceSettings,
  type WorkspacePage,
  type OrbytMode,
  type ExportedBlueprintFile,
  fetchWorkspaceBlueprints,
  fetchWorkspaceBlueprint,
  createWorkspaceBlueprint,
  updateWorkspaceBlueprint,
  duplicateWorkspaceBlueprint,
  deleteWorkspaceBlueprint,
  shareWorkspaceBlueprint,
  revokeWorkspaceBlueprintShare,
  applyWorkspaceBlueprint,
  importWorkspaceBlueprint,
} from '../lib/api'

interface BlueprintsManagerProps {
  sessionToken?: string | null
  activeMode: OrbytMode
  interfaceSettings: InterfaceSettings | null
  pages: WorkspacePage[]
  onRefreshData?: () => void
  onModeSwitch?: (mode: OrbytMode) => Promise<void> | void
  notify?: (message: string, type?: 'info' | 'success' | 'warning' | 'error') => void
  initialOpenCreate?: boolean
  onResetInitialOpenCreate?: () => void
}

const MODES: { id: OrbytMode; label: string; icon: string; color: string }[] = [
  { id: 'Work', label: 'Work', icon: '💼', color: '#38bdf8' },
  { id: 'Personal', label: 'Personal', icon: '🪐', color: '#a855f7' },
  { id: 'Study', label: 'Study', icon: '📚', color: '#3b82f6' },
  { id: 'Projects', label: 'Projects', icon: '🛠️', color: '#10b981' },
]

const CURATED_PRESETS: Array<{
  name: string
  description: string
  target_mode: OrbytMode
  config: WorkspaceBlueprint['config']
  include_content: boolean
  content_bundle?: WorkspaceBlueprint['content_bundle']
}> = [
  {
    name: 'Executive Work Dashboard',
    description: 'High-leverage layout for professionals: recent pages, upcoming milestones, and task tracking.',
    target_mode: 'Work',
    config: {
      dashboard_layout: {
        widgets: [
          { id: 'w-deadlines', type: 'deadlines', title: 'Target Milestones', enabled: true, settings: {} },
          { id: 'w-tasks', type: 'tasks', title: 'Actionable Tasks', enabled: true, settings: { limit: 8 } },
          { id: 'w-recent', type: 'recent_pages', title: 'Recent Briefs', enabled: true, settings: { limit: 6 } },
        ],
      },
      sidebar_preferences: {
        sections: [
          { id: 'nav_home', label: 'Home', visible: true, locked: true },
          { id: 'nav_pages', label: 'Pages Explorer', visible: true },
          { id: 'quick_pinned', label: 'Pinned Shortcuts', visible: true },
          { id: 'nav_automations', label: 'Automations', visible: true },
          { id: 'nav_blueprints', label: 'Blueprints', visible: true },
          { id: 'nav_settings', label: 'Settings', visible: true },
        ],
      },
    },
    include_content: false,
  },
  {
    name: 'Research & Knowledge Lab',
    description: 'Optimized for study, deep research, and literature review notes.',
    target_mode: 'Study',
    config: {
      dashboard_layout: {
        widgets: [
          { id: 'w-pinned', type: 'pinned_pages', title: 'Core References', enabled: true, settings: {} },
          { id: 'w-recent', type: 'recent_pages', title: 'Recent Research Notes', enabled: true, settings: { limit: 8 } },
          { id: 'w-tasks', type: 'tasks', title: 'Reading Queue', enabled: true, settings: { limit: 5 } },
        ],
      },
      sidebar_preferences: {
        sections: [
          { id: 'nav_home', label: 'Home', visible: true, locked: true },
          { id: 'pages_tree', label: 'Knowledge Tree', visible: true },
          { id: 'quick_pinned', label: 'Essential Papers', visible: true },
          { id: 'nav_pages', label: 'Pages', visible: true },
          { id: 'nav_settings', label: 'Settings', visible: true },
        ],
      },
    },
    include_content: false,
  },
  {
    name: 'Engineering Systems Command',
    description: 'Developer workspace setup with project shortcuts, technical roadmaps, and sprint deliverables.',
    target_mode: 'Projects',
    config: {
      dashboard_layout: {
        widgets: [
          { id: 'w-shortcuts', type: 'project_shortcuts', title: 'External Repos & Docs', enabled: true, settings: {} },
          { id: 'w-deadlines', type: 'deadlines', title: 'Sprint Releases', enabled: true, settings: {} },
          { id: 'w-tasks', type: 'tasks', title: 'Active PRs & Backlog', enabled: true, settings: {} },
        ],
      },
      sidebar_preferences: {
        sections: [
          { id: 'nav_home', label: 'Dashboard', visible: true, locked: true },
          { id: 'nav_pages', label: 'Architecture Docs', visible: true },
          { id: 'nav_automations', label: 'Automations', visible: true },
          { id: 'nav_blueprints', label: 'Blueprints', visible: true },
          { id: 'nav_settings', label: 'Settings', visible: true },
        ],
      },
    },
    include_content: false,
  },
]

export function BlueprintsManager({
  sessionToken,
  activeMode,
  interfaceSettings,
  pages,
  onRefreshData,
  onModeSwitch,
  notify,
  initialOpenCreate = false,
  onResetInitialOpenCreate,
}: BlueprintsManagerProps) {
  const [blueprints, setBlueprints] = useState<WorkspaceBlueprint[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [library, setLibrary] = useState<'ready' | 'saved'>('ready')
  const [selectedFilterMode, setSelectedFilterMode] = useState<OrbytMode | 'all'>('all')

  // Create / Edit Modal State
  const [showBuilderModal, setShowBuilderModal] = useState(false)
  const [editingBlueprintId, setEditingBlueprintId] = useState<string | null>(null)
  const [builderName, setBuilderName] = useState('')
  const [builderDesc, setBuilderDesc] = useState('')
  const [builderMode, setBuilderMode] = useState<OrbytMode>(activeMode)
  const [builderPresetConfig, setBuilderPresetConfig] = useState<WorkspaceBlueprint['config'] | null>(null)
  const [builderIncludeContent, setBuilderIncludeContent] = useState(false)
  const [selectedPageIdsForContent, setSelectedPageIdsForContent] = useState<string[]>([])
  const [savingBlueprint, setSavingBlueprint] = useState(false)
  const [builderError, setBuilderError] = useState<string | null>(null)

  // Preview & Apply Modal State
  const [previewBlueprint, setPreviewBlueprint] = useState<WorkspaceBlueprint | null>(null)
  const [applyOptionMode, setApplyOptionMode] = useState(true)
  const [applyOptionDashboard, setApplyOptionDashboard] = useState(true)
  const [applyOptionSidebar, setApplyOptionSidebar] = useState(true)
  const [applyOptionModePrefs, setApplyOptionModePrefs] = useState(true)
  const [applyOptionContent, setApplyOptionContent] = useState(false)
  const [applying, setApplying] = useState(false)
  const [applyStage, setApplyStage] = useState<'review' | 'select' | 'confirm'>('review')
  const [applyFeedback, setApplyFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  // Sharing Modal State
  const [sharingBlueprint, setSharingBlueprint] = useState<WorkspaceBlueprint | null>(null)
  const [sharesList, setSharesList] = useState<BlueprintShare[]>([])
  const [shareEmail, setShareEmail] = useState('')
  const [sharePermission, setSharePermission] = useState<'view' | 'edit'>('view')
  const [sharingLoading, setSharingLoading] = useState(false)
  const [shareError, setShareError] = useState<string | null>(null)

  // Close modals on Escape key
  useEffect(() => {
    if (!previewBlueprint && !sharingBlueprint && !showBuilderModal) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (sharingBlueprint) {
          setSharingBlueprint(null)
        } else if (previewBlueprint) {
          setPreviewBlueprint(null)
        } else if (showBuilderModal) {
          setShowBuilderModal(false)
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [previewBlueprint, sharingBlueprint, showBuilderModal])

  // Load Blueprints
  const loadBlueprints = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const modeParam = selectedFilterMode === 'all' ? undefined : selectedFilterMode
      const data = await fetchWorkspaceBlueprints(modeParam, sessionToken || undefined)
      setBlueprints(data)
    } catch (err) {
      console.error('Failed to load blueprints:', err)
      setLoadError(err instanceof Error ? err.message : 'Could not load saved setups.')
    } finally {
      setLoading(false)
    }
  }, [selectedFilterMode, sessionToken])

  useEffect(() => {
    loadBlueprints()
  }, [loadBlueprints])

  // Open Create Modal
  const handleOpenCreateModal = useCallback((prefillPreset?: typeof CURATED_PRESETS[0]) => {
    setEditingBlueprintId(null)
    setBuilderError(null)
    if (prefillPreset) {
      setBuilderName(prefillPreset.name)
      setBuilderDesc(prefillPreset.description)
      setBuilderMode(prefillPreset.target_mode)
      setBuilderPresetConfig(prefillPreset.config)
      setBuilderIncludeContent(false)
      setSelectedPageIdsForContent([])
    } else {
      setBuilderName(`My ${activeMode} Blueprint`)
      setBuilderDesc(`Captured workspace configuration for ${activeMode} mode`)
      setBuilderMode(activeMode)
      setBuilderPresetConfig(null)
      setBuilderIncludeContent(false)
      setSelectedPageIdsForContent([])
    }
    setShowBuilderModal(true)
  }, [activeMode])

  useEffect(() => {
    if (initialOpenCreate) {
      setLibrary('saved')
      handleOpenCreateModal()
      onResetInitialOpenCreate?.()
    }
  }, [handleOpenCreateModal, initialOpenCreate, onResetInitialOpenCreate])

  // Open Edit Modal
  const handleOpenEditModal = (bp: WorkspaceBlueprint) => {
    if (bp.user_permission === 'view') {
      notify?.('You have view-only permission for this shared blueprint. You can duplicate it to make edits.', 'info')
      return
    }
    setEditingBlueprintId(bp.id)
    setBuilderError(null)
    setBuilderName(bp.name)
    setBuilderDesc(bp.description || '')
    setBuilderMode(bp.target_mode)
    setBuilderIncludeContent(bp.include_content)
    setSelectedPageIdsForContent([])
    setShowBuilderModal(true)
  }

  // Save Blueprint
  const handleSaveBlueprint = async (e: React.FormEvent) => {
    e.preventDefault()
    setBuilderError(null)

    if (!builderName.trim()) {
      setBuilderError('Blueprint name is required.')
      return
    }

    setSavingBlueprint(true)
    try {
      // Build safe configuration payload from current interface settings
      const safeConfig: WorkspaceBlueprint['config'] = {
        ...(builderPresetConfig || {}),
        dashboard_layout: builderPresetConfig?.dashboard_layout || interfaceSettings?.dashboard_layout || { widgets: [] },
        sidebar_preferences: builderPresetConfig?.sidebar_preferences || interfaceSettings?.sidebar_preferences || { sections: [] },
        mode_preferences: builderPresetConfig?.mode_preferences || interfaceSettings?.mode_preferences || {},
        custom_shortcuts: builderPresetConfig?.custom_shortcuts || interfaceSettings?.custom_shortcuts || [],
      }

      // Build content bundle if explicitly selected
      let contentBundle: WorkspaceBlueprint['content_bundle'] = { pages: [] }
      if (builderIncludeContent && selectedPageIdsForContent.length > 0) {
        const selectedPages = pages.filter((p) => selectedPageIdsForContent.includes(p.id))
        contentBundle = {
          pages: selectedPages.map((p) => ({
            title: p.title,
            icon: p.icon,
            blocks: [
              {
                type: 'paragraph',
                content: p.content || '',
              },
            ],
          })),
        }
      }

      const payload: Partial<WorkspaceBlueprint> = {
        name: builderName.trim(),
        description: builderDesc.trim(),
        target_mode: builderMode,
        config: safeConfig,
        include_content: builderIncludeContent,
        content_bundle: contentBundle,
      }

      if (editingBlueprintId) {
        await updateWorkspaceBlueprint(editingBlueprintId, payload, sessionToken || undefined)
        notify?.(`Blueprint "${builderName.trim()}" updated successfully.`, 'success')
      } else {
        await createWorkspaceBlueprint(payload, sessionToken || undefined)
        notify?.(`Blueprint "${builderName.trim()}" created successfully.`, 'success')
      }

      setShowBuilderModal(false)
      loadBlueprints()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save blueprint'
      setBuilderError(msg)
    } finally {
      setSavingBlueprint(false)
    }
  }

  // Duplicate Blueprint
  const handleDuplicate = async (bp: WorkspaceBlueprint, e: React.MouseEvent) => {
    e.stopPropagation()
    try {
      const dup = await duplicateWorkspaceBlueprint(bp.id, sessionToken || undefined)
      notify?.(`Duplicated blueprint as "${dup.name}".`, 'success')
      loadBlueprints()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to duplicate blueprint'
      notify?.(msg, 'error')
    }
  }

  // Delete Blueprint (Owner only)
  const handleDelete = async (bp: WorkspaceBlueprint, e: React.MouseEvent) => {
    e.stopPropagation()
    if (bp.user_permission !== 'owner') {
      notify?.('Only the owner can delete this blueprint.', 'error')
      return
    }
    if (!window.confirm(`Are you sure you want to delete the blueprint "${bp.name}"?`)) {
      return
    }
    try {
      await deleteWorkspaceBlueprint(bp.id, sessionToken || undefined)
      setBlueprints((prev) => prev.filter((b) => b.id !== bp.id))
      notify?.(`Blueprint "${bp.name}" deleted.`, 'info')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to delete blueprint'
      notify?.(msg, 'error')
    }
  }

  // Open Preview Modal
  const handleOpenPreview = (bp: WorkspaceBlueprint, e: React.MouseEvent) => {
    e.stopPropagation()
    setApplyFeedback(null)
    setApplyStage('review')
    setPreviewBlueprint(bp)
    setApplyOptionMode(true)
    setApplyOptionDashboard(true)
    setApplyOptionSidebar(true)
    setApplyOptionModePrefs(true)
    setApplyOptionContent(false) // Content is always unchecked by default for safety
  }

  // Apply Blueprint
  const handleApplyBlueprint = async () => {
    if (!previewBlueprint) return
    if (!interfaceSettings) {
      setApplyFeedback({ type: 'error', message: 'Workspace settings have not loaded. This setup cannot be applied safely yet.' })
      return
    }
    setApplying(true)
    try {
      const res = await applyWorkspaceBlueprint(
        previewBlueprint.id,
        {
          apply_mode: applyOptionMode,
          apply_dashboard: applyOptionDashboard,
          apply_sidebar: applyOptionSidebar,
          apply_mode_prefs: applyOptionModePrefs,
          apply_content: applyOptionContent,
        },
        sessionToken || undefined
      )

      if (applyOptionMode && res.appliedMode && onModeSwitch) {
        await onModeSwitch(res.appliedMode)
      }

      onRefreshData?.()
      setApplyFeedback({ type: 'success', message: res.message || `“${previewBlueprint.name}” was applied.` })
      setPreviewBlueprint(null)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to apply blueprint'
      setApplyFeedback({ type: 'error', message: msg })
    } finally {
      setApplying(false)
    }
  }

  // Export Blueprint to JSON
  const handleExport = (bp: WorkspaceBlueprint, e: React.MouseEvent) => {
    e.stopPropagation()
    try {
      const exportFile: ExportedBlueprintFile = {
        format: 'orbyt-blueprint',
        version: 1,
        exported_at: new Date().toISOString(),
        blueprint: {
          name: bp.name,
          description: bp.description,
          target_mode: bp.target_mode,
          config: bp.config,
          include_content: bp.include_content,
          content_bundle: bp.content_bundle,
        },
      }

      const jsonStr = JSON.stringify(exportFile, null, 2)
      const blob = new Blob([jsonStr], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      const sanitizedFilename = bp.name.toLowerCase().replace(/[^a-z0-9_-]/g, '_')
      a.href = url
      a.download = `${sanitizedFilename}-orbyt-blueprint.json`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)

      notify?.(`Exported blueprint "${bp.name}" as JSON.`, 'success')
    } catch (err) {
      console.error('Export error:', err)
      notify?.('Failed to export blueprint', 'error')
    }
  }

  // Import Blueprint from JSON
  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    if (!file.name.endsWith('.json')) {
      notify?.('Please select a valid .json blueprint file.', 'error')
      return
    }

    if (file.size > 500000) {
      notify?.('Blueprint file exceeds size limit (500KB max).', 'error')
      return
    }

    try {
      const text = await file.text()
      const imported = await importWorkspaceBlueprint(text, sessionToken || undefined)
      notify?.(`Successfully imported blueprint "${imported.name}"!`, 'success')
      loadBlueprints()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to import blueprint file'
      notify?.(msg, 'error')
    } finally {
      e.target.value = ''
    }
  }

  // Open Sharing Modal (Owner only)
  const handleOpenSharing = async (bp: WorkspaceBlueprint, e: React.MouseEvent) => {
    e.stopPropagation()
    if (bp.user_permission !== 'owner') {
      notify?.('Only the owner can manage sharing permissions.', 'error')
      return
    }
    setSharingBlueprint(bp)
    setShareEmail('')
    setSharePermission('view')
    setShareError(null)
    setSharingLoading(true)

    try {
      const res = await fetchWorkspaceBlueprint(bp.id, sessionToken || undefined)
      setSharesList(res.shares || [])
    } catch (err) {
      console.error('Failed to load blueprint shares:', err)
      setSharesList([])
    } finally {
      setSharingLoading(false)
    }
  }

  // Add Share
  const handleAddShare = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!sharingBlueprint) return
    setShareError(null)

    if (!shareEmail.trim() || !shareEmail.includes('@')) {
      setShareError('Please enter a valid user email address.')
      return
    }

    try {
      const newShare = await shareWorkspaceBlueprint(
        sharingBlueprint.id,
        { email: shareEmail.trim(), permission: sharePermission },
        sessionToken || undefined
      )
      setSharesList((prev) => {
        const filtered = prev.filter((s) => s.shared_with_email !== newShare.shared_with_email)
        return [...filtered, newShare]
      })
      setShareEmail('')
      notify?.(`Shared blueprint with ${newShare.shared_with_email} (${newShare.permission}).`, 'success')
      loadBlueprints()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to share blueprint'
      setShareError(msg)
    }
  }

  // Revoke Share
  const handleRevokeShare = async (shareId: string) => {
    if (!sharingBlueprint) return
    try {
      await revokeWorkspaceBlueprintShare(sharingBlueprint.id, shareId, sessionToken || undefined)
      setSharesList((prev) => prev.filter((s) => s.id !== shareId))
      notify?.('Revoked sharing access.', 'info')
      loadBlueprints()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to revoke share'
      notify?.(msg, 'error')
    }
  }

  const filteredBlueprints = useMemo(() => {
    if (selectedFilterMode === 'all') return blueprints
    return blueprints.filter((b) => b.target_mode === selectedFilterMode)
  }, [blueprints, selectedFilterMode])

  const previewWidgets = previewBlueprint
    ? applyOptionDashboard && previewBlueprint.config?.dashboard_layout
      ? previewBlueprint.config?.dashboard_layout?.widgets || []
      : interfaceSettings?.mode_preferences?.[previewBlueprint.target_mode]?.dashboard_layout?.widgets || interfaceSettings?.dashboard_layout?.widgets || []
    : []
  const previewSidebarSections = previewBlueprint
    ? applyOptionSidebar && previewBlueprint.config?.sidebar_preferences
      ? previewBlueprint.config?.sidebar_preferences?.sections || []
      : interfaceSettings?.sidebar_preferences?.sections || []
    : []
  const previewWillApplyDashboard = Boolean(applyOptionDashboard && previewBlueprint?.config?.dashboard_layout)
  const previewWillApplySidebar = Boolean(applyOptionSidebar && previewBlueprint?.config?.sidebar_preferences)
  const previewModeSettings = Object.keys(previewBlueprint?.config?.mode_preferences || {})
  const previewPages = previewBlueprint?.include_content ? previewBlueprint.content_bundle?.pages || [] : []
  const applyModeChange = Boolean(applyOptionMode && previewBlueprint?.target_mode && previewBlueprint.target_mode !== activeMode)
  const selectedChangeCount = [applyModeChange, previewWillApplyDashboard, previewWillApplySidebar, applyOptionModePrefs && previewModeSettings.length > 0, applyOptionContent && previewBlueprint?.include_content && (previewBlueprint.content_bundle?.pages?.length || 0) > 0].filter(Boolean).length
  const applyActionLabel = selectedChangeCount === 1 && previewWillApplyDashboard
    ? 'Replace dashboard layout'
    : selectedChangeCount === 1 && previewWillApplySidebar
      ? 'Replace shared navigation'
      : selectedChangeCount === 1 && applyOptionModePrefs && previewModeSettings.length > 0
        ? 'Replace mode settings'
        : selectedChangeCount === 1 && applyOptionContent
          ? 'Add page copies'
      : selectedChangeCount === 1 && applyModeChange
            ? 'Switch mode'
            : 'Confirm and apply selected changes'

  return (
    <div className="blueprints-manager blueprints-v2">
      <header className="bp-page-header">
        <div>
          <span className="bp-eyebrow">WORKSPACE SETUPS</span>
          <h1>Blueprints</h1>
          <p>Start from a ready-made layout or reuse a setup you saved.</p>
        </div>
        <button type="button" className="bp-primary-action" onClick={() => { setLibrary('saved'); handleOpenCreateModal() }}>
          <span aria-hidden="true">＋</span> Save current setup
        </button>
      </header>
      {applyFeedback && <div className={`bp-feedback bp-feedback-${applyFeedback.type}`} role={applyFeedback.type === 'error' ? 'alert' : 'status'}><span>{applyFeedback.type === 'success' ? '✓' : '!'}</span>{applyFeedback.message}<button type="button" aria-label="Dismiss message" onClick={() => setApplyFeedback(null)}>×</button></div>}

      <nav className="bp-library-tabs" aria-label="Blueprint libraries">
        <button type="button" className={library === 'ready' ? 'active' : ''} aria-current={library === 'ready' ? 'page' : undefined} onClick={() => setLibrary('ready')}>
          Ready-made <span>{CURATED_PRESETS.length}</span>
        </button>
        <button type="button" className={library === 'saved' ? 'active' : ''} aria-current={library === 'saved' ? 'page' : undefined} onClick={() => setLibrary('saved')}>
          Saved setups <span>{blueprints.length}</span>
        </button>
      </nav>

      {library === 'ready' ? (
        <section className="bp-library-panel" aria-label="Ready-made setups">
          <div className="bp-section-heading">
            <div><h2>Ready-made setups</h2><p>Choose a starting point, then tailor and save it for your workspace.</p></div>
          </div>
          <div className="bp-template-list">
            {CURATED_PRESETS.map((preset) => {
              const modeInfo = MODES.find((m) => m.id === preset.target_mode) || MODES[0]
              const widgets = preset.config.dashboard_layout?.widgets || []
              return (
                <article key={preset.name} className="bp-template-card">
                  <div className="bp-template-topline"><span className="bp-mode-pill" style={{ '--mode-color': modeInfo.color } as React.CSSProperties}>{modeInfo.icon} {modeInfo.label}</span><span className="bp-template-count">{widgets.length} dashboard widgets</span></div>
                  <div className="bp-template-main">
                    <div><h3>{preset.name}</h3><p>{preset.description}</p></div>
                    <div className="bp-mini-dashboard" aria-label={`Preview of ${preset.name}`}>
                      {widgets.map((widget, index) => <div className="bp-mini-widget" key={`${widget.id}-${index}`}><span>{widget.title}</span><i style={{ width: `${68 + (index % 3) * 12}%` }} /></div>)}
                    </div>
                  </div>
                  <div className="bp-template-footer"><span>Template · {modeInfo.label}</span><button type="button" className="bp-card-action" onClick={() => { setLibrary('saved'); handleOpenCreateModal(preset) }}>Customize setup <span aria-hidden="true">→</span></button></div>
                </article>
              )
            })}
          </div>
        </section>
      ) : (
        <section className="bp-library-panel" aria-label="Saved setups">
          <div className="bp-section-heading bp-saved-heading">
            <div><h2>Saved setups</h2><p>Your reusable workspace layouts and shared Blueprints.</p></div>
            <div className="bp-saved-controls">
              <label className="bp-filter-label" htmlFor="bpModeFilterSelect">Mode</label>
              <select id="bpModeFilterSelect" value={selectedFilterMode} onChange={(e) => setSelectedFilterMode(e.target.value as OrbytMode | 'all')} className="blueprints-select">
                <option value="all">All modes</option>{MODES.map((m) => <option key={m.id} value={m.id}>{m.icon} {m.label}</option>)}
              </select>
              <label className="bp-import-action">Import<input type="file" accept=".json" onChange={handleImportFile} /></label>
              <button type="button" className="bp-secondary-action" onClick={() => handleOpenCreateModal()}>＋ Create</button>
            </div>
          </div>

          {loading && blueprints.length === 0 ? (
            <div className="bp-state-panel"><span className="spinner" /><p>Loading saved setups…</p></div>
          ) : loadError ? (
            <div className="bp-state-panel bp-error-state"><span className="bp-state-mark">!</span><h3>Saved setups didn’t load</h3><p>{loadError}</p><button type="button" className="bp-secondary-action" onClick={loadBlueprints}>Try again</button></div>
          ) : filteredBlueprints.length === 0 ? (
            <div className="bp-state-panel bp-empty-state"><span className="bp-state-mark">◇</span><h3>{blueprints.length ? `No setups for ${selectedFilterMode}` : 'Nothing saved yet'}</h3><p>{blueprints.length ? 'Choose another mode to see its setups.' : 'Save your current workspace setup or import a Blueprint to see it here.'}</p><div><button type="button" className="bp-primary-action" onClick={() => handleOpenCreateModal()}>Save current setup</button><label className="bp-import-action">Import<input type="file" accept=".json" onChange={handleImportFile} /></label></div></div>
          ) : (
          <div className="blueprints-grid bp-saved-grid">
            {filteredBlueprints.map((bp) => {
              const modeInfo = MODES.find((m) => m.id === bp.target_mode) || MODES[0]
              const includedWidgets = bp.config?.dashboard_layout?.widgets || []
              const allNavItems = bp.config?.sidebar_preferences?.sections || []
              const visibleNavItems = allNavItems.filter((section) => section.visible)
              const includedPages = bp.include_content ? bp.content_bundle?.pages || [] : []
              const summaryParts = [
                includedWidgets.length > 0 && `${includedWidgets.length} dashboard widgets`,
                allNavItems.length > 0 && 'shared navigation',
                includedPages.length > 0 && `${includedPages.length} starter page${includedPages.length === 1 ? '' : 's'}`,
              ].filter(Boolean)
              const cardSummary = bp.description?.trim() || (summaryParts.length ? `Includes ${summaryParts.join(', ')}.` : 'No description or included items saved.')
              const isOwner = bp.user_permission === 'owner'

              return (
                <article key={bp.id} className="blueprint-card bp-saved-card">
                  <div className="blueprint-card-header">
                    <div className="bp-mode-icon" style={{ backgroundColor: modeInfo.color }}>
                      {modeInfo.icon}
                    </div>
                    <div className="bp-title-box">
                      <h3 className="bp-name">{bp.name}</h3>
                    </div>
                  </div>

                  <div className="bp-card-meta">
                    <span style={{ '--mode-color': modeInfo.color } as React.CSSProperties}>{modeInfo.label}</span>
                    <span>v{bp.version}</span>
                    <span>{isOwner ? 'Owner' : `Shared · Can ${bp.user_permission === 'edit' ? 'edit' : 'view'}`}</span>
                  </div>
                  <p className="bp-desc">{cardSummary}</p>

                  <div className="bp-card-includes">
                    <span className="bp-card-includes-label">INCLUDES</span>
                    <div className="bp-card-content-list">
                      {includedWidgets.length > 0 && <div><span className="bp-content-count">{includedWidgets.length}</span><span className="bp-content-kind">Dashboard widgets</span><span className="bp-content-names">{includedWidgets.slice(0, 2).map((widget) => widget.title).filter(Boolean).join(' · ')}{includedWidgets.length > 2 ? ` +${includedWidgets.length - 2}` : ''}</span></div>}
                      {allNavItems.length > 0 && <div><span className="bp-content-count">{visibleNavItems.length}/{allNavItems.length}</span><span className="bp-content-kind">Nav visible / total</span><span className="bp-content-names">{visibleNavItems.slice(0, 2).map((section) => section.label).join(' · ') || 'All hidden'}{visibleNavItems.length > 2 ? ` +${visibleNavItems.length - 2}` : ''}{allNavItems.length > visibleNavItems.length ? ` · ${allNavItems.length - visibleNavItems.length} hidden` : ''}</span></div>}
                      {includedPages.length > 0 && <div><span className="bp-content-count">{includedPages.length}</span><span className="bp-content-kind">Starter page copies</span><span className="bp-content-names">{includedPages.slice(0, 2).map((page) => page.title).join(' · ')}{includedPages.length > 2 ? ` +${includedPages.length - 2}` : ''}</span></div>}
                      {summaryParts.length === 0 && <span className="bp-no-includes">No saved dashboard, navigation, or page content.</span>}
                    </div>
                  </div>

                  <div className="blueprint-card-footer bp-card-footer" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="btn-apply-blueprint bp-inspect-action"
                      onClick={(e) => handleOpenPreview(bp, e)}
                    >
                      Inspect setup <span aria-hidden="true">→</span>
                    </button>

                    <div className="bp-tool-actions" aria-label="Other Blueprint actions">
                      {isOwner && (
                        <button
                          type="button"
                          className="btn-icon-bp"
                          title="Manage sharing & permissions"
                          aria-label="Manage sharing and permissions"
                          onClick={(e) => handleOpenSharing(bp, e)}
                        >
                          Share
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-icon-bp"
                        title="Export blueprint as JSON file"
                          aria-label="Export Blueprint"
                        onClick={(e) => handleExport(bp, e)}
                      >
                          Export
                      </button>
                      <button
                        type="button"
                        className="btn-icon-bp"
                        title="Duplicate as new blueprint"
                          aria-label="Duplicate Blueprint"
                        onClick={(e) => handleDuplicate(bp, e)}
                      >
                          Duplicate
                      </button>
                      {bp.user_permission !== 'view' && (
                        <button
                          type="button"
                          className="btn-icon-bp"
                          title="Edit blueprint"
                          aria-label="Edit Blueprint"
                          onClick={() => handleOpenEditModal(bp)}
                        >
                          Edit
                        </button>
                      )}
                      {isOwner && (
                        <button
                          type="button"
                          className="btn-icon-bp danger"
                          title="Delete blueprint"
                          aria-label="Delete Blueprint"
                          onClick={(e) => handleDelete(bp, e)}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
          )}
        </section>
      )}

      {/* Preview & Apply Modal */}
      {previewBlueprint && (
        <div className="modal-overlay" onClick={() => setPreviewBlueprint(null)}>
          <div className="modal-content blueprint-preview-modal bp-preview-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="preview-header-title">
                <span className="preview-icon">{MODES.find((m) => m.id === previewBlueprint.target_mode)?.icon || '◇'}</span>
                <div>
                  <span className="bp-eyebrow">PREVIEW · {previewBlueprint.target_mode.toUpperCase()}</span>
                  <h2>{previewBlueprint.name}</h2>
                  <p className="preview-subtitle">
                    See what this setup changes before applying it.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setPreviewBlueprint(null)}
              >
                ✕
              </button>
            </div>

            <div className="modal-body preview-modal-body">
              <div className="bp-flow-steps"><span className={applyStage === 'review' ? 'current' : 'done'}>1&nbsp; Review</span><i /><span className={applyStage === 'select' ? 'current' : applyStage === 'confirm' ? 'done' : ''}>2&nbsp; Choose parts</span><i /><span className={applyStage === 'confirm' ? 'current' : ''}>3&nbsp; Confirm</span></div>
              {applyStage === 'review' ? <>
              {previewBlueprint.description && <p className="bp-preview-description">{previewBlueprint.description}</p>}

              <div className="bp-preview-canvas">
                <div className="bp-preview-canvas-head"><span>WORKSPACE PREVIEW</span><span>{previewBlueprint.target_mode} mode</span></div>
                <div className="bp-preview-layout">
                  <div className="bp-preview-rail">
                    <span className="bp-preview-rail-title">{MODES.find((m) => m.id === previewBlueprint.target_mode)?.label}</span>
                    {previewSidebarSections.filter((section) => section.visible).map((section) => <span key={section.id}>{section.label}</span>)}
                    {previewSidebarSections.filter((section) => section.visible).length === 0 && <span>Default navigation</span>}
                  </div>
                  <div className="bp-preview-widgets">
                    {previewWidgets.length ? previewWidgets.map((widget, idx) => (
                      <div className={`bp-preview-widget ${widget.enabled === false ? 'disabled' : ''}`} key={`${widget.id}-${idx}`}>
                        <span className="bp-preview-widget-dot" />
                        <strong>{widget.title || widget.type}</strong>
                        <small>{widget.enabled === false ? 'Off' : widget.type.replaceAll('_', ' ')}</small>
                      </div>
                    )) : <div className="bp-preview-no-widgets">No dashboard widgets in this selection.</div>}
                  </div>
                </div>
              </div>

              <div className="bp-preview-impact">
                <h3>What’s included</h3>
                <div className="bp-impact-row"><span>Mode</span><strong>{applyModeChange ? `Switch to ${previewBlueprint.target_mode}` : `Keep ${activeMode}`}</strong></div>
                <div className="bp-impact-row"><span>Dashboard</span><strong>{previewWillApplyDashboard ? `${previewWidgets.length} widgets from setup` : `${previewWidgets.length} current widgets kept`}</strong></div>
                <div className="bp-impact-row"><span>Shared navigation</span><strong>{previewWillApplySidebar ? `${previewSidebarSections.filter((section) => section.visible).length || 'Default'} visible items from setup` : 'Current navigation kept'}</strong></div>
                {previewModeSettings.length > 0 && <div className="bp-impact-row"><span>Other mode settings</span><strong>{applyOptionModePrefs ? `${previewModeSettings.length} saved mode settings` : 'Current settings kept'}</strong></div>}
                {previewBlueprint.include_content && (previewBlueprint.content_bundle?.pages?.length || 0) > 0 && <div className="bp-impact-row"><span>Starter pages</span><strong>{applyOptionContent ? `${previewBlueprint.content_bundle?.pages?.length} copies will be added` : `${previewBlueprint.content_bundle?.pages?.length} optional copies`}</strong></div>}
              </div>

              {applyFeedback?.type === 'error' && <div className="bp-inline-error" role="alert">{applyFeedback.message}</div>}

              </> : applyStage === 'select' ? <>
                <section className="bp-select-step" aria-labelledby="bp-select-title">
                  <div className="bp-confirm-heading"><span className="bp-confirm-icon">2</span><div><h3 id="bp-select-title">Choose what to apply</h3><p>Selected dashboard, navigation, and mode settings replace saved settings.</p></div></div>
                <div className="apply-checkboxes">
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={applyOptionMode}
                      disabled={previewBlueprint.target_mode === activeMode}
                      onChange={(e) => setApplyOptionMode(e.target.checked)}
                    />
                    <span>{previewBlueprint.target_mode === activeMode ? `Active mode is already ${activeMode}` : <>Switch active mode to <strong>{previewBlueprint.target_mode}</strong></>}</span>
                  </label>

                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={applyOptionDashboard}
                      disabled={!previewBlueprint.config?.dashboard_layout}
                      onChange={(e) => setApplyOptionDashboard(e.target.checked)}
                    />
                    <span>Replace default dashboard layout</span>
                  </label>

                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={applyOptionSidebar}
                      disabled={!previewBlueprint.config?.sidebar_preferences}
                      onChange={(e) => setApplyOptionSidebar(e.target.checked)}
                    />
                    <span>Replace shared navigation preferences</span>
                  </label>

                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={applyOptionModePrefs}
                      disabled={previewModeSettings.length === 0}
                      onChange={(e) => setApplyOptionModePrefs(e.target.checked)}
                    />
                    <span>Replace saved preferences for: {previewModeSettings.length ? previewModeSettings.join(', ') : 'none included'}</span>
                  </label>

                  {previewBlueprint.include_content && previewPages.length > 0 && (
                    <label className="checkbox-row highlight-content">
                      <input
                        type="checkbox"
                        checked={applyOptionContent}
                        onChange={(e) => setApplyOptionContent(e.target.checked)}
                      />
                      <span>Add copies of {previewPages.length} starter page{previewPages.length === 1 ? '' : 's'} ({previewPages.map((page) => page.title).join(', ')})</span>
                    </label>
                  )}
                </div>
                {applyFeedback?.type === 'error' && <p className="bp-inline-error" role="alert">{applyFeedback.message}</p>}
                </section>
              </> : (
                <section className="bp-confirm-step" aria-labelledby="bp-confirm-title">
                  <div className="bp-confirm-heading"><span className="bp-confirm-icon">!</span><div><h3 id="bp-confirm-title">Confirm the outcome</h3><p>Review the selected changes before they’re saved.</p></div></div>
                  <ul className="bp-outcome-list">
                    {applyModeChange && <li><strong>Mode:</strong> Switch from {activeMode} to {previewBlueprint.target_mode}.</li>}
                    {previewWillApplyDashboard && <li className="bp-outcome-replace"><strong>Dashboard layout:</strong> Replace the saved default layout with {previewWidgets.length} widget{previewWidgets.length === 1 ? '' : 's'} from this Blueprint.</li>}
                    {previewWillApplySidebar && <li className="bp-outcome-replace"><strong>Shared navigation:</strong> Replace the current navigation preferences with this Blueprint’s settings. This change applies across modes.</li>}
                    {applyOptionModePrefs && previewModeSettings.length > 0 && <li className="bp-outcome-replace"><strong>Mode preferences:</strong> Replace existing saved preferences for {previewModeSettings.join(', ')}. Other modes not listed keep their current preferences.</li>}
                    {applyOptionContent && previewPages.length > 0 && <li><strong>Starter pages:</strong> Add {previewPages.length} new copies ({previewPages.map((page) => page.title).join(', ')}). The Blueprint templates and existing workspace pages stay in place.</li>}
                    <li className="bp-outcome-preserve"><strong>Existing page content:</strong> Not overwritten or deleted by this apply operation.</li>
                  </ul>
                  {previewBlueprint.config?.custom_shortcuts?.length ? <p className="bp-api-limit">This Blueprint also contains custom shortcuts. The current apply API does not apply shortcuts.</p> : null}
                  {applyFeedback?.type === 'error' && <p className="bp-inline-error" role="alert">{applyFeedback.message}</p>}
                  {!interfaceSettings && <p className="bp-inline-error" role="alert">Workspace settings have not loaded, so applying is disabled for safety.</p>}
                </section>
              )}
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setPreviewBlueprint(null)}
              >
                Cancel
              </button>
              {applyStage === 'review' ? (
                <button type="button" className="btn-primary" onClick={() => setApplyStage('select')}>Choose parts</button>
              ) : applyStage === 'select' ? (
                <>
                  <button type="button" className="btn-secondary" onClick={() => setApplyStage('review')}>Back to preview</button>
                  <button type="button" className="btn-primary" onClick={() => setApplyStage('confirm')}>Review outcome</button>
                </>
              ) : (
                <>
                  <button type="button" className="btn-secondary" onClick={() => setApplyStage('select')}>Back to options</button>
                  <button type="button" className="btn-primary" disabled={applying || !interfaceSettings || selectedChangeCount === 0} onClick={handleApplyBlueprint}>
                    {applying ? 'Applying…' : applyActionLabel}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Sharing & Collaboration Modal */}
      {sharingBlueprint && (
        <div className="modal-overlay" onClick={() => setSharingBlueprint(null)}>
          <div className="modal-content blueprint-sharing-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Share Blueprint: {sharingBlueprint.name}</h2>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setSharingBlueprint(null)}
              >
                ✕
              </button>
            </div>

            <div className="modal-body sharing-modal-body">
              <div className="sharing-notice">
                🔒 <strong>Private by default:</strong> Blueprints are only accessible to you and users explicitly invited below. Shared users can apply this layout without viewing your private workspace content.
              </div>

              {shareError && <div className="share-error-box">⚠️ {shareError}</div>}

              {/* Add Share Form */}
              <form onSubmit={handleAddShare} className="add-share-form">
                <div className="form-group flex-2">
                  <label htmlFor="shareEmailInput">User Email</label>
                  <input
                    id="shareEmailInput"
                    type="email"
                    required
                    placeholder="colleague@example.com"
                    value={shareEmail}
                    onChange={(e) => setShareEmail(e.target.value)}
                    className="blueprints-input"
                  />
                </div>

                <div className="form-group flex-1">
                  <label htmlFor="sharePermSelect">Permission</label>
                  <select
                    id="sharePermSelect"
                    value={sharePermission}
                    onChange={(e) => setSharePermission(e.target.value as 'view' | 'edit')}
                    className="blueprints-select"
                  >
                    <option value="view">Can view & apply</option>
                    <option value="edit">Can edit blueprint</option>
                  </select>
                </div>

                <button type="submit" className="btn-primary share-btn">
                  Invite User
                </button>
              </form>

              {/* Shares List */}
              <div className="shares-list-section">
                <h4>Shared Users ({sharesList.length})</h4>
                {sharingLoading ? (
                  <p className="loading-text">Loading permissions...</p>
                ) : sharesList.length === 0 ? (
                  <p className="empty-shares-text">This blueprint is not shared with anyone yet.</p>
                ) : (
                  <div className="shares-table">
                    {sharesList.map((s) => (
                      <div key={s.id} className="share-row">
                        <div className="share-user-info">
                          <span className="share-avatar">👤</span>
                          <span className="share-email">{s.shared_with_email}</span>
                        </div>
                        <div className="share-actions">
                          <span className={`perm-badge perm-${s.permission}`}>
                            {s.permission === 'edit' ? 'Can edit' : 'Can view & apply'}
                          </span>
                          <button
                            type="button"
                            className="btn-revoke-share"
                            title="Revoke access"
                            onClick={() => handleRevokeShare(s.id)}
                          >
                            Revoke
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn-primary"
                onClick={() => setSharingBlueprint(null)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Blueprint Builder Modal */}
      {showBuilderModal && (
        <div className="modal-overlay" onClick={() => setShowBuilderModal(false)}>
          <div className="modal-content blueprint-builder-modal" onClick={(e) => e.stopPropagation()}>
            <form onSubmit={handleSaveBlueprint}>
              <div className="modal-header">
                <h2>{editingBlueprintId ? 'Edit Blueprint' : 'Capture New Blueprint'}</h2>
                <button
                  type="button"
                  className="modal-close-btn"
                  onClick={() => setShowBuilderModal(false)}
                >
                  ✕
                </button>
              </div>

              <div className="modal-body builder-modal-body">
                {builderError && <div className="builder-alert-error">⚠️ {builderError}</div>}

                <div className="form-group">
                  <label htmlFor="bpNameInput">Blueprint Name *</label>
                  <input
                    id="bpNameInput"
                    type="text"
                    required
                    maxLength={100}
                    placeholder="e.g. Daily Standup & Project Hub"
                    value={builderName}
                    onChange={(e) => setBuilderName(e.target.value)}
                    className="blueprints-input"
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="bpDescInput">Description (Optional)</label>
                  <input
                    id="bpDescInput"
                    type="text"
                    maxLength={500}
                    placeholder="Summarize the intent and structure of this blueprint"
                    value={builderDesc}
                    onChange={(e) => setBuilderDesc(e.target.value)}
                    className="blueprints-input"
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="bpTargetModeSelect">Target Workspace Mode</label>
                  <select
                    id="bpTargetModeSelect"
                    value={builderMode}
                    onChange={(e) => setBuilderMode(e.target.value as OrbytMode)}
                    className="blueprints-select"
                  >
                    {MODES.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.icon} {m.label} Mode
                      </option>
                    ))}
                  </select>
                </div>

                {/* Configuration capture notice */}
                <div className="capture-info-box">
                  <span className="info-icon">📸</span>
                  <div>
                    <strong>Capturing Current Layout</strong>
                    <p>
                      {builderPresetConfig
                        ? <>Starting with <strong>{builderName}</strong>. Save it to add this setup to your library.</>
                        : <>This saves your current <strong>{interfaceSettings?.dashboard_layout?.widgets.length || 0} dashboard widgets</strong> and navigation preferences as a reusable setup.</>}
                    </p>
                  </div>
                </div>

                {/* Optional Content Inclusion */}
                <div className="content-inclusion-section">
                  <label className="checkbox-row-lg">
                    <input
                      type="checkbox"
                      checked={builderIncludeContent}
                      onChange={(e) => setBuilderIncludeContent(e.target.checked)}
                    />
                    <div>
                      <strong>Include Starter Page Templates</strong>
                      <p className="subtext">
                        By default, blueprints contain layout configurations only. Check this to select specific pages to export as starter templates.
                      </p>
                    </div>
                  </label>

                  {builderIncludeContent && (
                    <div className="page-selection-box">
                      <label>Select pages to include as templates (max 5):</label>
                      <div className="page-checkbox-list">
                        {pages.map((p) => {
                          const isSelected = selectedPageIdsForContent.includes(p.id)
                          return (
                            <label key={p.id} className="page-checkbox-item">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    if (selectedPageIdsForContent.length < 5) {
                                      setSelectedPageIdsForContent((prev) => [...prev, p.id])
                                    } else {
                                      notify?.('Maximum of 5 template pages can be included.', 'warning')
                                    }
                                  } else {
                                    setSelectedPageIdsForContent((prev) => prev.filter((id) => id !== p.id))
                                  }
                                }}
                              />
                              <span>{p.icon || '📄'} {p.title} ({p.mode})</span>
                            </label>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowBuilderModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={savingBlueprint}
                >
                  {savingBlueprint ? 'Saving...' : editingBlueprintId ? 'Update Blueprint' : 'Save Blueprint'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
