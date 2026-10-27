import React from 'react'
import {
  type WorkspacePage,
  type WorkspaceTask,
  type WorkspaceDeadline,
  type WidgetConfig,
  type WidgetType,
  type OrbytMode,
} from '../../lib/api'

export interface WidgetRenderProps {
  config: WidgetConfig
  pages: WorkspacePage[]
  tasks: WorkspaceTask[]
  deadlines: WorkspaceDeadline[]
  activeMode: OrbytMode
  onSelectPage: (page: WorkspacePage) => void
  onTogglePin: (pageId: string, currentPinned?: boolean) => void
  onToggleTask: (taskId: string, currentChecked: boolean) => void
  onAddDeadline: (title: string, dueDate: string, mode: OrbytMode) => void
  onToggleDeadline: (deadlineId: string, currentStatus: string) => void
  onDeleteDeadline: (deadlineId: string) => void
}

export interface WidgetRegistryItem {
  type: WidgetType
  label: string
  icon: string
  description: string
  defaultTitle: string
  defaultSettings: Record<string, unknown>
  component: React.ComponentType<WidgetRenderProps>
}

// ==========================================================================
// 1. Recent Pages Widget
// ==========================================================================
export function RecentPagesWidget({
  config,
  pages,
  onSelectPage,
  onTogglePin,
}: WidgetRenderProps) {
  const limit = (config.settings?.limit as number) || 6
  const modeFilter = config.settings?.mode as string | undefined

  const filtered = pages
    .filter((p) => !modeFilter || modeFilter === 'all' || p.mode === modeFilter)
    .slice(0, limit)

  if (filtered.length === 0) {
    return (
      <div className="widget-empty-state">
        <span className="empty-icon">🕒</span>
        <p>No recent pages found in this context.</p>
        <span className="empty-hint">Create or edit a page to see it here.</span>
      </div>
    )
  }

  return (
    <div className="widget-grid-list">
      {filtered.map((page) => (
        <div
          key={page.id}
          className="widget-page-card"
          onClick={() => onSelectPage(page)}
        >
          <div className="widget-page-card-top">
            <span className="page-icon">{page.icon || '📄'}</span>
            <div className="card-top-right">
              <span className="page-mode-pill">{page.mode}</span>
              <button
                type="button"
                className={`pin-btn ${page.pinned ? 'pinned' : ''}`}
                onClick={(e) => {
                  e.stopPropagation()
                  onTogglePin(page.id, page.pinned)
                }}
                title={page.pinned ? 'Unpin page' : 'Pin page to top'}
              >
                📌
              </button>
            </div>
          </div>
          <h4 className="widget-page-title">{page.title}</h4>
          <p className="widget-page-snippet">
            {page.content ? page.content.slice(0, 80) : 'Empty document...'}
          </p>
          <div className="widget-page-footer">
            <span className="page-time">
              {new Date(page.updated_at).toLocaleDateString()}
            </span>
          </div>
        </div>
      ))}
    </div>
  )
}

// ==========================================================================
// 2. Pinned Pages Widget
// ==========================================================================
export function PinnedPagesWidget({
  config,
  pages,
  onSelectPage,
  onTogglePin,
}: WidgetRenderProps) {
  const limit = (config.settings?.limit as number) || 6
  const pinnedPages = pages.filter((p) => p.pinned).slice(0, limit)

  if (pinnedPages.length === 0) {
    return (
      <div className="widget-empty-state">
        <span className="empty-icon">📌</span>
        <p>No pinned pages yet.</p>
        <span className="empty-hint">Click the pin button on any page card to pin it here.</span>
      </div>
    )
  }

  return (
    <div className="widget-grid-list">
      {pinnedPages.map((page) => (
        <div
          key={page.id}
          className="widget-page-card pinned-card"
          onClick={() => onSelectPage(page)}
        >
          <div className="widget-page-card-top">
            <span className="page-icon">{page.icon || '📄'}</span>
            <div className="card-top-right">
              <span className="page-mode-pill">{page.mode}</span>
              <button
                type="button"
                className="pin-btn pinned"
                onClick={(e) => {
                  e.stopPropagation()
                  onTogglePin(page.id, true)
                }}
                title="Unpin page"
              >
                📌
              </button>
            </div>
          </div>
          <h4 className="widget-page-title">{page.title}</h4>
          <p className="widget-page-snippet">
            {page.content ? page.content.slice(0, 80) : 'Empty document...'}
          </p>
          <div className="widget-page-footer">
            <span className="pinned-badge">Pinned</span>
          </div>
        </div>
      ))}
    </div>
  )
}

