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
  const [loading, setLoading] = useState(false)
  const [selectedFilterMode, setSelectedFilterMode] = useState<OrbytMode | 'all'>('all')

  // Create / Edit Modal State
  const [showBuilderModal, setShowBuilderModal] = useState(false)
  const [editingBlueprintId, setEditingBlueprintId] = useState<string | null>(null)
  const [builderName, setBuilderName] = useState('')
  const [builderDesc, setBuilderDesc] = useState('')
  const [builderMode, setBuilderMode] = useState<OrbytMode>(activeMode)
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
    try {
      const modeParam = selectedFilterMode === 'all' ? undefined : selectedFilterMode
      const data = await fetchWorkspaceBlueprints(modeParam, sessionToken || undefined)
      setBlueprints(data)
    } catch (err) {
      console.error('Failed to load blueprints:', err)
      notify?.('Failed to load blueprints', 'error')
    } finally {
      setLoading(false)
    }
  }, [selectedFilterMode, sessionToken, notify])

  useEffect(() => {
    loadBlueprints()
  }, [loadBlueprints])

  useEffect(() => {
    if (initialOpenCreate) {
      handleOpenCreateModal()
      onResetInitialOpenCreate?.()
    }
  }, [initialOpenCreate, onResetInitialOpenCreate])

  // Open Create Modal
  const handleOpenCreateModal = useCallback((prefillPreset?: typeof CURATED_PRESETS[0]) => {
    setEditingBlueprintId(null)
    setBuilderError(null)
    if (prefillPreset) {
      setBuilderName(prefillPreset.name)
      setBuilderDesc(prefillPreset.description)
      setBuilderMode(prefillPreset.target_mode)
      setBuilderIncludeContent(false)
      setSelectedPageIdsForContent([])
    } else {
      setBuilderName(`My ${activeMode} Blueprint`)
      setBuilderDesc(`Captured workspace configuration for ${activeMode} mode`)
      setBuilderMode(activeMode)
      setBuilderIncludeContent(false)
      setSelectedPageIdsForContent([])
    }
    setShowBuilderModal(true)
  }, [activeMode])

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
        dashboard_layout: interfaceSettings?.dashboard_layout || { widgets: [] },
        sidebar_preferences: interfaceSettings?.sidebar_preferences || { sections: [] },
        mode_preferences: interfaceSettings?.mode_preferences || {},
        custom_shortcuts: interfaceSettings?.custom_shortcuts || [],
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
      notify?.(res.message || 'Blueprint applied successfully!', 'success')
      setPreviewBlueprint(null)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to apply blueprint'
      notify?.(msg, 'error')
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

  return (
    <div className="blueprints-manager">
      {/* Header */}
      <div className="blueprints-header">
        <div className="blueprints-title-group">
          <div className="blueprints-icon">📐</div>
          <div>
            <h1>Workspace Blueprints & Sharing</h1>
            <p className="blueprints-subtitle">
              Capture, share, and apply modular workspace interfaces, widget layouts, and starter templates.
            </p>
          </div>
        </div>

        <div className="blueprints-actions-bar">
          <div className="blueprints-mode-filter">
            <label htmlFor="bpModeFilterSelect">Mode Filter:</label>
            <select
              id="bpModeFilterSelect"
              value={selectedFilterMode}
              onChange={(e) => setSelectedFilterMode(e.target.value as OrbytMode | 'all')}
              className="blueprints-select"
            >
              <option value="all">All Modes</option>
              {MODES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.icon} {m.label}
                </option>
              ))}
            </select>
          </div>

          <label className="btn-secondary import-btn-label">
            📥 Import JSON
            <input
              type="file"
              accept=".json"
              style={{ display: 'none' }}
              onChange={handleImportFile}
            />
          </label>

          <button
            type="button"
            className="btn-primary new-blueprint-btn"
            onClick={() => handleOpenCreateModal()}
          >
            + Create Blueprint
          </button>
        </div>
      </div>

      {/* Main Body */}
      <div className="blueprints-body">
        {loading && blueprints.length === 0 ? (
          <div className="blueprints-loading-state">
            <span className="spinner"></span>
            <p>Loading blueprints and shared layouts...</p>
          </div>
        ) : filteredBlueprints.length === 0 ? (
          <div className="blueprints-empty-state">
            <div className="empty-icon">📐</div>
            <h3>No blueprints available {selectedFilterMode !== 'all' ? `in ${selectedFilterMode}` : ''}</h3>
            <p>Capture your current layout as a reusable blueprint, or select one of the curated presets below.</p>
            <button
              type="button"
              className="btn-primary"
              onClick={() => handleOpenCreateModal()}
            >
              Capture Blueprint from Current Interface
            </button>

            <div className="curated-presets-section">
              <h4>Curated Starter Presets</h4>
              <div className="presets-grid">
                {CURATED_PRESETS.map((preset) => (
                  <div key={preset.name} className="preset-card">
                    <div className="preset-card-header">
                      <span
                        className="preset-mode-badge"
                        style={{ backgroundColor: MODES.find((m) => m.id === preset.target_mode)?.color }}
                      >
                        {preset.target_mode}
                      </span>
                      <h5>{preset.name}</h5>
                    </div>
                    <p>{preset.description}</p>
                    <div className="preset-widgets-summary">
                      <span>Widgets: {preset.config.dashboard_layout?.widgets.length || 0}</span>
                      <span>•</span>
                      <span>Sidebar sections: {preset.config.sidebar_preferences?.sections.length || 0}</span>
                    </div>
                    <button
                      type="button"
                      className="btn-secondary btn-sm use-preset-btn"
                      onClick={() => handleOpenCreateModal(preset)}
                    >
                      Use as Blueprint
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="blueprints-grid">
            {filteredBlueprints.map((bp) => {
              const modeInfo = MODES.find((m) => m.id === bp.target_mode) || MODES[0]
              const widgetCount = bp.config?.dashboard_layout?.widgets?.length || 0
              const sectionCount = bp.config?.sidebar_preferences?.sections?.length || 0
              const pageCount = bp.include_content ? bp.content_bundle?.pages?.length || 0 : 0
              const isOwner = bp.user_permission === 'owner'

              return (
                <div
                  key={bp.id}
                  className="blueprint-card"
                  onClick={(e) => handleOpenPreview(bp, e)}
                >
                  <div className="blueprint-card-header">
                    <div className="bp-mode-icon" style={{ backgroundColor: modeInfo.color }}>
                      {modeInfo.icon}
                    </div>
                    <div className="bp-title-box">
                      <h3 className="bp-name">{bp.name}</h3>
                      <div className="bp-meta-tags">
                        <span className="bp-mode-tag" style={{ color: modeInfo.color }}>
                          {bp.target_mode} Mode
                        </span>
                        <span className="bp-version-tag">v{bp.version}</span>
                        <span className={`bp-perm-tag perm-${bp.user_permission}`}>
                          {isOwner ? 'Owner' : `Shared (${bp.user_permission})`}
                        </span>
                      </div>
                    </div>
                  </div>

                  {bp.description && <p className="bp-desc">{bp.description}</p>}

                  {/* Components Summary */}
                  <div className="bp-specs-grid">
                    <div className="bp-spec-item">
                      <span className="spec-val">{widgetCount}</span>
                      <span className="spec-lbl">Widgets</span>
                    </div>
                    <div className="bp-spec-item">
                      <span className="spec-val">{sectionCount}</span>
                      <span className="spec-lbl">Sidebar Sections</span>
                    </div>
                    <div className="bp-spec-item">
                      <span className="spec-val">{pageCount > 0 ? pageCount : 'None'}</span>
                      <span className="spec-lbl">Starter Pages</span>
                    </div>
                    <div className="bp-spec-item">
                      <span className="spec-val">{bp.share_count || 0}</span>
                      <span className="spec-lbl">Shares</span>
                    </div>
                  </div>

                  {/* Footer Action buttons */}
                  <div className="blueprint-card-footer" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="btn-apply-blueprint"
                      onClick={(e) => handleOpenPreview(bp, e)}
                    >
                      ▶ Preview & Apply
                    </button>

                    <div className="bp-tool-actions">
                      {isOwner && (
                        <button
                          type="button"
                          className="btn-icon-bp"
                          title="Manage sharing & permissions"
                          onClick={(e) => handleOpenSharing(bp, e)}
                        >
                          👥
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-icon-bp"
                        title="Export blueprint as JSON file"
                        onClick={(e) => handleExport(bp, e)}
                      >
                        📤
                      </button>
                      <button
                        type="button"
                        className="btn-icon-bp"
                        title="Duplicate as new blueprint"
                        onClick={(e) => handleDuplicate(bp, e)}
                      >
                        📋
                      </button>
                      {bp.user_permission !== 'view' && (
                        <button
                          type="button"
                          className="btn-icon-bp"
                          title="Edit blueprint"
                          onClick={() => handleOpenEditModal(bp)}
                        >
                          ✏️
                        </button>
                      )}
                      {isOwner && (
                        <button
                          type="button"
                          className="btn-icon-bp danger"
                          title="Delete blueprint"
                          onClick={(e) => handleDelete(bp, e)}
                        >
                          🗑️
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Preview & Apply Modal */}
      {previewBlueprint && (
        <div className="modal-overlay" onClick={() => setPreviewBlueprint(null)}>
          <div className="modal-content blueprint-preview-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="preview-header-title">
                <span className="preview-icon">📐</span>
                <div>
                  <h2>Preview & Apply: {previewBlueprint.name}</h2>
                  <p className="preview-subtitle">
                    Mode: {previewBlueprint.target_mode} • Version {previewBlueprint.version} • Created by {previewBlueprint.owner_name || previewBlueprint.owner_email || 'You'}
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
              {previewBlueprint.description && (
                <div className="preview-desc-box">
                  <p>{previewBlueprint.description}</p>
                </div>
              )}

              <div className="preview-sections-breakdown">
                {/* Widgets Breakdown */}
                <div className="preview-breakdown-card">
                  <h4>Dashboard Layout ({previewBlueprint.config?.dashboard_layout?.widgets?.length || 0} widgets)</h4>
                  <div className="preview-chips-list">
                    {previewBlueprint.config?.dashboard_layout?.widgets?.map((w, idx) => (
                      <span key={idx} className="preview-widget-chip">
                        {w.title} ({w.type})
                      </span>
                    )) || <span className="text-muted">No widgets</span>}
                  </div>
                </div>

                {/* Sidebar Breakdown */}
                <div className="preview-breakdown-card">
                  <h4>Sidebar Navigation</h4>
                  <div className="preview-chips-list">
                    {previewBlueprint.config?.sidebar_preferences?.sections?.map((s, idx) => (
                      <span key={idx} className={`preview-sidebar-chip ${s.visible ? 'visible' : 'hidden'}`}>
                        {s.label} {s.visible ? '✓' : '✗'}
                      </span>
                    )) || <span className="text-muted">Standard navigation</span>}
                  </div>
                </div>

                {/* Content pages if present */}
                {previewBlueprint.include_content && previewBlueprint.content_bundle?.pages && (
                  <div className="preview-breakdown-card">
                    <h4>Included Starter Pages ({previewBlueprint.content_bundle.pages.length})</h4>
                    <div className="preview-chips-list">
                      {previewBlueprint.content_bundle.pages.map((p, idx) => (
                        <span key={idx} className="preview-page-chip">
                          {p.icon || '📄'} {p.title}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Safe Apply Options */}
              <div className="apply-options-box">
                <h4>Application Preferences</h4>
                <p className="options-hint">
                  Customize which aspects of this blueprint to apply to your workspace. Existing notes will never be deleted.
                </p>

                <div className="apply-checkboxes">
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={applyOptionMode}
                      onChange={(e) => setApplyOptionMode(e.target.checked)}
                    />
                    <span>Switch active mode to <strong>{previewBlueprint.target_mode}</strong></span>
                  </label>

                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={applyOptionDashboard}
                      onChange={(e) => setApplyOptionDashboard(e.target.checked)}
                    />
                    <span>Apply Dashboard Widgets Layout</span>
                  </label>

                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={applyOptionSidebar}
                      onChange={(e) => setApplyOptionSidebar(e.target.checked)}
                    />
                    <span>Apply Sidebar Navigation Preferences</span>
                  </label>

                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={applyOptionModePrefs}
                      onChange={(e) => setApplyOptionModePrefs(e.target.checked)}
                    />
                    <span>Apply Mode-specific Configurations</span>
                  </label>

                  {previewBlueprint.include_content && (
                    <label className="checkbox-row highlight-content">
                      <input
                        type="checkbox"
                        checked={applyOptionContent}
                        onChange={(e) => setApplyOptionContent(e.target.checked)}
                      />
                      <span>Create Starter Pages (copies template pages into your workspace)</span>
                    </label>
                  )}
                </div>
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setPreviewBlueprint(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={applying}
                onClick={handleApplyBlueprint}
              >
                {applying ? 'Applying Layout...' : 'Confirm & Apply Blueprint'}
              </button>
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
                      This blueprint will package your current <strong>{interfaceSettings?.dashboard_layout?.widgets.length || 0} widgets</strong> and <strong>sidebar navigation structure</strong> as an isolated, repeatable layout.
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
