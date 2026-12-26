import { useState } from 'react'
import { api } from '../lib/api'
import { formatDateTime, timeAgo } from '../lib/dates'
import { errorMessage } from '../lib/http'
import { BlockPreview } from '../editor/BlockPreview'
import { documents } from '../editor/pageDocument'
import { toast, toastError } from '../state/feedback'
import { refresh, useWorkspace } from '../state/workspace'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { EmptyState, ErrorNotice, Skeleton } from '../ui/Feedback'
import { useLoad } from '../ui/useLoad'

const KIND = { auto: 'Automatic', manual: 'Saved by you', backup: 'Backup' }

export default function HistoryDialog({ onClose, pageId }: { onClose: () => void; pageId: string }) {
  const { pages } = useWorkspace()
  const page = pages.find((p) => p.id === pageId)
  const [selected, setSelected] = useState<string | null>(null)
  const [busy, setBusy] = useState<'save' | 'restore' | null>(null)
  const list = useLoad(async (signal) => {
    await documents.peek(pageId)?.flush()
    return (await api.revisions.list(pageId, signal)).revisions
  }, [pageId])
  const current = selected ?? list.data?.[0]?.id ?? null
  const detail = useLoad(async (signal) => (current ? (await api.revisions.get(pageId, current, signal)).revision : null), [pageId, current])

  const saveVersion = async () => {
    setBusy('save')
    try {
      await documents.peek(pageId)?.flush()
      const { revision } = await api.revisions.create(pageId, { summary: 'Saved version' })
      setSelected(revision.id)
      list.reload()
      toast('Version saved')
    } catch (err) {
      toastError(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }
  const restore = async () => {
    if (!current) return
    setBusy('restore')
    try {
      await documents.peek(pageId)?.flush()
      const restored = await api.revisions.restore(pageId, current)
      documents.peek(pageId)?.replace(restored)
      void refresh('pages', 'tasks')
      toast('Version restored. What was there before is in the history.')
      onClose()
    } catch (err) {
      toastError(errorMessage(err))
      setBusy(null)
    }
  }

  return (
    <Dialog
      wide lightDismiss title="Page history" description={page?.title} onClose={onClose} className="history"
      footer={
        <>
          <Button className="push" busy={busy === 'save'} onClick={() => void saveVersion()}>Save a version now</Button>
          <Button variant="primary" busy={busy === 'restore'} disabled={!detail.data || detail.loading} onClick={() => void restore()}>Restore this version</Button>
        </>
      }
    >
      {list.error ? <ErrorNotice message={list.error} onRetry={list.reload} />
        : !list.data ? <Skeleton />
          : !list.data.length ? <EmptyState level="h3" title="No earlier versions yet">Orbyt keeps versions as you write. You can also save one now, before a big change.</EmptyState>
            : (
              <div className="history-body">
                <ul className="history-list" aria-label="Versions">
                  {list.data.map((r) => (
                    <li key={r.id}>
                      <button type="button" aria-current={r.id === current ? 'true' : undefined} onClick={() => setSelected(r.id)}>
                        <strong>{timeAgo(r.created_at)}</strong>
                        <small>{r.summary || KIND[r.kind]} · {r.block_count} {r.block_count === 1 ? 'block' : 'blocks'}</small>
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="history-preview" aria-live="polite">
                  {detail.error ? <ErrorNotice message={detail.error} onRetry={detail.reload} />
                    : !detail.data ? <Skeleton /> : (
                      <>
                        <p className="muted">{formatDateTime(detail.data.created_at)}</p>
                        <h3>{detail.data.title}</h3>
                        <BlockPreview blocks={detail.data.blocks ?? []} />
                      </>
                    )}
                </div>
              </div>
            )}
    </Dialog>
  )
}
