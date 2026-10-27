import { useState } from 'react'
import {
  type WorkspacePage,
  type WorkspaceTask,
  type WorkspaceDeadline,
  type DashboardLayout,
  type WidgetConfig,
  type WidgetType,
  type OrbytMode,
} from '../../lib/api'
import { WIDGET_REGISTRY } from './WidgetRegistry'

interface DashboardBuilderProps {
  layout: DashboardLayout
  pages: WorkspacePage[]
  tasks: WorkspaceTask[]
  deadlines: WorkspaceDeadline[]
  activeMode: OrbytMode
  accentColor?: string
  onSelectPage: (page: WorkspacePage) => void
  onTogglePin: (pageId: string, currentPinned?: boolean) => void
  onToggleTask: (taskId: string, currentChecked: boolean) => void
  onAddDeadline: (title: string, dueDate: string, mode: OrbytMode) => void
  onToggleDeadline: (deadlineId: string, currentStatus: string) => void
  onDeleteDeadline: (deadlineId: string) => void
  onUpdateLayout: (newLayout: DashboardLayout) => void
  onResetLayout: () => void
  saveStatus?: 'saved' | 'saving' | 'error' | 'idle'
}

export function DashboardBuilder({
  layout,
  pages,
  tasks,
  deadlines,
  activeMode,
  accentColor = '#8b5cf6',
  onSelectPage,
  onTogglePin,
  onToggleTask,
  onAddDeadline,
  onToggleDeadline,
  onDeleteDeadline,
  onUpdateLayout,
  onResetLayout,
  saveStatus = 'idle',
}: DashboardBuilderProps) {
  const [isCustomizing, setIsCustomizing] = useState(false)
  const [showAddMenu, setShowAddMenu] = useState(false)
  const [editingWidgetId, setEditingWidgetId] = useState<string | null>(null)
  const [draggedWidgetIndex, setDraggedWidgetIndex] = useState<number | null>(null)

  const widgets = layout.widgets.filter((w) => w.enabled)

  // Reorder widget
  const handleMoveWidget = (index: number, direction: 'up' | 'down') => {
    if (direction === 'up' && index === 0) return
    if (direction === 'down' && index === widgets.length - 1) return

    const targetIndex = direction === 'up' ? index - 1 : index + 1
    const nextWidgets = [...widgets]
    const [moved] = nextWidgets.splice(index, 1)
    nextWidgets.splice(targetIndex, 0, moved)

    onUpdateLayout({ widgets: nextWidgets })
  }

  // Remove widget
  const handleRemoveWidget = (widgetId: string) => {
    const nextWidgets = widgets.filter((w) => w.id !== widgetId)
    onUpdateLayout({ widgets: nextWidgets })
  }

  // Add widget from registry
  const handleAddWidget = (type: WidgetType) => {
    const regItem = WIDGET_REGISTRY[type]
    if (!regItem) return

    const newWidget: WidgetConfig = {
      id: `w-${type}-${Date.now().toString(36)}`,
      type,
      title: regItem.defaultTitle,
      enabled: true,
      settings: { ...regItem.defaultSettings },
    }

    onUpdateLayout({ widgets: [...widgets, newWidget] })
    setShowAddMenu(false)
  }

  // Edit widget config (title / settings)
  const handleUpdateWidgetConfig = (
    widgetId: string,
    updates: Partial<WidgetConfig>
  ) => {
    const nextWidgets = widgets.map((w) => {
      if (w.id === widgetId) {
        return {
          ...w,
          ...updates,
          settings: { ...w.settings, ...(updates.settings || {}) },
        }
      }
      return w
    })
    onUpdateLayout({ widgets: nextWidgets })
  }

  // Drag and drop reordering
  const handleDragStart = (index: number) => {
    setDraggedWidgetIndex(index)
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
  }

  const handleDrop = (targetIndex: number) => {
    if (draggedWidgetIndex === null || draggedWidgetIndex === targetIndex) {
      setDraggedWidgetIndex(null)
      return
    }

    const nextWidgets = [...widgets]
    const [moved] = nextWidgets.splice(draggedWidgetIndex, 1)
    nextWidgets.splice(targetIndex, 0, moved)

    setDraggedWidgetIndex(null)
    onUpdateLayout({ widgets: nextWidgets })
  }

  // Reset with confirmation
  const handleConfirmReset = () => {
    if (
      window.confirm(
        `Reset ${activeMode} mode dashboard layout to default configuration? Your customized widget arrangement for this mode will be replaced.`
      )
    ) {
      onResetLayout()
      setEditingWidgetId(null)
    }
  }

  return (
    <div className="dashboard-builder-container">
      {/* Dashboard Top Customization Bar */}
      <div className="dashboard-toolbar">
        <div className="toolbar-left">
          <div className="dashboard-label-group">
            <span className="dashboard-section-label">{activeMode} Mode Dashboard</span>
            <span
              className="dashboard-mode-pill"
              style={{ backgroundColor: `${accentColor}20`, color: accentColor, borderColor: accentColor }}
            >
              {activeMode}
            </span>
          </div>
          {saveStatus === 'saving' && (
            <span className="builder-save-pill saving">⟳ Saving layout...</span>
          )}
          {saveStatus === 'saved' && (
            <span className="builder-save-pill saved">✓ Layout saved</span>
          )}
        </div>

        <div className="toolbar-actions">
          {isCustomizing ? (
            <>
              {/* Add Widget Dropdown */}
              <div className="add-widget-dropdown-wrap">
                <button
                  type="button"
                  className="toolbar-btn primary"
                  onClick={() => setShowAddMenu((prev) => !prev)}
                >
                  + Add Widget {showAddMenu ? '▴' : '▾'}
                </button>

                {showAddMenu && (
                  <div className="widget-picker-menu">
                    <span className="picker-header">Available Widgets</span>
                    {(Object.keys(WIDGET_REGISTRY) as WidgetType[]).map((type) => {
                      const item = WIDGET_REGISTRY[type]
                      return (
                        <button
                          key={type}
                          type="button"
                          className="picker-item-btn"
                          onClick={() => handleAddWidget(type)}
                        >
                          <span className="picker-icon">{item.icon}</span>
                          <div className="picker-text">
                            <span className="picker-title">{item.label}</span>
                            <span className="picker-desc">{item.description}</span>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>

              <button
                type="button"
                className="toolbar-btn secondary"
                onClick={handleConfirmReset}
                title="Reset layout to default widgets"
              >
                Reset Defaults
              </button>

              <button
                type="button"
                className="toolbar-btn done"
                onClick={() => {
                  setIsCustomizing(false)
                  setEditingWidgetId(null)
                  setShowAddMenu(false)
                }}
              >
                Done Customizing
              </button>
            </>
          ) : (
            <button
              type="button"
              className="toolbar-btn customize-btn"
              onClick={() => setIsCustomizing(true)}
              style={{ borderColor: accentColor }}
            >
              ⚙️ Customize Layout
            </button>
          )}
        </div>
      </div>

      {/* Render Widgets Grid */}
      {widgets.length === 0 ? (
        <div className="dashboard-no-widgets-card">
          <span className="empty-icon">🎛️</span>
          <h3>Your dashboard has no active widgets</h3>
          <p>Click "Add Widget" to choose widgets or reset to default layout.</p>
          <div className="empty-actions">
            <button
              type="button"
              className="primary-btn"
              onClick={handleConfirmReset}
            >
              Load Default Widgets
            </button>
          </div>
        </div>
      ) : (
        <div className="dashboard-widgets-grid">
          {widgets.map((widget, index) => {
            const regItem = WIDGET_REGISTRY[widget.type]
            if (!regItem) return null
            const Component = regItem.component
            const isEditing = editingWidgetId === widget.id

            return (
              <div
                key={widget.id}
                className={`dashboard-widget-card ${
                  isCustomizing ? 'in-customizing-mode' : ''
                } ${draggedWidgetIndex === index ? 'dragging' : ''}`}
                draggable={isCustomizing}
                onDragStart={() => handleDragStart(index)}
                onDragOver={handleDragOver}
                onDrop={() => handleDrop(index)}
              >
                {/* Widget Header */}
                <div className="widget-header">
                  <div className="widget-header-title">
                    <span className="widget-type-icon">{regItem.icon}</span>
                    <h3>{widget.title}</h3>
                  </div>

                  {isCustomizing && (
                    <div className="widget-builder-controls">
                      {/* Reorder Buttons */}
                      <button
                        type="button"
                        className="builder-tool-btn"
                        onClick={() => handleMoveWidget(index, 'up')}
                        disabled={index === 0}
                        title="Move Up"
                      >
                        ▲
                      </button>
                      <button
                        type="button"
                        className="builder-tool-btn"
                        onClick={() => handleMoveWidget(index, 'down')}
                        disabled={index === widgets.length - 1}
                        title="Move Down"
                      >
                        ▼
                      </button>

                      {/* Settings Config Toggle */}
                      <button
                        type="button"
                        className={`builder-tool-btn ${isEditing ? 'active' : ''}`}
                        onClick={() =>
                          setEditingWidgetId(isEditing ? null : widget.id)
                        }
                        title="Configure widget settings"
                      >
                        ⚙
                      </button>

                      {/* Remove Widget */}
                      <button
                        type="button"
                        className="builder-tool-btn remove"
                        onClick={() => handleRemoveWidget(widget.id)}
                        title="Remove widget"
                      >
                        ✕
                      </button>
                    </div>
                  )}
                </div>

                {/* Inline Settings Editor Panel */}
                {isCustomizing && isEditing && (
                  <div className="widget-inline-settings">
                    <div className="setting-field">
                      <label>Widget Title</label>
                      <input
                        type="text"
                        value={widget.title}
                        onChange={(e) =>
                          handleUpdateWidgetConfig(widget.id, {
                            title: e.target.value,
                          })
                        }
                        className="setting-input"
                      />
                    </div>

                    {(widget.type === 'recent_pages' || widget.type === 'pinned_pages') && (
                      <div className="setting-field">
                        <label>Max Items to Display</label>
                        <select
                          value={(widget.settings?.limit as number) || 6}
                          onChange={(e) =>
                            handleUpdateWidgetConfig(widget.id, {
                              settings: { limit: parseInt(e.target.value, 10) },
                            })
                          }
                          className="setting-select"
                        >
                          <option value="3">3 items</option>
                          <option value="6">6 items</option>
                          <option value="9">9 items</option>
                          <option value="12">12 items</option>
                        </select>
                      </div>
                    )}

                    {widget.type === 'tasks' && (
                      <div className="setting-field checkbox-field">
                        <label>
                          <input
                            type="checkbox"
                            checked={widget.settings?.showCompleted !== false}
                            onChange={(e) =>
                              handleUpdateWidgetConfig(widget.id, {
                                settings: { showCompleted: e.target.checked },
                              })
                            }
                          />
                          Show Completed Tasks
                        </label>
                      </div>
                    )}
                  </div>
                )}

                {/* Widget Component Body */}
                <div className="widget-body">
                  <Component
                    config={widget}
                    pages={pages}
                    tasks={tasks}
                    deadlines={deadlines}
                    activeMode={activeMode}
                    onSelectPage={onSelectPage}
                    onTogglePin={onTogglePin}
                    onToggleTask={onToggleTask}
                    onAddDeadline={onAddDeadline}
                    onToggleDeadline={onToggleDeadline}
                    onDeleteDeadline={onDeleteDeadline}
                  />
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