// ==========================================================================
// 3. Tasks Widget (Checklist Aggregator)
// ==========================================================================
export function TasksWidget({
  config,
  tasks,
  pages,
  onSelectPage,
  onToggleTask,
}: WidgetRenderProps) {
  const showCompleted = config.settings?.showCompleted !== false
  const limit = (config.settings?.limit as number) || 8

  const filteredTasks = tasks
    .filter((t) => (showCompleted ? true : !t.properties?.checked))
    .slice(0, limit)

  if (filteredTasks.length === 0) {
    return (
      <div className="widget-empty-state">
        <span className="empty-icon">☑️</span>
        <p>No active checklist tasks.</p>
        <span className="empty-hint">
          Add checklist blocks inside any workspace page to track tasks automatically.
        </span>
      </div>
    )
  }

  return (
    <div className="widget-tasks-list">
      {filteredTasks.map((task) => {
        const isChecked = !!task.properties?.checked
        const originPage = pages.find((p) => p.id === task.page_id)

        return (
          <div key={task.id} className={`widget-task-row ${isChecked ? 'completed' : ''}`}>
            <input
              type="checkbox"
              className="widget-task-checkbox"
              checked={isChecked}
              onChange={() => onToggleTask(task.id, isChecked)}
            />
            <span className="widget-task-content" title={task.content}>
              {task.content || 'Untitled checklist task'}
            </span>
            {originPage && (
              <button
                type="button"
                className="widget-task-source-btn"
                onClick={() => onSelectPage(originPage)}
                title={`Open "${originPage.title}"`}
              >
                <span>{originPage.icon}</span>
                <span className="source-title">{originPage.title}</span>
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ==========================================================================
// 4. Project Shortcuts Widget
// ==========================================================================
export function ProjectShortcutsWidget({
  pages,
  onSelectPage,
}: WidgetRenderProps) {
  const projectPages = pages.filter(
    (p) => p.mode === 'Projects' || p.mode === 'Work' || p.mode === 'Build' || p.mode === 'Focus'
  )

  if (projectPages.length === 0) {
    return (
      <div className="widget-empty-state">
        <span className="empty-icon">⚡</span>
        <p>No project shortcuts yet.</p>
        <span className="empty-hint">Create pages in Projects or Work mode for quick navigation.</span>
      </div>
    )
  }

  return (
    <div className="widget-shortcuts-list">
      {projectPages.slice(0, 8).map((page) => (
        <div
          key={page.id}
          className="widget-shortcut-chip"
          onClick={() => onSelectPage(page)}
        >
          <span className="shortcut-icon">{page.icon || '🛠️'}</span>
          <div className="shortcut-info">
            <span className="shortcut-title">{page.title}</span>
            <span className="shortcut-meta">{page.mode} Mode</span>
          </div>
          <span className="shortcut-arrow">→</span>
        </div>
      ))}
    </div>
  )
}

// ==========================================================================
// 5. Deadlines & Milestones Widget
// ==========================================================================
export function DeadlinesWidget({
  deadlines,
  activeMode,
  onAddDeadline,
  onToggleDeadline,
  onDeleteDeadline,
}: WidgetRenderProps) {
  const [showAddForm, setShowAddForm] = React.useState(false)
  const [title, setTitle] = React.useState('')
  const [dueDate, setDueDate] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim() || submitting) return
    setSubmitting(true)
    try {
      const targetDate = dueDate || new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0]
      await onAddDeadline(title.trim(), targetDate, activeMode)
      setTitle('')
      setDueDate('')
      setShowAddForm(false)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="widget-deadlines-container">
      <div className="widget-deadlines-toolbar">
        <span className="deadline-count">
          {deadlines.filter((d) => d.status === 'pending').length} pending milestones
        </span>
        <button
          type="button"
          className="add-deadline-btn"
          onClick={() => setShowAddForm((prev) => !prev)}
        >
          {showAddForm ? '✕ Cancel' : '+ Add Milestone'}
        </button>
      </div>

      {showAddForm && (
        <form onSubmit={handleCreate} className="widget-deadline-form">
          <input
            type="text"
            className="deadline-input"
            placeholder="Milestone title (e.g., Deliver Phase 3 System)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            autoFocus
          />
          <input
            type="date"
            className="deadline-date-input"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
          <button
            type="submit"
            className="deadline-save-btn"
            disabled={submitting || !title.trim()}
          >
            {submitting ? 'Saving...' : 'Add'}
          </button>
        </form>
      )}

      {deadlines.length === 0 ? (
        <div className="widget-empty-state">
          <span className="empty-icon">🎯</span>
          <p>No deadlines or targets scheduled.</p>
          <span className="empty-hint">Click + Add Milestone to track project deadlines.</span>
        </div>
      ) : (
        <div className="deadlines-list">
          {deadlines.map((item) => {
            const isCompleted = item.status === 'completed'
            const isOverdue =
              !isCompleted &&
              item.due_date &&
              new Date(item.due_date).getTime() < Date.now() - 86400000

            return (
              <div
                key={item.id}
                className={`deadline-item ${isCompleted ? 'completed' : ''} ${
                  isOverdue ? 'overdue' : ''
                }`}
              >
                <input
                  type="checkbox"
                  className="deadline-checkbox"
                  checked={isCompleted}
                  onChange={() => onToggleDeadline(item.id, item.status)}
                />
                <div className="deadline-content">
                  <span className="deadline-title">{item.title}</span>
                  <div className="deadline-tags">
                    <span className="deadline-mode-tag">{item.mode}</span>
                    <span className="deadline-date-tag">
                      {isOverdue ? '⚠️ Overdue: ' : '📅 '}
                      {item.due_date}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="deadline-del-btn"
                  onClick={() => onDeleteDeadline(item.id)}
                  title="Delete deadline"
                >
                  ✕
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ==========================================================================
// Controlled Widget Registry
// ==========================================================================
export const WIDGET_REGISTRY: Record<WidgetType, WidgetRegistryItem> = {
  recent_pages: {
    type: 'recent_pages',
    label: 'Recent Pages',
    icon: '🕒',
    description: 'Shows recently updated pages with preview snippets and quick pin options.',
    defaultTitle: 'Recent Pages',
    defaultSettings: { limit: 6, mode: 'all' },
    component: RecentPagesWidget,
  },
  pinned_pages: {
    type: 'pinned_pages',
    label: 'Pinned Pages',
    icon: '📌',
    description: 'Shows your favorite pinned pages for immediate one-click access.',
    defaultTitle: 'Pinned Pages',
    defaultSettings: { limit: 6 },
    component: PinnedPagesWidget,
  },
  tasks: {
    type: 'tasks',
    label: 'Workspace Tasks',
    icon: '☑️',
    description: 'Aggregates interactive checklist items from across all workspace pages.',
    defaultTitle: 'Active Workspace Tasks',
    defaultSettings: { showCompleted: true, limit: 8 },
    component: TasksWidget,
  },
  project_shortcuts: {
    type: 'project_shortcuts',
    label: 'Project Shortcuts',
    icon: '⚡',
    description: 'Direct jumping shortcuts for Build and Focus execution pages.',
    defaultTitle: 'Project Shortcuts',
    defaultSettings: { mode: 'all' },
    component: ProjectShortcutsWidget,
  },
  deadlines: {
    type: 'deadlines',
    label: 'Target Milestones',
    icon: '🎯',
    description: 'Track upcoming milestone targets, dates, and completion status.',
    defaultTitle: 'Target Milestones',
    defaultSettings: {},
    component: DeadlinesWidget,
  },
}
