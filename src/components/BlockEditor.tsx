import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import {
  type PageBlock,
  type BlockType,
  fetchPageBlocks,
  savePageBlocks,
} from '../lib/api'

interface BlockEditorProps {
  pageId: string
  pageTitle: string
  sessionToken?: string
  accentColor?: string
}

type SaveStatus = 'saved' | 'saving' | 'error' | 'idle'

const BLOCK_TYPES: { type: BlockType; label: string; icon: string; shortcut: string }[] = [
  { type: 'paragraph', label: 'Paragraph', icon: '¶', shortcut: 'Normal text' },
  { type: 'heading', label: 'Heading 1', icon: 'H1', shortcut: 'Section heading' },
  { type: 'heading', label: 'Heading 2', icon: 'H2', shortcut: 'Sub-section' },
  { type: 'heading', label: 'Heading 3', icon: 'H3', shortcut: 'Small header' },
  { type: 'bulleted_list', label: 'Bullet List', icon: '•', shortcut: 'Unordered point' },
  { type: 'numbered_list', label: 'Numbered List', icon: '1.', shortcut: 'Ordered sequence' },
  { type: 'checklist', label: 'Checklist', icon: '☑', shortcut: 'Interactive task' },
  { type: 'code', label: 'Code Block', icon: '</>', shortcut: 'Monospaced snippet' },
]

