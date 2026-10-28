import React, { useState, useEffect, useCallback, useMemo } from 'react'
import {
  type WorkspaceRecipe,
  type WorkspaceRecipeRun,
  type RecipeActionStep,
  type RecipeCondition,
  type OrbytMode,
  type WorkspacePage,
  type WorkspaceDeadline,
  fetchWorkspacePages,
  fetchWorkspaceRecipes,
  createWorkspaceRecipe,
  updateWorkspaceRecipe,
  duplicateWorkspaceRecipe,
  deleteWorkspaceRecipe,
  runWorkspaceRecipe,
  fetchGlobalRecipeRuns,
} from '../lib/api'
import { REGISTERED_EXTERNAL_TOOLS, safeOpenExternalTool } from '../lib/actions'

interface AutomationsManagerProps {
  sessionToken?: string | null
  activeMode: OrbytMode
  pages: WorkspacePage[]
  deadlines: WorkspaceDeadline[]
  onRefreshData?: () => void
  onModeSwitch?: (mode: OrbytMode) => Promise<void> | void
  onSelectPage?: (page: WorkspacePage) => void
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

const ACTION_OPTIONS = [
  { id: 'page:create', label: 'Create New Page', icon: '📄', description: 'Creates a workspace page with optional initial block' },
  { id: 'page:pin', label: 'Pin or Unpin Page', icon: '📌', description: 'Pins an existing page for quick navigation' },
  { id: 'task:create-deadline', label: 'Add Target Milestone / Deadline', icon: '🎯', description: 'Adds a milestone with target due date' },
  { id: 'task:add-checklist-item', label: 'Add Checklist Item to Page', icon: '☑️', description: 'Appends a checklist task block to a page' },
  { id: 'task:toggle-status', label: 'Update Milestone Status', icon: '✔️', description: 'Marks a milestone pending or completed' },
  { id: 'mode:switch', label: 'Switch Active Mode', icon: '🔄', description: 'Changes current active workspace mode' },
  { id: 'tool:open', label: 'Open External Tool', icon: '🔗', description: 'Opens approved tool from security allowlist' },
]

const TEMPLATES: Array<{
  name: string
  description: string
  mode: OrbytMode
  conditions: RecipeCondition[]
  actions: RecipeActionStep[]
}> = [
  {
    name: 'Morning Work Setup',
    description: 'Switch to Work mode, open GitHub, and generate today\'s standup note',
    mode: 'Work',
    conditions: [{ field: 'always', operator: 'is' }],
    actions: [
      { action_id: 'mode:switch', params: { target_mode: 'Work' } },
      { action_id: 'tool:open', params: { tool_id: 'tool:github' } },
      { action_id: 'page:create', params: { title: 'Daily Standup & Priorities', mode: 'Work', icon: '⚡', initial_content: 'Top 3 priorities for today:\n1. ' } },
    ],
  },
  {
    name: 'Weekly Planning Routine',
    description: 'Create next week milestone and open Google Calendar',
    mode: 'Personal',
    conditions: [{ field: 'always', operator: 'is' }],
    actions: [
      { action_id: 'task:create-deadline', params: { title: 'Review Weekly Goals', due_date: '+7d', mode: 'Personal' } },
      { action_id: 'tool:open', params: { tool_id: 'tool:google-calendar' } },
    ],
  },
  {
    name: 'Project Documentation Sprint',
    description: 'Create a system design document and milestone in Projects mode',
    mode: 'Projects',
    conditions: [{ field: 'always', operator: 'is' }],
    actions: [
      { action_id: 'mode:switch', params: { target_mode: 'Projects' } },
      { action_id: 'page:create', params: { title: 'Architecture Specification', mode: 'Projects', icon: '🛠️', initial_content: '# System Architecture\n\n- Overview\n- Database Schema\n- API Contracts' } },
      { action_id: 'task:create-deadline', params: { title: 'Architecture Signoff', due_date: '+7d', mode: 'Projects' } },
    ],
  },
]

export function AutomationsManager({
  sessionToken,
  activeMode,
  pages,
  deadlines,
  onRefreshData,
  onModeSwitch,
  onSelectPage,
  notify,
  initialOpenCreate = false,
  onResetInitialOpenCreate,
}: AutomationsManagerProps) {
  const [recipes, setRecipes] = useState<WorkspaceRecipe[]>([])
  const [runs, setRuns] = useState<WorkspaceRecipeRun[]>([])
  const [loading, setLoading] = useState(false)
  const [activeTab, setActiveTab] = useState<'recipes' | 'history'>('recipes')
  const [selectedFilterMode, setSelectedFilterMode] = useState<OrbytMode | 'all'>('all')

  // Running states
  const [executingRecipeId, setExecutingRecipeId] = useState<string | null>(null)
  const [latestRunResult, setLatestRunResult] = useState<{
    recipe: WorkspaceRecipe
    run: WorkspaceRecipeRun
    success: boolean
    stopped?: boolean
    message?: string
  } | null>(null)

  // Builder Modal state
  const [showBuilder, setShowBuilder] = useState(false)
  const [editingRecipeId, setEditingRecipeId] = useState<string | null>(null)
  const [builderName, setBuilderName] = useState('')
  const [builderDesc, setBuilderDesc] = useState('')
  const [builderMode, setBuilderMode] = useState<OrbytMode>(activeMode)
  const [builderEnabled, setBuilderEnabled] = useState(true)
  const [builderTriggerType, setBuilderTriggerType] = useState<'manual' | 'scheduled'>('manual')
  const [builderScheduleTime, setBuilderScheduleTime] = useState('09:00')
  const [builderScheduleDays, setBuilderScheduleDays] = useState<string[]>(['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])
  const [builderFailurePolicy, setBuilderFailurePolicy] = useState<'stop' | 'continue'>('stop')
  const [builderConditions, setBuilderConditions] = useState<RecipeCondition[]>([])
  const [builderActions, setBuilderActions] = useState<RecipeActionStep[]>([
    { action_id: 'page:create', params: { title: 'Quick Automation Note', mode: activeMode, icon: '📄' } },
  ])
  const [builderError, setBuilderError] = useState<string | null>(null)
  const [savingRecipe, setSavingRecipe] = useState(false)

  // Close builder or execution result modal on Escape key
  useEffect(() => {
    if (!showBuilder && !latestRunResult) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (latestRunResult) {
          setLatestRunResult(null)
        } else if (showBuilder) {
          setShowBuilder(false)
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [showBuilder, latestRunResult])

  // Load recipes and execution history
  const loadAutomations = useCallback(async () => {
    setLoading(true)
    try {
      const modeParam = selectedFilterMode === 'all' ? undefined : selectedFilterMode
      const [fetchedRecipes, fetchedRuns] = await Promise.all([
        fetchWorkspaceRecipes(modeParam, sessionToken || undefined),
        fetchGlobalRecipeRuns(sessionToken || undefined).catch(() => []),
      ])
      setRecipes(fetchedRecipes)
      setRuns(fetchedRuns)
    } catch (err) {
      console.error('Failed to load automations:', err)
      notify?.('Failed to load automations data', 'error')
    } finally {
      setLoading(false)
    }
  }, [selectedFilterMode, sessionToken, notify])

  useEffect(() => {
    loadAutomations()
  }, [loadAutomations])

  useEffect(() => {
    if (initialOpenCreate) {
      handleOpenCreateModal()
      onResetInitialOpenCreate?.()
    }
  }, [initialOpenCreate, onResetInitialOpenCreate])

  // Open Create Recipe Modal
  const handleOpenCreateModal = useCallback((prefillTemplate?: typeof TEMPLATES[0]) => {
    setEditingRecipeId(null)
    setBuilderError(null)
    if (prefillTemplate) {
      setBuilderName(prefillTemplate.name)
      setBuilderDesc(prefillTemplate.description)
      setBuilderMode(prefillTemplate.mode)
      setBuilderEnabled(true)
      setBuilderTriggerType('manual')
      setBuilderFailurePolicy('stop')
      setBuilderConditions(JSON.parse(JSON.stringify(prefillTemplate.conditions)))
      setBuilderActions(JSON.parse(JSON.stringify(prefillTemplate.actions)))
    } else {
      setBuilderName('')
      setBuilderDesc('')
      setBuilderMode(activeMode)
      setBuilderEnabled(true)
      setBuilderTriggerType('manual')
      setBuilderScheduleTime('09:00')
      setBuilderScheduleDays(['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])
      setBuilderFailurePolicy('stop')
      setBuilderConditions([])
      setBuilderActions([
        { action_id: 'page:create', params: { title: `Automated Note (${activeMode})`, mode: activeMode, icon: '📄' } },
      ])
    }
    setShowBuilder(true)
  }, [activeMode])

  // Open Edit Recipe Modal
  const handleOpenEditModal = useCallback((recipe: WorkspaceRecipe) => {
    setEditingRecipeId(recipe.id)
    setBuilderError(null)
    setBuilderName(recipe.name)
    setBuilderDesc(recipe.description || '')
    setBuilderMode(recipe.mode)
    setBuilderEnabled(recipe.enabled)
    setBuilderTriggerType(recipe.trigger_type || 'manual')
    setBuilderScheduleTime((recipe.trigger_config?.schedule_time as string) || '09:00')
    setBuilderScheduleDays((recipe.trigger_config?.days as string[]) || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])
    setBuilderFailurePolicy(recipe.failure_policy || 'stop')
    setBuilderConditions(Array.isArray(recipe.conditions) ? JSON.parse(JSON.stringify(recipe.conditions)) : [])
    setBuilderActions(Array.isArray(recipe.actions) ? JSON.parse(JSON.stringify(recipe.actions)) : [])
    setShowBuilder(true)
  }, [])

  // Duplicate recipe
  const handleDuplicateRecipe = async (recipe: WorkspaceRecipe) => {
    try {
      const duplicated = await duplicateWorkspaceRecipe(recipe.id, sessionToken || undefined)
      notify?.(`Duplicated recipe "${duplicated.name}". Review and enable when ready.`, 'success')
      loadAutomations()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to duplicate recipe'
      notify?.(msg, 'error')
    }
  }

  // Toggle enabled/disabled
  const handleToggleEnabled = async (recipe: WorkspaceRecipe, e: React.MouseEvent) => {
    e.stopPropagation()
    const nextState = !recipe.enabled
    try {
      await updateWorkspaceRecipe(recipe.id, { enabled: nextState }, sessionToken || undefined)
      setRecipes((prev) =>
        prev.map((r) => (r.id === recipe.id ? { ...r, enabled: nextState } : r))
      )
      notify?.(
        nextState ? `Recipe "${recipe.name}" is now enabled.` : `Recipe "${recipe.name}" is now disabled.`,
        'info'
      )
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to update recipe'
      notify?.(msg, 'error')
    }
  }

  // Delete recipe
  const handleDeleteRecipe = async (recipe: WorkspaceRecipe, e: React.MouseEvent) => {
    e.stopPropagation()
    if (!window.confirm(`Are you sure you want to delete the automation recipe "${recipe.name}"? Execution history will be removed.`)) {
      return
    }
    try {
      await deleteWorkspaceRecipe(recipe.id, sessionToken || undefined)
      setRecipes((prev) => prev.filter((r) => r.id !== recipe.id))
      notify?.(`Recipe "${recipe.name}" deleted.`, 'info')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to delete recipe'
      notify?.(msg, 'error')
    }
  }

  // Execute recipe
  const handleRunRecipe = async (recipe: WorkspaceRecipe, e?: React.MouseEvent) => {
    e?.stopPropagation()
    if (!recipe.enabled) {
      notify?.('Cannot run a disabled recipe. Please enable it first.', 'warning')
      return
    }
    setExecutingRecipeId(recipe.id)
    try {
      const result = await runWorkspaceRecipe(recipe.id, sessionToken || undefined)

      setLatestRunResult({
        recipe,
        run: result.run,
        success: result.success,
        stopped: result.stopped,
        message: result.message,
      })

      // Client follow-up for safe tool open, mode switch, or created page navigation
      let createdPageId: string | null = null
      if (result.run?.step_results) {
        for (const step of result.run.step_results) {
          if (step.status === 'success' && step.result && typeof step.result === 'object') {
            const resObj = step.result as Record<string, unknown>
            if (resObj.clientDispatch === 'open_external_tool' && typeof resObj.toolId === 'string') {
              safeOpenExternalTool(resObj.toolId)
            }
            if (resObj.activeMode && typeof resObj.activeMode === 'string') {
              onModeSwitch?.(resObj.activeMode as OrbytMode)
            }
            if ((step.actionId === 'page:create' || resObj.pageId) && typeof resObj.pageId === 'string') {
              createdPageId = resObj.pageId
            }
          }
        }
      }

      if (result.stopped) {
        notify?.(`Recipe stopped: ${result.message}`, 'warning')
      } else if (result.success) {
        notify?.(`Recipe "${recipe.name}" ran successfully!`, 'success')
      } else {
        notify?.(`Recipe "${recipe.name}" encountered execution errors.`, 'error')
      }

      // Refresh workspace content & recipes list
      onRefreshData?.()
      loadAutomations()

      if (createdPageId && onSelectPage) {
        fetchWorkspacePages(undefined, sessionToken || undefined)
          .then((refreshed) => {
            const found = refreshed.find((p) => p.id === createdPageId)
            if (found) {
              onSelectPage(found)
            }
          })
          .catch((err) => console.error('Failed to navigate to created page:', err))
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Recipe execution failed'
      notify?.(msg, 'error')
    } finally {
      setExecutingRecipeId(null)
    }
  }

  // Builder actions helper
  const addActionStep = () => {
    if (builderActions.length >= 10) {
      setBuilderError('Maximum of 10 action steps reached.')
      return
    }
    setBuilderActions((prev) => [
      ...prev,
      { action_id: 'task:create-deadline', params: { title: 'Follow-up Task', due_date: '+1d', mode: builderMode } },
    ])
  }

  const removeActionStep = (index: number) => {
    if (builderActions.length <= 1) {
      setBuilderError('A recipe must have at least one action step.')
      return
    }
    setBuilderActions((prev) => prev.filter((_, i) => i !== index))
  }

  const moveActionStep = (index: number, direction: 'up' | 'down') => {
    const targetIdx = direction === 'up' ? index - 1 : index + 1
    if (targetIdx < 0 || targetIdx >= builderActions.length) return
    setBuilderActions((prev) => {
      const copy = [...prev]
      const temp = copy[index]
      copy[index] = copy[targetIdx]
      copy[targetIdx] = temp
      return copy
    })
  }

  const updateActionType = (index: number, newActionId: string) => {
    setBuilderActions((prev) => {
      const copy = [...prev]
      let defaultParams: Record<string, unknown> = {}
      if (newActionId === 'page:create') {
        defaultParams = { title: 'New Automation Note', mode: builderMode, icon: '📄', initial_content: '' }
      } else if (newActionId === 'page:pin') {
        defaultParams = { page_id: pages[0]?.id || '', pinned: true }
      } else if (newActionId === 'task:create-deadline') {
        defaultParams = { title: 'Milestone Goal', due_date: '+7d', mode: builderMode }
      } else if (newActionId === 'task:add-checklist-item') {
        defaultParams = { page_id: pages[0]?.id || '', content: 'Complete automated checklist item' }
      } else if (newActionId === 'task:toggle-status') {
        defaultParams = { deadline_id: deadlines[0]?.id || '', status: 'completed' }
      } else if (newActionId === 'mode:switch') {
        defaultParams = { target_mode: builderMode }
      } else if (newActionId === 'tool:open') {
        defaultParams = { tool_id: 'tool:github' }
      }
      copy[index] = { action_id: newActionId, params: defaultParams }
      return copy
    })
  }

  const updateActionParam = (index: number, key: string, value: unknown) => {
    setBuilderActions((prev) => {
      const copy = [...prev]
      copy[index] = {
        ...copy[index],
        params: {
          ...copy[index].params,
          [key]: value,
        },
      }
      return copy
    })
  }

  // Builder conditions helper
  const addCondition = () => {
    if (builderConditions.length >= 5) {
      setBuilderError('Maximum of 5 conditions allowed.')
      return
    }
    setBuilderConditions((prev) => [
      ...prev,
      { field: 'mode', operator: 'equals', value: builderMode },
    ])
  }

  const removeCondition = (index: number) => {
    setBuilderConditions((prev) => prev.filter((_, i) => i !== index))
  }

  const updateCondition = (index: number, updates: Partial<RecipeCondition>) => {
    setBuilderConditions((prev) => {
      const copy = [...prev]
      copy[index] = { ...copy[index], ...updates }
      return copy
    })
  }

  // Save recipe
  const handleSaveRecipe = async (e: React.FormEvent) => {
    e.preventDefault()
    setBuilderError(null)

    if (!builderName.trim()) {
      setBuilderError('Recipe name is required.')
      return
    }
    if (builderActions.length === 0) {
      setBuilderError('Recipe must have at least one action step.')
      return
    }

    setSavingRecipe(true)
    try {
      const payload: Partial<WorkspaceRecipe> = {
        name: builderName.trim(),
        description: builderDesc.trim(),
        mode: builderMode,
        enabled: builderEnabled,
        trigger_type: builderTriggerType,
        trigger_config: builderTriggerType === 'scheduled' ? {
          schedule_time: builderScheduleTime,
          days: builderScheduleDays,
        } : {},
        conditions: builderConditions,
        actions: builderActions,
        failure_policy: builderFailurePolicy,
      }

      if (editingRecipeId) {
        await updateWorkspaceRecipe(editingRecipeId, payload, sessionToken || undefined)
        notify?.(`Recipe "${builderName.trim()}" updated successfully.`, 'success')
      } else {
        await createWorkspaceRecipe(payload, sessionToken || undefined)
        notify?.(`Recipe "${builderName.trim()}" created successfully.`, 'success')
      }

      setShowBuilder(false)
      loadAutomations()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save recipe'
      setBuilderError(msg)
    } finally {
      setSavingRecipe(false)
    }
  }

  const filteredRecipes = useMemo(() => {
    if (selectedFilterMode === 'all') return recipes
    return recipes.filter((r) => r.mode === selectedFilterMode)
  }, [recipes, selectedFilterMode])

  return (
    <div className="automations-manager">
      {/* Top Header */}
      <div className="automations-header">
        <div className="automations-title-group">
          <div className="automations-icon">⚡</div>
          <div>
            <h1>Automations & Recipes</h1>
            <p className="automations-subtitle">
              Build robust, validated automation recipes. Execute routines from the UI or Command Palette.
            </p>
          </div>
        </div>

        <div className="automations-actions-bar">
          <div className="automations-mode-filter">
            <label htmlFor="modeFilterSelect">Mode Filter:</label>
            <select
              id="modeFilterSelect"
              value={selectedFilterMode}
              onChange={(e) => setSelectedFilterMode(e.target.value as OrbytMode | 'all')}
              className="automations-select"
            >
              <option value="all">All Modes</option>
              {MODES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.icon} {m.label}
                </option>
              ))}
            </select>
          </div>

          <div className="automations-tab-switch">
            <button
              type="button"
              className={`tab-btn ${activeTab === 'recipes' ? 'active' : ''}`}
              onClick={() => setActiveTab('recipes')}
            >
              Recipes ({recipes.length})
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'history' ? 'active' : ''}`}
              onClick={() => setActiveTab('history')}
            >
              Execution History ({runs.length})
            </button>
          </div>

          <button
            type="button"
            className="btn-primary new-recipe-btn"
            onClick={() => handleOpenCreateModal()}
          >
            + New Recipe
          </button>
        </div>
      </div>

      {/* Main Tab Content */}
      {activeTab === 'recipes' && (
        <div className="automations-body">
          {loading && recipes.length === 0 ? (
            <div className="automations-loading-state">
              <span className="spinner"></span>
              <p>Loading automation recipes...</p>
            </div>
          ) : filteredRecipes.length === 0 ? (
            <div className="automations-empty-state">
              <div className="empty-icon">⚡</div>
              <h3>No automation recipes found {selectedFilterMode !== 'all' ? `in ${selectedFilterMode}` : ''}</h3>
              <p>Create your first workflow recipe or launch a quick-start template below.</p>
              <button
                type="button"
                className="btn-primary"
                onClick={() => handleOpenCreateModal()}
              >
                Create Custom Recipe
              </button>

              <div className="quick-templates-section">
                <h4>Quick-Start Recipe Templates</h4>
                <div className="templates-grid">
                  {TEMPLATES.map((tmpl) => (
                    <div key={tmpl.name} className="template-card">
                      <div className="template-card-header">
                        <span className="template-mode-badge" style={{ backgroundColor: MODES.find((m) => m.id === tmpl.mode)?.color }}>
                          {tmpl.mode}
                        </span>
                        <h5>{tmpl.name}</h5>
                      </div>
                      <p>{tmpl.description}</p>
                      <div className="template-steps-preview">
                        {tmpl.actions.map((act, i) => (
                          <span key={i} className="step-pill">
                            {ACTION_OPTIONS.find((a) => a.id === act.action_id)?.icon || '⚡'} {act.action_id}
                          </span>
                        ))}
                      </div>
                      <button
                        type="button"
                        className="btn-secondary use-template-btn"
                        onClick={() => handleOpenCreateModal(tmpl)}
                      >
                        Use Template
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="recipes-grid">
              {filteredRecipes.map((recipe) => {
                const modeInfo = MODES.find((m) => m.id === recipe.mode) || MODES[0]
                const isRunning = executingRecipeId === recipe.id

                return (
                  <div
                    key={recipe.id}
                    className={`recipe-card ${!recipe.enabled ? 'is-disabled' : ''}`}
                    onClick={() => handleOpenEditModal(recipe)}
                  >
                    <div className="recipe-card-header">
                      <div className="recipe-title-area">
                        <div className="recipe-mode-indicator" style={{ backgroundColor: modeInfo.color }}>
                          {modeInfo.icon}
                        </div>
                        <div>
                          <h3 className="recipe-name">{recipe.name}</h3>
                          <span className="recipe-mode-tag" style={{ color: modeInfo.color }}>
                            {recipe.mode} Mode
                          </span>
                        </div>
                      </div>

                      <div className="recipe-toggle-group" onClick={(e) => e.stopPropagation()}>
                        <label className="switch" title={recipe.enabled ? 'Enabled' : 'Disabled'}>
                          <input
                            type="checkbox"
                            checked={recipe.enabled}
                            onChange={(e) => handleToggleEnabled(recipe, e as unknown as React.MouseEvent)}
                          />
                          <span className="slider round"></span>
                        </label>
                      </div>
                    </div>

                    {recipe.description && (
                      <p className="recipe-description">{recipe.description}</p>
                    )}

                    {/* Trigger & Conditions summary */}
                    <div className="recipe-meta-row">
                      <span className="meta-badge trigger-badge">
                        {recipe.trigger_type === 'scheduled' ? '⏰ Scheduled' : '⚡ Manual'}
                      </span>
                      {recipe.conditions && recipe.conditions.length > 0 && (
                        <span className="meta-badge condition-badge">
                          🔍 {recipe.conditions.length} condition{recipe.conditions.length > 1 ? 's' : ''}
                        </span>
                      )}
                      <span className="meta-badge actions-badge">
                        🛠️ {recipe.actions?.length || 0} step{(recipe.actions?.length || 0) > 1 ? 's' : ''}
                      </span>
                      <span className={`meta-badge policy-badge policy-${recipe.failure_policy}`}>
                        Policy: {recipe.failure_policy === 'continue' ? 'Continue on err' : 'Stop on err'}
                      </span>
                    </div>

                    {/* Step summary preview */}
                    <div className="recipe-steps-preview">
                      {recipe.actions?.map((act, idx) => {
                        const opt = ACTION_OPTIONS.find((a) => a.id === act.action_id)
                        return (
                          <div key={idx} className="preview-step-item">
                            <span className="step-num">{idx + 1}</span>
                            <span className="step-icon">{opt?.icon || '⚡'}</span>
                            <span className="step-name">{opt?.label || act.action_id}</span>
                          </div>
                        )
                      })}
                    </div>

                    {/* Last run status */}
                    <div className="recipe-last-run">
                      {recipe.last_run_status ? (
                        <div className={`run-status-chip status-${recipe.last_run_status}`}>
                          <span className="status-dot"></span>
                          <span className="status-label">
                            Last Run: {recipe.last_run_status.toUpperCase()}
                          </span>
                          {recipe.last_run_duration_ms !== undefined && (
                            <span className="status-time">({recipe.last_run_duration_ms}ms)</span>
                          )}
                        </div>
                      ) : (
                        <span className="never-run-label">Never executed</span>
                      )}
                    </div>

                    {/* Card Actions Footer */}
                    <div className="recipe-card-footer" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="btn-run-recipe"
                        disabled={!recipe.enabled || isRunning}
                        onClick={(e) => handleRunRecipe(recipe, e)}
                        title={recipe.enabled ? 'Execute recipe now' : 'Enable recipe to execute'}
                      >
                        {isRunning ? (
                          <>
                            <span className="spinner-sm"></span> Running...
                          </>
                        ) : (
                          <>▶ Run Now</>
                        )}
                      </button>

                      <div className="card-sub-actions">
                        <button
                          type="button"
                          className="btn-icon-sub"
                          title="Duplicate recipe"
                          onClick={() => handleDuplicateRecipe(recipe)}
                        >
                          📋
                        </button>
                        <button
                          type="button"
                          className="btn-icon-sub"
                          title="Edit recipe"
                          onClick={() => handleOpenEditModal(recipe)}
                        >
                          ✏️
                        </button>
                        <button
                          type="button"
                          className="btn-icon-sub danger"
                          title="Delete recipe"
                          onClick={(e) => handleDeleteRecipe(recipe, e)}
                        >
                          🗑️
                        </button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Execution History Tab */}
      {activeTab === 'history' && (
        <div className="automations-history-view">
          <div className="history-header">
            <h3>Recent Executions ({runs.length})</h3>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={loadAutomations}
            >
              🔄 Refresh History
            </button>
          </div>

          {runs.length === 0 ? (
            <div className="automations-empty-history">
              <p>No executions recorded yet. Run a recipe to inspect execution history and audit logs.</p>
            </div>
          ) : (
            <div className="history-table-wrapper">
              <table className="history-table">
                <thead>
                  <tr>
                    <th>Status</th>
                    <th>Recipe</th>
                    <th>Trigger</th>
                    <th>Mode</th>
                    <th>Duration</th>
                    <th>Started At</th>
                    <th>Result Details</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((run) => (
                    <tr key={run.id} className={`run-row-${run.status}`}>
                      <td>
                        <span className={`status-badge-chip status-${run.status}`}>
                          {run.status.toUpperCase()}
                        </span>
                      </td>
                      <td className="recipe-cell">
                        <strong>{run.recipe_name || 'Recipe'}</strong>
                      </td>
                      <td>{run.trigger_type}</td>
                      <td>{run.mode}</td>
                      <td>{run.duration_ms !== undefined ? `${run.duration_ms}ms` : '—'}</td>
                      <td>{new Date(run.started_at).toLocaleString()}</td>
                      <td className="details-cell">
                        {run.error_message ? (
                          <span className="error-text" title={run.error_message}>
                            ⚠️ {run.error_message}
                          </span>
                        ) : run.step_results && run.step_results.length > 0 ? (
                          <span className="steps-count-text">
                            {run.step_results.filter((s) => s.status === 'success').length} / {run.step_results.length} steps succeeded
                          </span>
                        ) : (
                          <span className="text-muted">Completed</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Execution Result Modal */}
      {latestRunResult && (
        <div className="modal-overlay" onClick={() => setLatestRunResult(null)}>
          <div className="modal-content execution-result-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="result-header-title">
                <span className={`status-icon-badge status-${latestRunResult.run.status}`}>
                  {latestRunResult.run.status === 'success' ? '✓' : latestRunResult.run.status === 'stopped' ? '⏸' : '✕'}
                </span>
                <div>
                  <h3>Execution Result: {latestRunResult.recipe.name}</h3>
                  <p className="result-meta">
                    Status: <strong>{latestRunResult.run.status.toUpperCase()}</strong> • Duration: {latestRunResult.run.duration_ms}ms
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setLatestRunResult(null)}
              >
                ✕
              </button>
            </div>

            <div className="modal-body">
              {latestRunResult.stopped && (
                <div className="result-notice notice-warning">
                  <strong>Execution Stopped:</strong> {latestRunResult.message || 'A configured precondition was not met.'}
                </div>
              )}

              {latestRunResult.run.error_message && (
                <div className="result-notice notice-error">
                  <strong>Error:</strong> {latestRunResult.run.error_message}
                </div>
              )}

              <h4>Ordered Steps Breakdown</h4>
              <div className="step-results-list">
                {latestRunResult.run.step_results?.map((step) => {
                  const opt = ACTION_OPTIONS.find((a) => a.id === step.actionId)
                  return (
                    <div key={step.stepIndex} className={`step-result-card status-${step.status}`}>
                      <div className="step-result-header">
                        <span className="step-idx-badge">{step.stepIndex}</span>
                        <span className="step-act-label">
                          {opt?.icon || '⚡'} {opt?.label || step.actionId}
                        </span>
                        <span className={`step-status-tag tag-${step.status}`}>
                          {step.status.toUpperCase()} ({step.durationMs}ms)
                        </span>
                      </div>
                      {step.error && (
                        <div className="step-err-detail">
                          <code>{step.error}</code>
                        </div>
                      )}
                      {Boolean(step.result) && (
                        <div className="step-succ-detail">
                          {(step.result as { message?: string })?.message || 'Completed successfully'}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn-primary"
                onClick={() => setLatestRunResult(null)}
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Recipe Builder Modal */}
      {showBuilder && (
        <div className="modal-overlay" onClick={() => setShowBuilder(false)}>
          <div className="modal-content recipe-builder-modal" onClick={(e) => e.stopPropagation()}>
            <form onSubmit={handleSaveRecipe}>
              <div className="modal-header">
                <h2>{editingRecipeId ? 'Edit Automation Recipe' : 'New Automation Recipe'}</h2>
                <button
                  type="button"
                  className="modal-close-btn"
                  onClick={() => setShowBuilder(false)}
                >
                  ✕
                </button>
              </div>

              <div className="modal-body builder-body">
                {builderError && (
                  <div className="builder-alert-error">
                    ⚠️ {builderError}
                  </div>
                )}

                {/* Section 1: Basic Info */}
                <div className="builder-section">
                  <h4 className="section-title">1. Recipe Overview</h4>
                  <div className="builder-grid-2">
                    <div className="form-group">
                      <label htmlFor="recipeNameInput">Recipe Name *</label>
                      <input
                        id="recipeNameInput"
                        type="text"
                        required
                        maxLength={100}
                        placeholder="e.g. Daily Standup Note & Task"
                        value={builderName}
                        onChange={(e) => setBuilderName(e.target.value)}
                        className="builder-input"
                      />
                    </div>
                    <div className="form-group">
                      <label htmlFor="recipeModeSelect">Mode Context</label>
                      <select
                        id="recipeModeSelect"
                        value={builderMode}
                        onChange={(e) => setBuilderMode(e.target.value as OrbytMode)}
                        className="builder-select"
                      >
                        {MODES.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.icon} {m.label} Mode
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="form-group">
                    <label htmlFor="recipeDescInput">Description (Optional)</label>
                    <input
                      id="recipeDescInput"
                      type="text"
                      maxLength={500}
                      placeholder="What does this recipe automate?"
                      value={builderDesc}
                      onChange={(e) => setBuilderDesc(e.target.value)}
                      className="builder-input"
                    />
                  </div>

                  <div className="builder-grid-2">
                    <div className="form-group">
                      <label htmlFor="recipePolicySelect">Failure Policy</label>
                      <select
                        id="recipePolicySelect"
                        value={builderFailurePolicy}
                        onChange={(e) => setBuilderFailurePolicy(e.target.value as 'stop' | 'continue')}
                        className="builder-select"
                      >
                        <option value="stop">Stop immediately if an action step fails (Default)</option>
                        <option value="continue">Continue to next step even if an action step fails</option>
                      </select>
                    </div>

                    <div className="form-group toggle-group-inline">
                      <label>Recipe Status</label>
                      <div className="inline-checkbox">
                        <input
                          id="builderEnabledCheck"
                          type="checkbox"
                          checked={builderEnabled}
                          onChange={(e) => setBuilderEnabled(e.target.checked)}
                        />
                        <label htmlFor="builderEnabledCheck">
                          {builderEnabled ? 'Enabled & Ready to run' : 'Disabled (Cannot be executed)'}
                        </label>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Section 2: Trigger */}
                <div className="builder-section">
                  <h4 className="section-title">2. Trigger Mechanism</h4>
                  <div className="trigger-type-picker">
                    <label className={`trigger-card-option ${builderTriggerType === 'manual' ? 'selected' : ''}`}>
                      <input
                        type="radio"
                        name="trigger_type"
                        value="manual"
                        checked={builderTriggerType === 'manual'}
                        onChange={() => setBuilderTriggerType('manual')}
                      />
                      <div className="trigger-card-content">
                        <span className="trigger-opt-icon">⚡</span>
                        <div>
                          <strong>Manual Execution</strong>
                          <p>Run reliably on demand from UI or Command Palette.</p>
                        </div>
                      </div>
                    </label>

                    <label className={`trigger-card-option ${builderTriggerType === 'scheduled' ? 'selected' : ''}`}>
                      <input
                        type="radio"
                        name="trigger_type"
                        value="scheduled"
                        checked={builderTriggerType === 'scheduled'}
                        onChange={() => setBuilderTriggerType('scheduled')}
                      />
                      <div className="trigger-card-content">
                        <span className="trigger-opt-icon">⏰</span>
                        <div>
                          <strong>Scheduled Trigger</strong>
                          <p>Configured schedule time (requires server-side scheduler).</p>
                        </div>
                      </div>
                    </label>
                  </div>

                  {builderTriggerType === 'scheduled' && (
                    <div className="scheduled-config-box">
                      <div className="notice-info">
                        ℹ️ <strong>Deployment note:</strong> Scheduled triggers require a server-side scheduler (such as Neon cron triggers / pg_cron). Manual execution is fully active right now, and timer simulations are strictly avoided.
                      </div>
                      <div className="builder-grid-2">
                        <div className="form-group">
                          <label htmlFor="scheduleTimeInput">Scheduled Time</label>
                          <input
                            id="scheduleTimeInput"
                            type="time"
                            value={builderScheduleTime}
                            onChange={(e) => setBuilderScheduleTime(e.target.value)}
                            className="builder-input"
                          />
                        </div>
                        <div className="form-group">
                          <label>Active Days</label>
                          <div className="days-chip-group">
                            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => (
                              <button
                                key={day}
                                type="button"
                                className={`day-chip ${builderScheduleDays.includes(day) ? 'active' : ''}`}
                                onClick={() => {
                                  setBuilderScheduleDays((prev) =>
                                    prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
                                  )
                                }}
                              >
                                {day}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Section 3: Preconditions */}
                <div className="builder-section">
                  <div className="section-title-row">
                    <h4 className="section-title">3. Optional Preconditions ({builderConditions.length})</h4>
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={addCondition}
                      disabled={builderConditions.length >= 5}
                    >
                      + Add Condition
                    </button>
                  </div>

                  {builderConditions.length === 0 ? (
                    <p className="builder-hint">No conditions set. This recipe will always execute its actions.</p>
                  ) : (
                    <div className="conditions-builder-list">
                      {builderConditions.map((cond, i) => (
                        <div key={i} className="condition-row-card">
                          <div className="condition-controls">
                            <select
                              value={cond.field}
                              onChange={(e) => updateCondition(i, { field: e.target.value as RecipeCondition['field'] })}
                              className="builder-select-sm"
                            >
                              <option value="mode">Active Mode</option>
                              <option value="page_count">Page Count in Mode</option>
                              <option value="pending_deadlines">Pending Deadlines in Mode</option>
                              <option value="day_of_week">Current Day of Week</option>
                              <option value="always">Always Pass</option>
                            </select>

                            {cond.field === 'mode' && (
                              <>
                                <span className="cond-op">is equal to</span>
                                <select
                                  value={cond.value || builderMode}
                                  onChange={(e) => updateCondition(i, { operator: 'equals', value: e.target.value })}
                                  className="builder-select-sm"
                                >
                                  {MODES.map((m) => (
                                    <option key={m.id} value={m.id}>
                                      {m.label}
                                    </option>
                                  ))}
                                </select>
                              </>
                            )}

                            {(cond.field === 'page_count' || cond.field === 'pending_deadlines') && (
                              <>
                                <span className="cond-op">&gt;</span>
                                <input
                                  type="number"
                                  min={0}
                                  value={cond.value || 0}
                                  onChange={(e) => updateCondition(i, { operator: 'gt', value: parseInt(e.target.value, 10) || 0 })}
                                  className="builder-input-sm"
                                  style={{ width: '80px' }}
                                />
                              </>
                            )}

                            {cond.field === 'day_of_week' && (
                              <>
                                <span className="cond-op">is</span>
                                <select
                                  value={cond.value || 'Monday'}
                                  onChange={(e) => updateCondition(i, { operator: 'is', value: e.target.value })}
                                  className="builder-select-sm"
                                >
                                  {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d) => (
                                    <option key={d} value={d}>
                                      {d}
                                    </option>
                                  ))}
                                </select>
                              </>
                            )}
                          </div>

                          <button
                            type="button"
                            className="btn-remove-step"
                            onClick={() => removeCondition(i)}
                            title="Remove condition"
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Section 4: Action Steps */}
                <div className="builder-section">
                  <div className="section-title-row">
                    <h4 className="section-title">4. Action Steps ({builderActions.length} of 10) *</h4>
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={addActionStep}
                      disabled={builderActions.length >= 10}
                    >
                      + Add Action Step
                    </button>
                  </div>

                  <div className="actions-builder-list">
                    {builderActions.map((step, idx) => (
                      <div key={idx} className="action-step-card">
                        <div className="action-step-header">
                          <div className="step-badge-index">Step {idx + 1}</div>
                          <select
                            value={step.action_id}
                            onChange={(e) => updateActionType(idx, e.target.value)}
                            className="builder-select-step"
                          >
                            {ACTION_OPTIONS.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.icon} {opt.label}
                              </option>
                            ))}
                          </select>

                          <div className="step-order-btns">
                            <button
                              type="button"
                              className="btn-order"
                              disabled={idx === 0}
                              onClick={() => moveActionStep(idx, 'up')}
                              title="Move up"
                            >
                              ▲
                            </button>
                            <button
                              type="button"
                              className="btn-order"
                              disabled={idx === builderActions.length - 1}
                              onClick={() => moveActionStep(idx, 'down')}
                              title="Move down"
                            >
                              ▼
                            </button>
                            <button
                              type="button"
                              className="btn-remove-step"
                              onClick={() => removeActionStep(idx)}
                              title="Delete step"
                            >
                              ✕
                            </button>
                          </div>
                        </div>

                        {/* Step Parameter Inputs */}
                        <div className="step-params-content">
                          {step.action_id === 'page:create' && (
                            <div className="builder-grid-2">
                              <div className="form-group">
                                <label>Page Title</label>
                                <input
                                  type="text"
                                  value={(step.params.title as string) || ''}
                                  onChange={(e) => updateActionParam(idx, 'title', e.target.value)}
                                  placeholder="Untitled Page"
                                  className="builder-input"
                                />
                              </div>
                              <div className="form-group">
                                <label>Mode</label>
                                <select
                                  value={(step.params.mode as string) || builderMode}
                                  onChange={(e) => updateActionParam(idx, 'mode', e.target.value)}
                                  className="builder-select"
                                >
                                  {MODES.map((m) => (
                                    <option key={m.id} value={m.id}>
                                      {m.label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div className="form-group full-span">
                                <label>Initial Paragraph Text (Optional)</label>
                                <textarea
                                  rows={2}
                                  value={(step.params.initial_content as string) || ''}
                                  onChange={(e) => updateActionParam(idx, 'initial_content', e.target.value)}
                                  placeholder="Initial text inserted on creation..."
                                  className="builder-textarea"
                                />
                              </div>
                            </div>
                          )}

                          {step.action_id === 'page:pin' && (
                            <div className="builder-grid-2">
                              <div className="form-group">
                                <label>Target Page</label>
                                <select
                                  value={(step.params.page_id as string) || ''}
                                  onChange={(e) => updateActionParam(idx, 'page_id', e.target.value)}
                                  className="builder-select"
                                >
                                  {pages.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.icon || '📄'} {p.title} ({p.mode})
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div className="form-group">
                                <label>Action</label>
                                <select
                                  value={step.params.pinned === false ? 'false' : 'true'}
                                  onChange={(e) => updateActionParam(idx, 'pinned', e.target.value === 'true')}
                                  className="builder-select"
                                >
                                  <option value="true">Pin to Favorites</option>
                                  <option value="false">Unpin</option>
                                </select>
                              </div>
                            </div>
                          )}

                          {step.action_id === 'task:create-deadline' && (
                            <div className="builder-grid-2">
                              <div className="form-group">
                                <label>Milestone Title</label>
                                <input
                                  type="text"
                                  value={(step.params.title as string) || ''}
                                  onChange={(e) => updateActionParam(idx, 'title', e.target.value)}
                                  placeholder="Milestone description"
                                  className="builder-input"
                                />
                              </div>
                              <div className="form-group">
                                <label>Due Date</label>
                                <select
                                  value={(step.params.due_date as string) || '+1d'}
                                  onChange={(e) => updateActionParam(idx, 'due_date', e.target.value)}
                                  className="builder-select"
                                >
                                  <option value="+0d">Today</option>
                                  <option value="+1d">Tomorrow (+1 day)</option>
                                  <option value="+7d">Next Week (+7 days)</option>
                                </select>
                              </div>
                            </div>
                          )}

                          {step.action_id === 'task:add-checklist-item' && (
                            <div className="builder-grid-2">
                              <div className="form-group">
                                <label>Target Page</label>
                                <select
                                  value={(step.params.page_id as string) || ''}
                                  onChange={(e) => updateActionParam(idx, 'page_id', e.target.value)}
                                  className="builder-select"
                                >
                                  {pages.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.icon || '📄'} {p.title}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div className="form-group">
                                <label>Checklist Item Content</label>
                                <input
                                  type="text"
                                  value={(step.params.content as string) || ''}
                                  onChange={(e) => updateActionParam(idx, 'content', e.target.value)}
                                  placeholder="Task item text"
                                  className="builder-input"
                                />
                              </div>
                            </div>
                          )}

                          {step.action_id === 'task:toggle-status' && (
                            <div className="builder-grid-2">
                              <div className="form-group">
                                <label>Target Milestone</label>
                                <select
                                  value={(step.params.deadline_id as string) || ''}
                                  onChange={(e) => updateActionParam(idx, 'deadline_id', e.target.value)}
                                  className="builder-select"
                                >
                                  {deadlines.map((d) => (
                                    <option key={d.id} value={d.id}>
                                      {d.title} ({d.due_date})
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div className="form-group">
                                <label>Set Status</label>
                                <select
                                  value={(step.params.status as string) || 'completed'}
                                  onChange={(e) => updateActionParam(idx, 'status', e.target.value)}
                                  className="builder-select"
                                >
                                  <option value="completed">Completed</option>
                                  <option value="pending">Pending</option>
                                </select>
                              </div>
                            </div>
                          )}

                          {step.action_id === 'mode:switch' && (
                            <div className="form-group">
                              <label>Target Workspace Mode</label>
                              <select
                                value={(step.params.target_mode as string) || 'Work'}
                                onChange={(e) => updateActionParam(idx, 'target_mode', e.target.value)}
                                className="builder-select"
                              >
                                {MODES.map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.icon} {m.label} Mode
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}

                          {step.action_id === 'tool:open' && (
                            <div className="form-group">
                              <label>Approved External Tool</label>
                              <select
                                value={(step.params.tool_id as string) || 'tool:github'}
                                onChange={(e) => updateActionParam(idx, 'tool_id', e.target.value)}
                                className="builder-select"
                              >
                                {REGISTERED_EXTERNAL_TOOLS.map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.icon} {t.label} ({t.url})
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}

                          <div className="step-error-checkbox">
                            <label>
                              <input
                                type="checkbox"
                                checked={!!step.continue_on_error}
                                onChange={(e) => {
                                  setBuilderActions((prev) => {
                                    const copy = [...prev]
                                    copy[idx] = { ...copy[idx], continue_on_error: e.target.checked }
                                    return copy
                                  })
                                }}
                              />
                              {' '}Continue to next step even if this step fails
                            </label>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowBuilder(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={savingRecipe}
                >
                  {savingRecipe ? 'Saving...' : editingRecipeId ? 'Update Recipe' : 'Create Recipe'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
