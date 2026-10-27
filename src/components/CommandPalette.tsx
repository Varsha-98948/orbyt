import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import {
  type ActionContext,
  type ActionDefinition,
  type ActionRegistry,
} from '../lib/actions'
import {
  type SearchResultItem,
  type WorkspacePage,
  searchWorkspace,
} from '../lib/api'

interface CommandPaletteProps {
  isOpen: boolean
  onClose: () => void
  context: ActionContext
  registry: ActionRegistry
  initialQuery?: string
}

interface ActionPaletteItem {
  kind: 'action'
  id: string
  action: ActionDefinition
  label: string
  description: string
  icon: string
  shortcut?: string
  badge?: string
  mode?: string
}

interface SearchResultPaletteItem {
  kind: 'search_result'
  id: string
  item: SearchResultItem
  label: string
  subtitle: string
  icon: string
  mode: string
  snippet?: string
}

type PaletteItem = ActionPaletteItem | SearchResultPaletteItem

const MODE_COLORS: Record<string, string> = {
  Work: '#3b82f6',
  Personal: '#8b5cf6',
  Study: '#10b981',
  Projects: '#f59e0b',
}

export function CommandPalette({
  isOpen,
  onClose,
  context,
  registry,
  initialQuery = '',
}: CommandPaletteProps) {
  const [query, setQuery] = useState(initialQuery)
  const [activeFilter, setActiveFilter] = useState<'all' | 'commands' | 'pages' | 'tasks'>('all')
  const [searchResults, setSearchResults] = useState<SearchResultItem[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [selectedIndex, setSelectedIndex] = useState(0)

  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const searchAbortRef = useRef<AbortController | null>(null)

  // Focus input on open
  useEffect(() => {
    if (isOpen) {
      setQuery(initialQuery)
      setSelectedIndex(0)
      setActiveFilter('all')
      setSearchError(null)
      setTimeout(() => {
        inputRef.current?.focus()
        inputRef.current?.select()
      }, 50)
    } else {
      setSearchResults([])
      setIsSearching(false)
    }
  }, [isOpen, initialQuery])

  // Debounced server search for content
  useEffect(() => {
    if (!isOpen) return

    const trimmed = query.trim()
    if (!trimmed || activeFilter === 'commands') {
      setSearchResults([])
      setIsSearching(false)
      setSearchError(null)
      return
    }

    if (searchAbortRef.current) {
      searchAbortRef.current.abort()
    }

    const abortController = new AbortController()
    searchAbortRef.current = abortController

    const timer = setTimeout(async () => {
      setIsSearching(true)
      setSearchError(null)
      try {
        const results = await searchWorkspace(
          trimmed,
          { signal: abortController.signal },
          context.sessionToken || undefined
        )
        setSearchResults(results)
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return
        }
        console.warn('CommandPalette search error:', err)
        setSearchError('Search request failed. Showing available actions.')
      } finally {
        setIsSearching(false)
      }
    }, 220)

    return () => {
      clearTimeout(timer)
      abortController.abort()
    }
  }, [query, isOpen, activeFilter, context.sessionToken])

  // Filter and match registered actions
  const matchedActions = useMemo<ActionPaletteItem[]>(() => {
    if (activeFilter === 'pages' || activeFilter === 'tasks') {
      return []
    }

    const available = registry.getAvailable(context)
    const q = query.trim().toLowerCase()

    const actionItems: ActionPaletteItem[] = []

    // 0. Prepend Natural Language interpretation if user types a sentence or request
    if (query.trim().length > 2) {
      actionItems.push({
        kind: 'action',
        id: 'action-ask-assistant',
        action: {
          id: 'action-ask-assistant',
          label: `Ask Orbyt: "${query}"`,
          description: 'Execute as natural language command with safety confirmation and voice feedback',
          category: 'assistant',
          icon: '✨',
          run: (ctx) => {
            onClose()
            ctx.openAssistantModal?.(query)
          },
        },
        label: `Ask Orbyt: "${query}"`,
        description: 'Execute as natural language command with safety confirmation and voice feedback',
        icon: '✨',
        badge: 'Natural Language',
      })
    }

    // 1. Matched registered system actions
    for (const a of available) {
      const label = typeof a.label === 'function' ? a.label(context) : a.label
      const desc = a.description || ''
      const keywords = a.keywords || []

      const isMatch =
        !q ||
        label.toLowerCase().includes(q) ||
        desc.toLowerCase().includes(q) ||
        keywords.some((kw) => kw.toLowerCase().includes(q)) ||
        (a.shortcut && a.shortcut.toLowerCase().includes(q))

      if (isMatch) {
        actionItems.push({
          kind: 'action',
          id: a.id,
          action: a,
          label,
          description: desc,
          icon: a.icon || '⚡',
          shortcut: a.shortcut,
        })
      }
    }

    // 2. Add quick navigation to pinned/favourite pages when query is empty or matches
    if (!q || q.startsWith('pin') || q.startsWith('fav') || q.startsWith('page')) {
      const pinnedPages = context.pages.filter((p) => p.pinned)
      for (const p of pinnedPages) {
        if (!q || p.title.toLowerCase().includes(q) || q.startsWith('pin')) {
          actionItems.push({
            kind: 'action',
            id: `pin-nav-${p.id}`,
            action: {
              id: `pin-nav-${p.id}`,
              label: p.title,
              description: `Jump to pinned page in ${p.mode}`,
              category: 'navigation',
              icon: p.icon || '📌',
              run: async (ctx) => {
                if (p.mode !== ctx.activeMode) {
                  await ctx.switchMode(p.mode)
                }
                ctx.selectPage(p)
              },
            },
            label: p.title,
            description: `Pinned page in ${p.mode}`,
            icon: p.icon || '📌',
            badge: 'Pinned',
            mode: p.mode,
          })
        }
      }
    }

    return actionItems
  }, [registry, context, query, activeFilter])

  // Filter and map search results
  const matchedSearchResults = useMemo<SearchResultPaletteItem[]>(() => {
    if (activeFilter === 'commands') {
      return []
    }

    const items: SearchResultPaletteItem[] = []
    for (const res of searchResults) {
      if (activeFilter === 'pages' && res.type !== 'page' && res.type !== 'content') {
        continue
      }
      if (activeFilter === 'tasks' && res.type !== 'task' && res.type !== 'deadline') {
        continue
      }

      items.push({
        kind: 'search_result',
        id: res.id,
        item: res,
        label: res.title,
        subtitle: res.subtitle || `${res.type} in ${res.mode}`,
        icon: res.icon || (res.type === 'page' ? '📄' : res.type === 'task' ? '☑️' : '📝'),
        mode: res.mode,
        snippet: res.snippet,
      })
    }
    return items
  }, [searchResults, activeFilter])

  // Combined selectable items
  const combinedItems = useMemo<PaletteItem[]>(() => {
    // If user typed '>', prioritize actions
    if (query.trim().startsWith('>')) {
      return [...matchedActions, ...matchedSearchResults]
    }
    return [...matchedActions, ...matchedSearchResults]
  }, [matchedActions, matchedSearchResults, query])

  // Clamp selectedIndex when items change
  useEffect(() => {
    setSelectedIndex((prev) => {
      if (combinedItems.length === 0) return 0
      return Math.min(prev, combinedItems.length - 1)
    })
  }, [combinedItems.length])

  // Scroll active item into view
  useEffect(() => {
    if (!listRef.current) return
    const activeEl = listRef.current.querySelector<HTMLElement>('.palette-item.is-selected')
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' })
    }
  }, [selectedIndex])

  // Execution handler
  const handleExecuteItem = useCallback(
    async (item: PaletteItem) => {
      onClose()
      if (item.kind === 'action') {
        await registry.execute(item.action.id, context)
      } else {
        const sr = item.item
        // 1. Switch mode if necessary
        if (sr.mode && sr.mode !== context.activeMode) {
          await context.switchMode(sr.mode)
        }

        // 2. Open page or target item
        if (sr.type === 'page' || sr.pageId) {
          const targetPageId = sr.pageId || sr.rawId
          let targetPage = context.pages.find((p) => p.id === targetPageId)
          if (!targetPage && sr.pageId) {
            targetPage = context.pages.find((p) => p.id === sr.pageId)
          }

          if (targetPage) {
            context.selectPage(targetPage)
          } else if (targetPageId) {
            // Synthesize minimal page reference if not yet in cache
            const syntheticPage: WorkspacePage = {
              id: targetPageId,
              workspace_id: '',
              title: sr.type === 'page' ? sr.title : 'Selected Page',
              content: '',
              icon: sr.icon || '📄',
              mode: sr.mode,
              pinned: false,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            }
            context.selectPage(syntheticPage)
          }
        } else if (sr.type === 'deadline') {
          context.openDeadlinesModal()
        } else if (sr.type === 'link' && sr.url) {
          window.open(sr.url, '_blank', 'noopener,noreferrer')
        }
      }
    },
    [context, registry, onClose]
  )

  // Keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
      return
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (combinedItems.length === 0) return
      setSelectedIndex((prev) => (prev + 1) % combinedItems.length)
      return
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (combinedItems.length === 0) return
      setSelectedIndex((prev) => (prev - 1 + combinedItems.length) % combinedItems.length)
      return
    }

    if (e.key === 'Enter') {
      e.preventDefault()
      const current = combinedItems[selectedIndex]
      if (current) {
        handleExecuteItem(current)
      }
    }
  }

  if (!isOpen) return null

  return (
    <div className="command-palette-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="command-palette-modal" onClick={(e) => e.stopPropagation()}>
        {/* Top search input bar */}
        <div className="palette-input-wrapper">
          <span className="palette-search-icon">🔍</span>
          <input
            ref={inputRef}
            type="text"
            className="palette-search-input"
            placeholder="Type a command or search pages, notes, tasks..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setSelectedIndex(0)
            }}
            onKeyDown={handleKeyDown}
          />
          {query && (
            <button
              type="button"
              className="palette-clear-btn"
              onClick={() => {
                setQuery('')
                inputRef.current?.focus()
              }}
              title="Clear search"
            >
              ✕
            </button>
          )}
          <button
            type="button"
            className="palette-voice-btn"
            onClick={() => {
              onClose()
              context.openAssistantModal?.(undefined, true)
            }}
            title="Speak a voice command with microphone (Speech-to-Text)"
          >
            🎙️
          </button>
          <span className="palette-esc-badge">ESC</span>
        </div>

        {/* Filter chips */}
        <div className="palette-filter-bar">
          <button
            type="button"
            className={`palette-filter-chip ${activeFilter === 'all' ? 'active' : ''}`}
            onClick={() => {
              setActiveFilter('all')
              inputRef.current?.focus()
            }}
          >
            All
          </button>
          <button
            type="button"
            className={`palette-filter-chip ${activeFilter === 'commands' ? 'active' : ''}`}
            onClick={() => {
              setActiveFilter('commands')
              inputRef.current?.focus()
            }}
          >
            ⚡ Commands
          </button>
          <button
            type="button"
            className={`palette-filter-chip ${activeFilter === 'pages' ? 'active' : ''}`}
            onClick={() => {
              setActiveFilter('pages')
              inputRef.current?.focus()
            }}
          >
            📄 Pages
          </button>
          <button
            type="button"
            className={`palette-filter-chip ${activeFilter === 'tasks' ? 'active' : ''}`}
            onClick={() => {
              setActiveFilter('tasks')
              inputRef.current?.focus()
            }}
          >
            ☑️ Tasks & Deadlines
          </button>

          {isSearching && (
            <span className="palette-searching-indicator">
              <span className="spinner-mini"></span> Searching database...
            </span>
          )}
        </div>

        {searchError && <div className="palette-error-notice">{searchError}</div>}

        {/* Results list */}
        <div className="palette-results-list" ref={listRef}>
          {combinedItems.length === 0 ? (
            <div className="palette-empty-state">
              <span className="palette-empty-icon">🪐</span>
              <p>No matching commands or workspace content found.</p>
              <span className="palette-empty-hint">
                Try searching for a page title, task text, or press ESC to dismiss.
              </span>
            </div>
          ) : (
            <>
              {/* Actions section */}
              {matchedActions.length > 0 && (
                <div className="palette-section-group">
                  <div className="palette-section-title">
                    <span>⚡ Actions & Shortcuts</span>
                    <span className="palette-section-count">{matchedActions.length}</span>
                  </div>
                  {matchedActions.map((item: ActionPaletteItem) => {
                    const globalIdx = combinedItems.indexOf(item)
                    const isSelected = globalIdx === selectedIndex
                    return (
                      <div
                        key={item.id}
                        className={`palette-item ${isSelected ? 'is-selected' : ''}`}
                        onClick={() => handleExecuteItem(item)}
                        onMouseEnter={() => setSelectedIndex(globalIdx)}
                      >
                        <span className="palette-item-icon">{item.icon}</span>
                        <div className="palette-item-text">
                          <div className="palette-item-label-row">
                            <span className="palette-item-label">{item.label}</span>
                            {item.badge && <span className="palette-badge-pill">{item.badge}</span>}
                            {item.mode && (
                              <span
                                className="palette-mode-pill"
                                style={{
                                  borderColor: (item.mode && MODE_COLORS[item.mode]) || '#8b5cf6',
                                  color: (item.mode && MODE_COLORS[item.mode]) || '#8b5cf6',
                                }}
                              >
                                {item.mode}
                              </span>
                            )}
                          </div>
                          <span className="palette-item-desc">{item.description}</span>
                        </div>
                        {item.shortcut && (
                          <kbd className="palette-item-shortcut">{item.shortcut}</kbd>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}

              {/* Workspace Content section */}
              {matchedSearchResults.length > 0 && (
                <div className="palette-section-group">
                  <div className="palette-section-title">
                    <span>📚 Workspace Content Matches</span>
                    <span className="palette-section-count">{matchedSearchResults.length}</span>
                  </div>
                  {matchedSearchResults.map((item: SearchResultPaletteItem) => {
                    const globalIdx = combinedItems.indexOf(item)
                    const isSelected = globalIdx === selectedIndex
                    return (
                      <div
                        key={item.id}
                        className={`palette-item ${isSelected ? 'is-selected' : ''}`}
                        onClick={() => handleExecuteItem(item)}
                        onMouseEnter={() => setSelectedIndex(globalIdx)}
                      >
                        <span className="palette-item-icon">{item.icon}</span>
                        <div className="palette-item-text">
                          <div className="palette-item-label-row">
                            <span className="palette-item-label">{item.label}</span>
                            <span
                              className="palette-mode-pill"
                              style={{
                                borderColor: (item.mode && MODE_COLORS[item.mode]) || '#8b5cf6',
                                color: (item.mode && MODE_COLORS[item.mode]) || '#8b5cf6',
                              }}
                            >
                              {item.mode}
                            </span>
                          </div>
                          <span className="palette-item-desc">{item.subtitle}</span>
                          {item.snippet && (
                            <div className="palette-item-snippet">"{item.snippet}"</div>
                          )}
                        </div>
                        <span className="palette-item-type-badge">{item.item.type}</span>
                      </div>
                    )
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer cues */}
        <div className="palette-footer">
          <div className="palette-footer-cues">
            <span>
              <kbd>↑</kbd> <kbd>↓</kbd> Navigate
            </span>
            <span>
              <kbd>↵</kbd> Execute
            </span>
            <span>
              <kbd>ESC</kbd> Close
            </span>
          </div>
          <div className="palette-footer-mode">
            Active Mode: <strong>{context.activeMode}</strong>
          </div>
        </div>
      </div>
    </div>
  )
}
