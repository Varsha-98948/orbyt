import { type OrbytMode } from '../lib/api'

export interface NavbarProps {
  activeMode: OrbytMode
  activeSection: string
  workspaceName?: string
  userName: string
  onSelectMode: (mode: OrbytMode) => void
  onGoHome: () => void
  onOpenSettings: () => void
  onOpenAssistant: (autoListen?: boolean) => void
  onOpenAnalytics?: () => void
  onOpenSearch: () => void
  onNewPage: () => void
}

const MODES: { id: OrbytMode; label: string; icon: string; description: string; color: string }[] = [
  { id: 'Work', label: 'Work', icon: '💼', description: 'Professional tasks, deliverables & team priorities', color: '#38bdf8' },
  { id: 'Personal', label: 'Personal', icon: '🪐', description: 'Personal reflections, ideas & daily notes', color: '#a855f7' },
  { id: 'Study', label: 'Study', icon: '📚', description: 'Research, literature notes & knowledge base', color: '#3b82f6' },
  { id: 'Projects', label: 'Projects', icon: '🛠️', description: 'Systems architecture, design & technical roadmaps', color: '#10b981' },
]

export function Navbar({
  activeMode,
  activeSection,
  workspaceName,
  userName,
  onSelectMode,
  onGoHome,
  onOpenSettings,
  onOpenAssistant,
  onOpenAnalytics,
  onOpenSearch,
  onNewPage,
}: NavbarProps) {
  return (
    <header className="orbyt-header">
      <div className="header-left">
        <button
          type="button"
          className="orbyt-brand orbyt-brand-btn"
          onClick={onGoHome}
          title="Go to Home Dashboard"
        >
          <div className="mini-orbit">
            <span className="mini-planet" />
          </div>
          <span className="brand-name">Orbyt</span>
          <span className="phase-pill">Phase 5: Command System</span>
        </button>

        <div className="workspace-badge" title="Persistent user workspace in Neon Postgres">
          <span className="ws-dot" />
          <span className="ws-name">{workspaceName || 'Personal Workspace'}</span>
        </div>
      </div>

      {/* Mode Selector */}
      <div className="mode-selector-bar">
        {MODES.map((mode, idx) => (
          <button
            key={mode.id}
            type="button"
            className={`mode-btn ${activeMode === mode.id ? 'active' : ''}`}
            style={{
              borderColor: activeMode === mode.id ? mode.color : 'transparent',
            }}
            onClick={() => onSelectMode(mode.id)}
            title={`${mode.description} (Alt+${idx + 1})`}
          >
            <span className="mode-icon">{mode.icon}</span>
            <span className="mode-label">{mode.label}</span>
            {activeMode === mode.id && (
              <span className="active-mode-indicator" style={{ backgroundColor: mode.color }} />
            )}
          </button>
        ))}
      </div>

      <div className="header-right">
        <button
          type="button"
          className="quick-assistant-trigger-btn"
          onClick={() => onOpenAssistant(false)}
          title="Ask Orbyt with Natural Language or Voice (Alt+L)"
        >
          <span>✨</span>
          <span className="assistant-btn-label">Ask Orbyt</span>
          <span
            className="assistant-header-mic-chip"
            onClick={(e) => {
              e.stopPropagation()
              onOpenAssistant(true)
            }}
            title="Speak a voice command with microphone"
          >
            🎙️
          </span>
          <kbd>Alt+L</kbd>
        </button>

        {onOpenAnalytics && (
          <button
            type="button"
            className="quick-analytics-trigger-btn"
            onClick={onOpenAnalytics}
            title="Workspace Analytics & Velocity (Ctrl+Shift+A)"
          >
            <span>📊</span>
            <span className="analytics-btn-label">Analytics</span>
          </button>
        )}

        <button
          type="button"
          className="quick-search-trigger-btn"
          onClick={onOpenSearch}
          title="Search workspace or run commands (Ctrl+K)"
        >
          <span>🔍</span>
          <span>Search or jump to...</span>
          <kbd>Ctrl+K</kbd>
        </button>

        <button
          type="button"
          className="quick-add-btn"
          onClick={onNewPage}
          title="Create page in active mode (Alt+N)"
        >
          + New Page
        </button>

        <div className="user-profile-menu">
          <button
            type="button"
            className={`user-profile-btn ${activeSection === 'settings' ? 'active' : ''}`}
            onClick={onOpenSettings}
            title="Settings & Account"
          >
            <span className="user-avatar">{userName.charAt(0).toUpperCase()}</span>
          </button>
        </div>
      </div>
    </header>
  )
}
