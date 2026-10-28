import { useState, useEffect, useCallback } from 'react'
import { type WorkspaceAnalytics, fetchWorkspaceAnalytics, type OrbytMode } from '../lib/api'

interface WorkspaceAnalyticsModalProps {
  sessionToken?: string
  accentColor?: string
  isOpen: boolean
  onClose: () => void
  onSwitchMode?: (mode: OrbytMode) => void
  onOpenAutomations?: () => void
  onOpenBlueprints?: () => void
}

export function WorkspaceAnalyticsModal({
  sessionToken,
  accentColor = '#8b5cf6',
  isOpen,
  onClose,
  onSwitchMode,
  onOpenAutomations,
  onOpenBlueprints,
}: WorkspaceAnalyticsModalProps) {
  const [data, setData] = useState<WorkspaceAnalytics | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadAnalytics = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetchWorkspaceAnalytics(sessionToken)
      setData(res)
    } catch (err) {
      console.error('Failed to load workspace analytics:', err)
      setError(err instanceof Error ? err.message : 'Could not load analytics')
    } finally {
      setLoading(false)
    }
  }, [sessionToken])

  useEffect(() => {
    if (isOpen) {
      loadAnalytics()
    }
  }, [isOpen, loadAnalytics])

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  if (!isOpen) return null

  const modeColors: Record<string, string> = {
    Work: '#38bdf8',
    Personal: '#a855f7',
    Study: '#3b82f6',
    Projects: '#10b981',
  }

  const modeIcons: Record<string, string> = {
    Work: '💼',
    Personal: '🪐',
    Study: '📚',
    Projects: '🛠️',
  }

  return (
    <div className="orbyt-modal-overlay" onClick={onClose} role="dialog" aria-modal="true">
      <div
        className="orbyt-modal analytics-modal-content"
        onClick={(e) => e.stopPropagation()}
        style={{ '--accent-color': accentColor } as React.CSSProperties}
      >
        <div className="modal-header">
          <div className="header-title-row">
            <span className="modal-icon">📊</span>
            <div>
              <h3>Workspace Analytics & Velocity</h3>
              <p className="modal-subtitle">
                Real-time metrics, mode distribution, and productivity momentum
              </p>
            </div>
          </div>
          <div className="header-actions">
            <button
              className="btn btn-ghost btn-sm"
              onClick={loadAnalytics}
              disabled={loading}
              title="Refresh analytics metrics"
            >
              🔄 Refresh
            </button>
            <button className="close-btn" onClick={onClose} title="Close (Esc)">
              ✕
            </button>
          </div>
        </div>

        <div className="analytics-modal-body">
          {loading ? (
            <div className="analytics-loading-state">
              <span className="spinner-lg"></span>
              <p>Aggregating workspace velocity & content metrics...</p>
            </div>
          ) : error ? (
            <div className="analytics-error-state">
              <p className="error-text">⚠️ {error}</p>
              <button className="btn btn-secondary btn-sm" onClick={loadAnalytics}>
                Try Again
              </button>
            </div>
          ) : !data ? (
            <div className="analytics-empty-state">No workspace metrics available.</div>
          ) : (
            <>
              {/* TOP KPI CARDS */}
              <div className="analytics-kpi-grid">
                <div className="kpi-card">
                  <div className="kpi-icon-row">
                    <span className="kpi-icon">📄</span>
                    <span className="kpi-tag">Knowledge Base</span>
                  </div>
                  <div className="kpi-value">{data.pages.total}</div>
                  <div className="kpi-label">
                    Total Pages ({data.pages.pinned} pinned)
                  </div>
                </div>

                <div className="kpi-card">
                  <div className="kpi-icon-row">
                    <span className="kpi-icon">☑️</span>
                    <span className="kpi-tag">Task Completion</span>
                  </div>
                  <div className="kpi-value">{data.content.checklistCompletionRate}%</div>
                  <div className="kpi-label">
                    {data.content.completedChecklists} of {data.content.checklists} checklists completed
                  </div>
                  <div className="kpi-progress-bar">
                    <div
                      className="kpi-progress-fill"
                      style={{ width: `${data.content.checklistCompletionRate}%` }}
                    ></div>
                  </div>
                </div>

                <div className="kpi-card">
                  <div className="kpi-icon-row">
                    <span className="kpi-icon">🎯</span>
                    <span className="kpi-tag">Deadlines</span>
                  </div>
                  <div className="kpi-value">{data.deadlines.pending}</div>
                  <div className="kpi-label">
                    Active Milestones{' '}
                    {data.deadlines.overdue > 0 && (
                      <span className="text-danger">({data.deadlines.overdue} overdue)</span>
                    )}
                  </div>
                </div>

                <div className="kpi-card">
                  <div className="kpi-icon-row">
                    <span className="kpi-icon">⚡</span>
                    <span className="kpi-tag">Automations</span>
                  </div>
                  <div className="kpi-value">{data.automations.successRate}%</div>
                  <div className="kpi-label">
                    {data.automations.totalRuns} runs ({data.automations.activeRecipes} active recipes)
                  </div>
                </div>
              </div>

              {/* MODE DISTRIBUTION / MOMENTUM MATRIX */}
              <div className="analytics-section">
                <div className="section-title-row">
                  <h4>Cross-Mode Momentum Matrix</h4>
                  <span className="section-hint">Distribution across workspaces</span>
                </div>

                <div className="mode-momentum-grid">
                  {(['Work', 'Personal', 'Study', 'Projects'] as const).map((mode) => {
                    const count = data.pages.byMode[mode] || 0
                    const pct = data.pages.total > 0
                      ? Math.round((count / data.pages.total) * 100)
                      : 0
                    const color = modeColors[mode]
                    const icon = modeIcons[mode]

                    return (
                      <div
                        key={mode}
                        className="mode-momentum-card"
                        style={{ borderLeftColor: color }}
                        onClick={() => {
                          if (onSwitchMode) {
                            onSwitchMode(mode)
                            onClose()
                          }
                        }}
                        title={`Click to switch to ${mode} mode`}
                      >
                        <div className="mode-card-header">
                          <span className="mode-icon-label">
                            {icon} {mode}
                          </span>
                          <span className="mode-count">{count} pages</span>
                        </div>
                        <div className="mode-progress-track">
                          <div
                            className="mode-progress-fill"
                            style={{ width: `${pct}%`, backgroundColor: color }}
                          ></div>
                        </div>
                        <div className="mode-pct-text">{pct}% of workspace</div>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* CONTENT COMPOSITION & ECOSYSTEM */}
              <div className="analytics-two-col">
                <div className="analytics-panel">
                  <h4>Content Composition</h4>
                  <div className="content-breakdown-list">
                    <div className="breakdown-row">
                      <span className="breakdown-name">Paragraphs</span>
                      <span className="breakdown-val">{data.content.paragraphs}</span>
                    </div>
                    <div className="breakdown-row">
                      <span className="breakdown-name">Headings</span>
                      <span className="breakdown-val">{data.content.headings}</span>
                    </div>
                    <div className="breakdown-row">
                      <span className="breakdown-name">Checklists</span>
                      <span className="breakdown-val">{data.content.checklists}</span>
                    </div>
                    <div className="breakdown-row">
                      <span className="breakdown-name">Code Blocks</span>
                      <span className="breakdown-val">{data.content.codeBlocks}</span>
                    </div>
                    <div className="breakdown-row">
                      <span className="breakdown-name">Lists (Numbered & Bullet)</span>
                      <span className="breakdown-val">{data.content.lists}</span>
                    </div>
                    <div className="breakdown-row total-row">
                      <span className="breakdown-name">Total Content Blocks</span>
                      <span className="breakdown-val">{data.content.totalBlocks}</span>
                    </div>
                  </div>
                </div>

                <div className="analytics-panel">
                  <h4>Ecosystem & Reusability</h4>
                  <div className="ecosystem-stats">
                    <div className="eco-item">
                      <div className="eco-header">
                        <span>📐 Blueprints Library</span>
                        <span className="eco-badge">{data.blueprints.total}</span>
                      </div>
                      <p className="eco-desc">
                        Standardized workspace configurations & content bundles.
                      </p>
                      {onOpenBlueprints && (
                        <button
                          className="btn btn-ghost btn-xs"
                          onClick={() => {
                            onOpenBlueprints()
                            onClose()
                          }}
                        >
                          View Blueprints →
                        </button>
                      )}
                    </div>

                    <div className="eco-item">
                      <div className="eco-header">
                        <span>⚡ Recipe Automations</span>
                        <span className="eco-badge">{data.automations.totalRecipes}</span>
                      </div>
                      <p className="eco-desc">
                        Multi-step deterministic workflows with {data.automations.successfulRuns} successful executions.
                      </p>
                      {onOpenAutomations && (
                        <button
                          className="btn btn-ghost btn-xs"
                          onClick={() => {
                            onOpenAutomations()
                            onClose()
                          }}
                        >
                          View Automations →
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="modal-footer">
          <span className="footer-tip">
            Metrics updated live from your Neon Postgres database.
          </span>
          <button className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
