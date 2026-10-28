import { useState, useEffect, useCallback } from 'react'
import {
  type PageRevision,
  type PageBlock,
  fetchPageRevisions,
  createPageRevision,
  restorePageRevision,
} from '../lib/api'

interface PageRevisionsModalProps {
  pageId: string
  pageTitle: string
  sessionToken?: string
  accentColor?: string
  isOpen: boolean
  onClose: () => void
  onRevisionRestored: () => void
  notify?: (message: string, type?: 'info' | 'success' | 'warning' | 'error') => void
}

export function PageRevisionsModal({
  pageId,
  pageTitle,
  sessionToken,
  accentColor = '#8b5cf6',
  isOpen,
  onClose,
  onRevisionRestored,
  notify,
}: PageRevisionsModalProps) {
  const [revisions, setRevisions] = useState<PageRevision[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedRevId, setSelectedRevId] = useState<string | null>(null)
  const [selectedRevDetail, setSelectedRevDetail] = useState<PageRevision | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [creatingSnapshot, setCreatingSnapshot] = useState(false)
  const [checkpointNote, setCheckpointNote] = useState('')
  const [showNoteInput, setShowNoteInput] = useState(false)
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null)

  const loadRevisions = useCallback(async () => {
    if (!pageId) return
    setLoading(true)
    try {
      const data = await fetchPageRevisions(pageId, sessionToken)
      setRevisions(data)
      if (data.length > 0 && !selectedRevId) {
        setSelectedRevId(data[0].id)
      }
    } catch (err) {
      console.error('Failed to load page revisions:', err)
      notify?.('Failed to load revisions for this page', 'error')
    } finally {
      setLoading(false)
    }
  }, [pageId, sessionToken, selectedRevId, notify])

  useEffect(() => {
    if (isOpen) {
      loadRevisions()
      setConfirmRestoreId(null)
    }
  }, [isOpen, loadRevisions])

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

  // Load detailed blocks when a revision is selected
  useEffect(() => {
    if (!selectedRevId || !isOpen) return
    let cancelled = false
    setLoadingDetail(true)

    async function loadDetail() {
      try {
        const res = await fetch(`/api/workspace/pages/${pageId}/revisions/${selectedRevId}`, {
          headers: sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {},
          credentials: 'include',
        })
        const data = await res.json()
        if (!cancelled && data.ok && data.revision) {
          setSelectedRevDetail(data.revision)
        }
      } catch (err) {
        if (!cancelled) console.error('Failed to load revision detail:', err)
      } finally {
        if (!cancelled) setLoadingDetail(false)
      }
    }

    loadDetail()
    return () => {
      cancelled = true
    }
  }, [selectedRevId, pageId, sessionToken, isOpen])

  const handleCreateSnapshot = async (e: React.FormEvent) => {
    e.preventDefault()
    if (creatingSnapshot) return
    setCreatingSnapshot(true)
    try {
      const note = checkpointNote.trim() || 'Manual checkpoint'
      const newRev = await createPageRevision(pageId, note, sessionToken)
      setRevisions((prev) => [newRev, ...prev])
      setSelectedRevId(newRev.id)
      setCheckpointNote('')
      setShowNoteInput(false)
      notify?.('Snapshot checkpoint created successfully!', 'success')
    } catch (err) {
      console.error('Error creating revision snapshot:', err)
      notify?.(err instanceof Error ? err.message : 'Failed to create snapshot', 'error')
    } finally {
      setCreatingSnapshot(false)
    }
  }

  const handleRestore = async (revision: PageRevision) => {
    if (restoring) return
    setRestoring(true)
    try {
      await restorePageRevision(pageId, revision.id, sessionToken)
      notify?.(`Page successfully restored to snapshot from ${new Date(revision.created_at).toLocaleTimeString()}`, 'success')
      onRevisionRestored()
      onClose()
    } catch (err) {
      console.error('Error restoring revision:', err)
      notify?.(err instanceof Error ? err.message : 'Failed to restore revision', 'error')
    } finally {
      setRestoring(false)
      setConfirmRestoreId(null)
    }
  }

  if (!isOpen) return null

  return (
    <div className="orbyt-modal-overlay" onClick={onClose} role="dialog" aria-modal="true">
      <div
        className="orbyt-modal revisions-modal-content"
        onClick={(e) => e.stopPropagation()}
        style={{ '--accent-color': accentColor } as React.CSSProperties}
      >
        <div className="modal-header">
          <div className="header-title-row">
            <span className="modal-icon">⏱️</span>
            <div>
              <h3>Revision History</h3>
              <p className="modal-subtitle">
                Point-in-time snapshots and backups for <strong>{pageTitle}</strong>
              </p>
            </div>
          </div>
          <button className="close-btn" onClick={onClose} title="Close (Esc)">
            ✕
          </button>
        </div>

        <div className="revisions-toolbar">
          {!showNoteInput ? (
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => setShowNoteInput(true)}
            >
              <span>📸</span> Create Named Checkpoint
            </button>
          ) : (
            <form className="checkpoint-form" onSubmit={handleCreateSnapshot}>
              <input
                type="text"
                className="input checkpoint-input"
                placeholder="Checkpoint description (e.g. Before refactoring...)"
                value={checkpointNote}
                onChange={(e) => setCheckpointNote(e.target.value)}
                autoFocus
                disabled={creatingSnapshot}
              />
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={creatingSnapshot}
              >
                {creatingSnapshot ? 'Saving...' : 'Save'}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setShowNoteInput(false)
                  setCheckpointNote('')
                }}
              >
                Cancel
              </button>
            </form>
          )}
          <span className="revisions-count-badge">
            {revisions.length} {revisions.length === 1 ? 'version' : 'versions'} saved
          </span>
        </div>

        <div className="revisions-layout">
          {/* Timeline sidebar */}
          <div className="revisions-timeline">
            {loading ? (
              <div className="revisions-empty-state">
                <span className="spinner-sm"></span> Loading snapshots...
              </div>
            ) : revisions.length === 0 ? (
              <div className="revisions-empty-state">
                <p>No revision snapshots yet.</p>
                <p className="subtext">
                  Edits are periodically snapshotted, or click "Create Named Checkpoint" above.
                </p>
              </div>
            ) : (
              <div className="timeline-items">
                {revisions.map((rev, index) => {
                  const date = new Date(rev.created_at)
                  const isSelected = rev.id === selectedRevId
                  const isLatest = index === 0

                  return (
                    <div
                      key={rev.id}
                      className={`timeline-card ${isSelected ? 'selected' : ''}`}
                      onClick={() => setSelectedRevId(rev.id)}
                    >
                      <div className="timeline-card-header">
                        <span className="timeline-time">
                          {date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                        </span>
                        {isLatest && <span className="badge-latest">Current</span>}
                      </div>
                      <div className="timeline-date">{date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</div>
                      <div className="timeline-summary">
                        {rev.summary || 'Autosave checkpoint'}
                      </div>
                      <div className="timeline-meta">
                        <span>{rev.block_count} blocks</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Preview panel */}
          <div className="revisions-preview-panel">
            {loadingDetail ? (
              <div className="revisions-preview-empty">
                <span className="spinner-sm"></span> Loading version preview...
              </div>
            ) : !selectedRevDetail ? (
              <div className="revisions-preview-empty">
                Select a revision snapshot from the timeline to preview content.
              </div>
            ) : (
              <div className="revisions-preview-content">
                <div className="preview-action-bar">
                  <div className="preview-info">
                    <h4>{selectedRevDetail.summary || 'Autosave checkpoint'}</h4>
                    <span className="preview-timestamp">
                      Captured on {new Date(selectedRevDetail.created_at).toLocaleString()}
                    </span>
                  </div>

                  {confirmRestoreId === selectedRevDetail.id ? (
                    <div className="restore-confirm-dialog">
                      <span className="confirm-warning">
                        ⚠️ Restore this version? Current blocks will be backed up.
                      </span>
                      <button
                        className="btn btn-danger btn-sm"
                        disabled={restoring}
                        onClick={() => handleRestore(selectedRevDetail)}
                      >
                        {restoring ? 'Restoring...' : 'Yes, Restore'}
                      </button>
                      <button
                        className="btn btn-ghost btn-sm"
                        disabled={restoring}
                        onClick={() => setConfirmRestoreId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => setConfirmRestoreId(selectedRevDetail.id)}
                    >
                      <span>🔄</span> Restore this Version
                    </button>
                  )}
                </div>

                <div className="preview-blocks-container">
                  {(!selectedRevDetail.blocks || selectedRevDetail.blocks.length === 0) ? (
                    <p className="preview-empty-blocks">(Empty page at this point in time)</p>
                  ) : (
                    selectedRevDetail.blocks.map((b: PageBlock, idx: number) => (
                      <div key={b.id || idx} className={`preview-block-item type-${b.type}`}>
                        {b.type === 'heading' ? (
                          <div className={`preview-heading h${b.properties?.level || 1}`}>
                            {b.content || <em className="empty-placeholder">Empty Heading</em>}
                          </div>
                        ) : b.type === 'checklist' ? (
                          <div className="preview-checklist-item">
                            <input
                              type="checkbox"
                              readOnly
                              checked={Boolean(b.properties?.checked)}
                            />
                            <span className={b.properties?.checked ? 'line-through' : ''}>
                              {b.content}
                            </span>
                          </div>
                        ) : b.type === 'code' ? (
                          <pre className="preview-code-block">
                            <code>{b.content}</code>
                          </pre>
                        ) : b.type === 'bulleted_list' ? (
                          <div className="preview-bullet-item">
                            <span>•</span> <span>{b.content}</span>
                          </div>
                        ) : (
                          <p className="preview-paragraph">{b.content || <br />}</p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <span className="footer-tip">
            💡 Restoring automatically preserves your current blocks in a pre-restore backup.
          </span>
          <button className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
