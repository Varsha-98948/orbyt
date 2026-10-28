import { type OrbytMode } from '../lib/api'

export interface NavbarProps {
  activeMode: OrbytMode
  activeSection: string
  workspaceName?: string
  userName: string
  isMobileSidebarOpen?: boolean
  onToggleMobileSidebar?: () => void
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
  isMobileSidebarOpen,
  onToggleMobileSidebar,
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
        {onToggleMobileSidebar && (
          <button
            type="button"
            className="mobile-nav-toggle-btn"
            onClick={onToggleMobileSidebar}
            aria-label={isMobileSidebarOpen ? 'Close navigation sidebar' : 'Open navigation sidebar'}
            title="Toggle navigation sidebar"
          >
            {isMobileSidebarOpen ? '✕' : '☰'}
          </button>
        )}

        <button
          type="button"
          className="orbyt-brand orbyt-brand-btn"
          onClick={onGoHome}
          title="Go to Home Dashboard"
          aria-label="Orbyt Home Dashboard"
        >
          <div className="mini-orbit" aria-hidden="true">
            <span className="mini-planet" />
          </div>
          <span className="brand-name">Orbyt</span>
        </button>

        <div className="workspace-badge" title={`Connected workspace: ${workspaceName || 'Personal Workspace'}`}>
          <span className="ws-dot" aria-hidden="true" />
          <span className="ws-name">{workspaceName || 'Personal Workspace'}</span>
        </div>
      </div>

      {/* Mode Selector */}
      <nav className="mode-selector-bar" aria-label="Workspace Modes">
        {MODES.map((mode, idx) => {
          const isActive = activeMode === mode.id
          return (
            <button
              key={mode.id}
              type="button"
              className={`mode-btn ${isActive ? 'active' : ''}`}
              style={{
                borderColor: isActive ? mode.color : 'transparent',
              }}
              onClick={() => onSelectMode(mode.id)}
              title={`${mode.label} Mode — ${mode.description} (Alt+${idx + 1})`}
              aria-pressed={isActive}
            >
              <span className="mode-icon" aria-hidden="true">{mode.icon}</span>
              <span className="mode-label">{mode.label}</span>
              {isActive && (
                <span className="active-mode-indicator" style={{ backgroundColor: mode.color }} aria-hidden="true" />
              )}
            </button>
          )
        })}
      </nav>

      <div className="header-right">
        <button
          type="button"
          className="quick-assistant-trigger-btn"
          onClick={() => onOpenAssistant(false)}
          title="Ask Orbyt with Natural Language or Voice (Alt+L)"
          aria-label="Ask Orbyt AI Assistant"
        >
          <span aria-hidden="true">✨</span>
          <span className="assistant-btn-label">Ask Orbyt</span>
          <span
            className="assistant-header-mic-chip"
            onClick={(e) => {
              e.stopPropagation()
              onOpenAssistant(true)
            }}
            title="Speak a voice command with microphone"
            aria-label="Voice command with microphone"
            role="button"
            tabIndex={0}
          >
            🎙️
          </span>
          <kbd className="header-shortcut-kbd">Alt+L</kbd>
        </button>

        {onOpenAnalytics && (
          <button
            type="button"
            className="quick-analytics-trigger-btn"
            onClick={onOpenAnalytics}
            title="Workspace Analytics & Velocity (Ctrl+Shift+A)"
            aria-label="Workspace Analytics & Velocity"
          >
            <span aria-hidden="true">📊</span>
            <span className="analytics-btn-label">Analytics</span>
          </button>
        )}

        <button
          type="button"
          className="quick-search-trigger-btn"
          onClick={onOpenSearch}
          title="Search workspace or run commands (Ctrl+K)"
          aria-label="Search workspace or run commands"
        >
          <span aria-hidden="true">🔍</span>
          <span className="search-btn-label">Search workspace...</span>
          <kbd className="header-shortcut-kbd">Ctrl+K</kbd>
        </button>

        <button
          type="button"
          className="quick-add-btn"
          onClick={onNewPage}
          title="Create page in active mode (Alt+N)"
          aria-label="Create new page in active mode"
        >
          <span className="quick-add-plus" aria-hidden="true">+</span>
          <span className="quick-add-text">New Page</span>
        </button>

        <div className="user-profile-menu">
          <button
            type="button"
            className={`user-profile-btn ${activeSection === 'settings' ? 'active' : ''}`}
            onClick={onOpenSettings}
            title={`Account Settings (${userName})`}
            aria-label="Account & Settings"
          >
            <span className="user-avatar" aria-hidden="true">{userName.charAt(0).toUpperCase()}</span>
          </button>
        </div>
      </div>
    </header>
  )
}
