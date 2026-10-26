import { useState, useEffect, useCallback } from 'react'
import {
  type PageResourceLink,
  fetchPageLinks,
  createPageLink,
  updatePageLink,
  deletePageLink,
} from '../lib/api'

interface ResourceLinksProps {
  pageId: string
  sessionToken?: string
  accentColor?: string
}

export function ResourceLinks({ pageId, sessionToken, accentColor = '#3b82f6' }: ResourceLinksProps) {
  const [links, setLinks] = useState<PageResourceLink[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Add form state
  const [newTitle, setNewTitle] = useState('')
  const [newUrl, setNewUrl] = useState('')
  const [adding, setAdding] = useState(false)
  const [showAddForm, setShowAddForm] = useState(false)

  // Edit state
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editUrl, setEditUrl] = useState('')
  const [updating, setUpdating] = useState(false)

  const loadLinks = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await fetchPageLinks(pageId, sessionToken)
      setLinks(data)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load resource links')
    } finally {
      setLoading(false)
    }
  }, [pageId, sessionToken])

  useEffect(() => {
    loadLinks()
  }, [loadLinks])

  const handleAddLink = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newTitle.trim() || !newUrl.trim() || adding) return

    setAdding(true)
    setError(null)
    try {
      const created = await createPageLink(
        pageId,
        { title: newTitle.trim(), url: newUrl.trim() },
        sessionToken
      )
      setLinks((prev) => [...prev, created])
      setNewTitle('')
      setNewUrl('')
      setShowAddForm(false)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to add link')
    } finally {
      setAdding(false)
    }
  }

  const handleStartEdit = (link: PageResourceLink) => {
    setEditingId(link.id)
    setEditTitle(link.title)
    setEditUrl(link.url)
  }

  const handleSaveEdit = async (id: string) => {
    if (!editTitle.trim() || !editUrl.trim() || updating) return
    setUpdating(true)
    setError(null)
    try {
      const updated = await updatePageLink(
        id,
        { title: editTitle.trim(), url: editUrl.trim() },
        sessionToken
      )
      setLinks((prev) => prev.map((l) => (l.id === id ? updated : l)))
      setEditingId(null)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update link')
    } finally {
      setUpdating(false)
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await deletePageLink(id, sessionToken)
      setLinks((prev) => prev.filter((l) => l.id !== id))
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to delete link')
    }
  }

  // Helper to extract clean domain for display
  const getDomain = (url: string) => {
    try {
      const parsed = new URL(url)
      return parsed.hostname.replace(/^www\./, '')
    } catch {
      return url
    }
  }

  return (
    <div className="resource-links-card">
      <div className="resource-links-header">
        <div className="resource-header-left">
          <span className="resource-icon" style={{ color: accentColor }}>
            🔗
          </span>
          <h4>Resource Links</h4>
          <span className="resource-count">{links.length}</span>
        </div>

        <button
          type="button"
          className="add-link-toggle-btn"
          onClick={() => setShowAddForm((prev) => !prev)}
        >
          {showAddForm ? '✕ Cancel' : '+ Add Link'}
        </button>
      </div>

      {error && <div className="resource-links-error">{error}</div>}

      {/* Inline Add Link Form */}
      {showAddForm && (
        <form onSubmit={handleAddLink} className="add-link-form">
          <div className="add-link-inputs">
            <input
              type="text"
              placeholder="Label (e.g., API Reference, GitHub Repo...)"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              className="link-input link-title-input"
              required
              autoFocus
            />
            <input
              type="text"
              placeholder="URL (e.g., https://neon.tech or neon.tech/docs)"
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              className="link-input link-url-input"
              required
            />
          </div>
          <div className="add-link-actions">
            <button
              type="submit"
              className="save-link-btn"
              disabled={adding || !newTitle.trim() || !newUrl.trim()}
              style={{ backgroundColor: accentColor }}
            >
              {adding ? 'Adding...' : 'Attach Link'}
            </button>
          </div>
        </form>
      )}

      {/* Links List */}
      <div className="resource-links-list">
        {loading ? (
          <p className="links-loading-text">Loading attached resources...</p>
        ) : links.length === 0 ? (
          <p className="no-links-text">
            No external resources attached to this page yet. Attach links, references, or documentation above.
          </p>
        ) : (
          links.map((link) => {
            const isEditing = editingId === link.id

            if (isEditing) {
              return (
                <div key={link.id} className="link-item editing">
                  <div className="edit-link-inputs">
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="link-input"
                      placeholder="Title"
                    />
                    <input
                      type="text"
                      value={editUrl}
                      onChange={(e) => setEditUrl(e.target.value)}
                      className="link-input"
                      placeholder="URL"
                    />
                  </div>
                  <div className="edit-link-actions">
                    <button
                      type="button"
                      className="edit-save-btn"
                      onClick={() => handleSaveEdit(link.id)}
                      disabled={updating}
                    >
                      {updating ? 'Saving...' : 'Save'}
                    </button>
                    <button
                      type="button"
                      className="edit-cancel-btn"
                      onClick={() => setEditingId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )
            }

            return (
              <div key={link.id} className="link-item">
                <a
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="link-main-anchor"
                  title={`Open ${link.url} in new tab`}
                >
                  <span className="link-globe-icon">🌐</span>
                  <div className="link-labels">
                    <span className="link-title-text">{link.title}</span>
                    <span className="link-domain-badge">{getDomain(link.url)} ↗</span>
                  </div>
                </a>

                <div className="link-item-tools">
                  <button
                    type="button"
                    className="link-tool-btn edit"
                    onClick={() => handleStartEdit(link)}
                    title="Edit link"
                  >
                    ✎
                  </button>
                  <button
                    type="button"
                    className="link-tool-btn delete"
                    onClick={() => handleDelete(link.id)}
                    title="Remove link"
                  >
                    ✕
                  </button>
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