export function BlockEditor({ pageId, sessionToken, accentColor = '#8b5cf6' }: BlockEditorProps) {
  const [blocks, setBlocks] = useState<PageBlock[]>([])
  const [loading, setLoading] = useState(true)
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle')
  const [lastSavedTime, setLastSavedTime] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  // Track revision to guard against out-of-order stale network requests
  const revisionRef = useRef(0)
  const latestBlocksRef = useRef<PageBlock[]>([])
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isInitialLoadRef = useRef(true)

  // Calculate numbered list indices dynamically
  const numberedListIndices = useMemo(() => {
    const indices: number[] = []
    let count = 0
    for (let i = 0; i < blocks.length; i++) {
      if (blocks[i].type === 'numbered_list') {
        const prev = blocks[i - 1]
        if (!prev || prev.type !== 'numbered_list') {
          count = 1
        } else {
          count++
        }
        indices[i] = count
      } else {
        indices[i] = 0
      }
    }
    return indices
  }, [blocks])

  // Fetch page blocks on mount or pageId change
  useEffect(() => {
    let cancelled = false
    isInitialLoadRef.current = true
    setLoading(true)
    setSaveStatus('idle')
    setErrorMessage(null)

    async function load() {
      try {
        const loaded = await fetchPageBlocks(pageId, sessionToken)
        if (cancelled) return
        if (loaded.length === 0) {
          const starter: PageBlock = {
            type: 'paragraph',
            content: '',
            position: 0,
            properties: {},
          }
          setBlocks([starter])
          latestBlocksRef.current = [starter]
        } else {
          setBlocks(loaded)
          latestBlocksRef.current = loaded
        }
      } catch (err: unknown) {
        if (cancelled) return
        setErrorMessage(err instanceof Error ? err.message : 'Failed to load page blocks')
      } finally {
        if (!cancelled) {
          setLoading(false)
          // Delay allowing autosave trigger so initial load doesn't fire redundant save
          setTimeout(() => {
            isInitialLoadRef.current = false
          }, 300)
        }
      }
    }

    load()
    return () => {
      cancelled = true
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)
    }
  }, [pageId, sessionToken])

  // Atomic autosave function
  const triggerSave = useCallback(
    async (blocksToSave: PageBlock[]) => {
      if (blocksToSave.length === 0) return
      const currentRev = ++revisionRef.current
      setSaveStatus('saving')
      setErrorMessage(null)

      try {
        const result = await savePageBlocks(pageId, blocksToSave, sessionToken)
        // Guard against stale responses: only update if this is the newest request
        if (currentRev === revisionRef.current) {
          setSaveStatus('saved')
          setLastSavedTime(
            new Date(result.savedAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })
          )
        }
      } catch (err: unknown) {
        if (currentRev === revisionRef.current) {
          setSaveStatus('error')
          setErrorMessage(err instanceof Error ? err.message : 'Save failed. Edits kept safely in memory.')
        }
      }
    },
    [pageId, sessionToken]
  )

  // Queue debounced autosave
  const queueAutosave = useCallback(
    (newBlocks: PageBlock[]) => {
      setBlocks(newBlocks)
      latestBlocksRef.current = newBlocks
      if (isInitialLoadRef.current) return

      setSaveStatus('saving')
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = setTimeout(() => {
        triggerSave(latestBlocksRef.current)
      }, 700)
    },
    [triggerSave]
  )

  // Block modification handlers
  const handleContentChange = (index: number, content: string) => {
    const updated = [...blocks]
    updated[index] = { ...updated[index], content }
    queueAutosave(updated)
  }

  const handlePropertyChange = (index: number, key: string, value: unknown) => {
    const updated = [...blocks]
    const currentProps = updated[index].properties || {}
    updated[index] = {
      ...updated[index],
      properties: { ...currentProps, [key]: value },
    }
    queueAutosave(updated)
  }

  const handleTypeChange = (index: number, type: BlockType, level?: 1 | 2 | 3) => {
    const updated = [...blocks]
    const props = { ...(updated[index].properties || {}) }
    if (type === 'heading') {
      props.level = level || 1
    } else {
      delete props.level
    }
    updated[index] = { ...updated[index], type, properties: props }
    queueAutosave(updated)
  }

  const handleAddBlock = (index: number, type: BlockType = 'paragraph', level?: 1 | 2 | 3) => {
    const newBlock: PageBlock = {
      type,
      content: '',
      properties: type === 'heading' ? { level: level || 1 } : {},
      position: index + 1,
    }
    const updated = [...blocks]
    updated.splice(index + 1, 0, newBlock)
    // Re-index contiguous positions
    const reindexed = updated.map((b, i) => ({ ...b, position: i }))
    queueAutosave(reindexed)
  }

  const handleDeleteBlock = (index: number) => {
    if (blocks.length <= 1) {
      // Keep at least one empty paragraph block
      const resetBlock: PageBlock = {
        type: 'paragraph',
        content: '',
        properties: {},
        position: 0,
      }
      queueAutosave([resetBlock])
      return
    }
    const updated = blocks.filter((_, i) => i !== index).map((b, i) => ({ ...b, position: i }))
    queueAutosave(updated)
  }

  const handleMoveBlock = (index: number, direction: 'up' | 'down') => {
    if (direction === 'up' && index === 0) return
    if (direction === 'down' && index === blocks.length - 1) return

    const targetIndex = direction === 'up' ? index - 1 : index + 1
    const updated = [...blocks]
    const [moved] = updated.splice(index, 1)
    updated.splice(targetIndex, 0, moved)
    const reindexed = updated.map((b, i) => ({ ...b, position: i }))
    queueAutosave(reindexed)
  }

  // Keyboard navigation inside block inputs
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>, index: number) => {
    const block = blocks[index]

    if (e.key === 'Enter' && !e.shiftKey) {
      if (block.type === 'code') {
        // Allow normal newline inside code blocks
        return
      }
      e.preventDefault()

      // When pressing enter on lists or checklists, continue with same block type
      if (['bulleted_list', 'numbered_list', 'checklist'].includes(block.type)) {
        if (!block.content.trim()) {
          // Empty list item turns into a normal paragraph
          handleTypeChange(index, 'paragraph')
          return
        }
        handleAddBlock(index, block.type)
        return
      }

      handleAddBlock(index, 'paragraph')
    } else if (e.key === 'Backspace' && !block.content) {
      if (block.type !== 'paragraph') {
        e.preventDefault()
        handleTypeChange(index, 'paragraph')
      } else if (blocks.length > 1) {
        e.preventDefault()
        handleDeleteBlock(index)
      }
    }
  }

  if (loading) {
    return (
      <div className="block-editor-loading">
        <span className="spinner-icon">⚡</span>
        <p>Loading blocks from Neon Postgres...</p>
      </div>
    )
  }

  return (
    <div className="block-editor-container">
      {/* Editor Status & Autosave Bar */}
      <div className="block-editor-toolbar">
        <div className="editor-info-left">
          <span className="block-count-badge">
            {blocks.length} {blocks.length === 1 ? 'block' : 'blocks'}
          </span>
          <span className="editor-mode-hint">Click '+' or press Enter to add blocks</span>
        </div>

        <div className="editor-status-right">
          {saveStatus === 'saving' && (
            <span className="save-indicator saving">
              <span className="pulsing-dot" /> Saving to Postgres...
            </span>
          )}
          {saveStatus === 'saved' && (
            <span className="save-indicator saved">
              <span className="check-icon">✓</span> Saved {lastSavedTime ? `at ${lastSavedTime}` : ''}
            </span>
          )}
          {saveStatus === 'error' && (
            <div className="save-error-wrap">
              <span className="save-indicator error">
                ⚠ {errorMessage || 'Save error'}
              </span>
              <button
                type="button"
                className="retry-save-btn"
                onClick={() => triggerSave(latestBlocksRef.current)}
              >
                Retry
              </button>
            </div>
          )}
          {saveStatus === 'idle' && (
            <span className="save-indicator idle">
              <span className="idle-dot" /> All changes persistent
            </span>
          )}
        </div>
      </div>

      {/* Blocks Rendering List */}
      <div className="blocks-stream">
        {blocks.map((block, index) => {
          const itemNumber = numberedListIndices[index] || 1
          const headingLevel = block.properties?.level || 1

          return (
            <div
              key={block.id || `temp-${index}`}
              className={`block-row block-${block.type} ${
                block.type === 'heading' ? `block-heading-${headingLevel}` : ''
              }`}
            >
              {/* Left Action Controls (Reorder, Type Changer, Delete) */}
              <div className="block-controls">
                <div className="block-move-btns">
                  <button
                    type="button"
                    className="block-tool-btn move-up"
                    onClick={() => handleMoveBlock(index, 'up')}
                    disabled={index === 0}
                    title="Move up"
                  >
                    ▲
                  </button>
                  <button
                    type="button"
                    className="block-tool-btn move-down"
                    onClick={() => handleMoveBlock(index, 'down')}
                    disabled={index === blocks.length - 1}
                    title="Move down"
                  >
                    ▼
                  </button>
                </div>

                {/* Block Type Dropdown */}
                <select
                  className="block-type-select"
                  value={
                    block.type === 'heading'
                      ? `heading-${headingLevel}`
                      : block.type
                  }
                  onChange={(e) => {
                    const val = e.target.value
                    if (val.startsWith('heading-')) {
                      const lvl = parseInt(val.replace('heading-', ''), 10) as 1 | 2 | 3
                      handleTypeChange(index, 'heading', lvl)
                    } else {
                      handleTypeChange(index, val as BlockType)
                    }
                  }}
                  title="Change block type"
                >
                  <option value="paragraph">¶ Paragraph</option>
                  <option value="heading-1">H1 Heading 1</option>
                  <option value="heading-2">H2 Heading 2</option>
                  <option value="heading-3">H3 Heading 3</option>
                  <option value="bulleted_list">• Bullet List</option>
                  <option value="numbered_list">1. Numbered List</option>
                  <option value="checklist">☑ Checklist</option>
                  <option value="code">&lt;/&gt; Code Block</option>
                </select>

                <button
                  type="button"
                  className="block-tool-btn delete-btn"
                  onClick={() => handleDeleteBlock(index)}
                  title="Delete block"
                >
                  ✕
                </button>
              </div>

              {/* Block Content Canvas */}
              <div className="block-content-wrapper">
                {/* Paragraph */}
                {block.type === 'paragraph' && (
                  <textarea
                    rows={Math.max(1, (block.content.match(/\n/g) || []).length + 1)}
                    className="block-textarea block-paragraph-input"
                    placeholder="Write a thought, insight, or note..."
                    value={block.content}
                    onChange={(e) => handleContentChange(index, e.target.value)}
                    onKeyDown={(e) => handleKeyDown(e, index)}
                  />
                )}

                {/* Headings */}
                {block.type === 'heading' && (
                  <input
                    type="text"
                    className={`block-heading-input heading-level-${headingLevel}`}
                    placeholder={`Heading ${headingLevel}...`}
                    value={block.content}
                    onChange={(e) => handleContentChange(index, e.target.value)}
                    onKeyDown={(e) => handleKeyDown(e, index)}
                    style={{
                      borderLeftColor: accentColor,
                    }}
                  />
                )}

                {/* Bulleted List */}
                {block.type === 'bulleted_list' && (
                  <div className="list-item-wrapper bullet-item">
                    <span className="bullet-symbol" style={{ color: accentColor }}>
                      •
                    </span>
                    <textarea
                      rows={Math.max(1, (block.content.match(/\n/g) || []).length + 1)}
                      className="block-textarea block-list-input"
                      placeholder="List item..."
                      value={block.content}
                      onChange={(e) => handleContentChange(index, e.target.value)}
                      onKeyDown={(e) => handleKeyDown(e, index)}
                    />
                  </div>
                )}

                {/* Numbered List */}
                {block.type === 'numbered_list' && (
                  <div className="list-item-wrapper numbered-item">
                    <span className="number-symbol" style={{ color: accentColor }}>
                      {itemNumber}.
                    </span>
                    <textarea
                      rows={Math.max(1, (block.content.match(/\n/g) || []).length + 1)}
                      className="block-textarea block-list-input"
                      placeholder="Numbered step..."
                      value={block.content}
                      onChange={(e) => handleContentChange(index, e.target.value)}
                      onKeyDown={(e) => handleKeyDown(e, index)}
                    />
                  </div>
                )}

                {/* Checklist */}
                {block.type === 'checklist' && (
                  <div className="list-item-wrapper checklist-item">
                    <input
                      type="checkbox"
                      id={`chk-${pageId}-${index}`}
                      className="checklist-checkbox"
                      checked={!!block.properties?.checked}
                      onChange={(e) =>
                        handlePropertyChange(index, 'checked', e.target.checked)
                      }
                    />
                    <textarea
                      rows={Math.max(1, (block.content.match(/\n/g) || []).length + 1)}
                      className={`block-textarea block-checklist-input ${
                        block.properties?.checked ? 'checked-strike' : ''
                      }`}
                      placeholder="Action item / checklist..."
                      value={block.content}
                      onChange={(e) => handleContentChange(index, e.target.value)}
                      onKeyDown={(e) => handleKeyDown(e, index)}
                    />
                  </div>
                )}

                {/* Code Block */}
                {block.type === 'code' && (
                  <div className="code-block-container">
                    <div className="code-block-header">
                      <span className="code-badge">code</span>
                      <select
                        className="code-lang-select"
                        value={block.properties?.language || 'typescript'}
                        onChange={(e) =>
                          handlePropertyChange(index, 'language', e.target.value)
                        }
                      >
                        <option value="typescript">TypeScript</option>
                        <option value="javascript">JavaScript</option>
                        <option value="python">Python</option>
                        <option value="sql">SQL / Postgres</option>
                        <option value="html">HTML</option>
                        <option value="css">CSS</option>
                        <option value="json">JSON</option>
                        <option value="markdown">Markdown</option>
                      </select>
                    </div>
                    <textarea
                      rows={Math.max(3, (block.content.match(/\n/g) || []).length + 2)}
                      className="block-textarea block-code-input"
                      placeholder="// Type code here..."
                      value={block.content}
                      onChange={(e) => handleContentChange(index, e.target.value)}
                      onKeyDown={(e) => handleKeyDown(e, index)}
                      spellCheck={false}
                    />
                  </div>
                )}
              </div>

              {/* Add Block Below Quick Button */}
              <button
                type="button"
                className="add-block-below-btn"
                onClick={() => handleAddBlock(index)}
                title="Insert block below"
              >
                +
              </button>
            </div>
          )
        })}
      </div>

      {/* Quick Block Add Bar at the bottom */}
      <div className="block-insert-bar">
        <span className="insert-bar-label">+ Add Block:</span>
        {BLOCK_TYPES.map((bt) => (
          <button
            key={bt.type + bt.label}
            type="button"
            className="insert-type-pill"
            onClick={() => {
              if (bt.label.startsWith('Heading ')) {
                const lvl = parseInt(bt.label.replace('Heading ', ''), 10) as 1 | 2 | 3
                handleAddBlock(blocks.length - 1, 'heading', lvl)
              } else {
                handleAddBlock(blocks.length - 1, bt.type)
              }
            }}
            title={bt.shortcut}
          >
            <span className="pill-icon">{bt.icon}</span>
            <span className="pill-name">{bt.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
