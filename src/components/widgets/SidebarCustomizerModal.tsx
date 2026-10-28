import { useEffect } from 'react'
import { type SidebarPreferences } from '../../lib/api'

interface SidebarCustomizerModalProps {
  preferences: SidebarPreferences
  modeName?: string
  modeColor?: string
  onUpdatePreferences: (next: SidebarPreferences) => void
  onResetPreferences: () => void
  onClose: () => void
}

export function SidebarCustomizerModal({
  preferences,
  modeName,
  modeColor,
  onUpdatePreferences,
  onResetPreferences,
  onClose,
}: SidebarCustomizerModalProps) {
  const sections = preferences.sections

  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const handleToggleVisible = (id: string) => {
    const updated = sections.map((s) => {
      if (s.id === id) {
        // Essential nav_home is locked so user cannot accidentally lock themselves out
        if (s.locked) return s
        return { ...s, visible: !s.visible }
      }
      return s
    })
    onUpdatePreferences({ sections: updated })
  }

  const handleMove = (index: number, direction: 'up' | 'down') => {
    if (direction === 'up' && index === 0) return
    if (direction === 'down' && index === sections.length - 1) return

    const targetIndex = direction === 'up' ? index - 1 : index + 1
    const updated = [...sections]
    const [moved] = updated.splice(index, 1)
    updated.splice(targetIndex, 0, moved)

    onUpdatePreferences({ sections: updated })
  }

  const handleReset = () => {
    const targetMsg = modeName
      ? `Reset sidebar navigation layout for ${modeName} mode to standard defaults?`
      : 'Reset sidebar navigation layout to standard defaults?'
    if (window.confirm(targetMsg)) {
      onResetPreferences()
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card sidebar-customizer-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-header-text">
            <div className="modal-title-row">
              <h3>Customize Sidebar Navigation</h3>
              {modeName && (
                <span
                  className="mode-indicator-chip"
                  style={{ borderColor: modeColor || '#8b5cf6', color: modeColor || '#8b5cf6' }}
                >
                  {modeName} Mode
                </span>
              )}
            </div>
            <p>Show, hide, and reorder sections for this mode. Changes apply instantly.</p>
          </div>
          <button type="button" className="modal-close" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="sidebar-sections-customizer-list">
          {sections.map((section, index) => (
            <div key={section.id} className="sidebar-config-row">
              <div className="config-row-left">
                <div className="reorder-btns">
                  <button
                    type="button"
                    className="order-btn"
                    onClick={() => handleMove(index, 'up')}
                    disabled={index === 0}
                    title="Move section up"
                  >
                    ▲
                  </button>
                  <button
                    type="button"
                    className="order-btn"
                    onClick={() => handleMove(index, 'down')}
                    disabled={index === sections.length - 1}
                    title="Move section down"
                  >
                    ▼
                  </button>
                </div>

                <div className="section-label-group">
                  <span className="section-label-text">{section.label}</span>
                  {section.locked && (
                    <span className="locked-pill" title="Essential primary navigation">
                      Locked
                    </span>
                  )}
                </div>
              </div>

              <div className="config-row-right">
                <label className="toggle-switch-label">
                  <input
                    type="checkbox"
                    className="toggle-checkbox"
                    checked={section.visible}
                    disabled={section.locked}
                    onChange={() => handleToggleVisible(section.id)}
                  />
                  <span className="toggle-slider" />
                  <span className="toggle-status-text">
                    {section.visible ? 'Visible' : 'Hidden'}
                  </span>
                </label>
              </div>
            </div>
          ))}
        </div>

        <div className="modal-actions-space-between">
          <button
            type="button"
            className="secondary-btn danger-link"
            onClick={handleReset}
          >
            Reset Defaults
          </button>
          <button type="button" className="primary-btn" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
