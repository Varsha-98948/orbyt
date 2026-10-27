import { useState, useEffect, useCallback } from 'react'
import { type PageBacklink, type OrbytMode, fetchPageBacklinks } from '../lib/api'

interface PageBacklinksProps {
  pageId: string
  pageTitle: string
  sessionToken?: string
  accentColor?: string
  onNavigateToPage: (pageId: string, mode: OrbytMode) => void
}

export function PageBacklinks({
  pageId,
  pageTitle,
  sessionToken,
  accentColor = '#8b5cf6',
  onNavigateToPage,
}: PageBacklinksProps) {
  const [backlinks, setBacklinks] = useState<PageBacklink[]>([])
  const [loading, setLoading] = useState(true)
  const [isExpanded, setIsExpanded] = useState(true)

  const loadBacklinks = useCallback(async () => {
    if (!pageId) return
    setLoading(true)
    try {
      const res = await fetchPageBacklinks(pageId, sessionToken)
      setBacklinks(res.backlinks)
    } catch (err) {
      console.error('Failed to fetch backlinks:', err)
      setBacklinks([])
    } finally {
      setLoading(false)
    }
  }, [pageId, sessionToken])

  useEffect(() => {
    loadBacklinks()
  }, [loadBacklinks])

  const highlightSnippet = (snippet: string, target: string) => {
    if (!target) return snippet
    const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const regex = new RegExp(`(${escaped})`, 'gi')
    const parts = snippet.split(regex)

    return parts.map((part, i) =>
      part.toLowerCase() === target.toLowerCase() ? (
        <mark key={i} className="backlink-mark">
          {part}
        </mark>
      ) : (
        part
      )
    )
  }

  const getModeColor = (mode: string) => {
    switch (mode) {
      case 'Work':
        return '#38bdf8'
      case 'Study':
        return '#3b82f6'
      case 'Projects':
        return '#10b981'
      case 'Personal':
      default:
        return '#a855f7'
    }
  }

  return (
    <div
      className="page-backlinks-container"
      style={{ '--accent-color': accentColor } as React.CSSProperties}
    >
      <div
        className="backlinks-header"
        onClick={() => setIsExpanded((prev) => !prev)}
        title="Toggle linked references"
      >
        <div className="header-left">
          <span className="backlinks-icon">🔗</span>
          <span className="backlinks-title">Linked References & Backlinks</span>
          <span className="backlinks-badge">
            {loading ? '...' : backlinks.length}
          </span>
        </div>
        <button
          type="button"
          className="backlinks-toggle-btn"
          aria-label={isExpanded ? 'Collapse backlinks' : 'Expand backlinks'}
        >
          {isExpanded ? '▼' : '▶'}
        </button>
      </div>

      {isExpanded && (
        <div className="backlinks-body">
          {loading ? (
            <div className="backlinks-loading">
              <span className="spinner-sm"></span> Finding referencing pages...
            </div>
          ) : backlinks.length === 0 ? (
            <div className="backlinks-empty">
              <p>No other pages link to <strong>{pageTitle}</strong> yet.</p>
              <p className="empty-subtext">
                Mention <code>"{pageTitle}"</code> or <code>[[{pageTitle}]]</code> on any page to create an automatic bidirectional reference.
              </p>
            </div>
          ) : (
            <div className="backlinks-list">
              {backlinks.map((link) => {
                const modeColor = getModeColor(link.mode)
                return (
                  <div
                    key={link.pageId}
                    className="backlink-card"
                    onClick={() => onNavigateToPage(link.pageId, link.mode)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') onNavigateToPage(link.pageId, link.mode)
                    }}
                  >
                    <div className="backlink-card-header">
                      <div className="page-identity">
                        <span className="page-icon">{link.icon}</span>
                        <span className="page-title">{link.title}</span>
                      </div>
                      <div className="backlink-meta">
                        <span
                          className="mode-badge"
                          style={{ borderColor: modeColor, color: modeColor }}
                        >
                          {link.mode}
                        </span>
                        <span className="mention-count">
                          {link.mentionCount} {link.mentionCount === 1 ? 'mention' : 'mentions'}
                        </span>
                      </div>
                    </div>

                    <div className="backlink-snippets">
                      {link.snippets.map((snip, sIdx) => (
                        <div key={sIdx} className="snippet-row">
                          <span className="snippet-quote">“</span>
                          <span className="snippet-text">
                            {highlightSnippet(snip, pageTitle)}
                          </span>
                          <span className="snippet-quote">”</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
