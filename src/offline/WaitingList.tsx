import { CloudOff, FileText, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { pagePath, navigate } from '../lib/router'
import { timeAgo } from '../lib/dates'
import { api } from '../lib/api'
import { errorMessage } from '../lib/http'
import { confirm, toastError } from '../state/feedback'
import { closeDialog } from '../state/ui'
import { useWorkspace } from '../state/workspace'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { useReachable } from './connection'
import { dependents, dropText, giveUp, sync, tryAgain, useOutbox } from './outbox'
import type { Operation } from './store'
import './offline.css'

const FIELDS: Record<string, string> = { title: 'Name', icon: 'Icon', mode: 'Mode', due_date: 'Date', status: 'Status', parent_page_id: 'Place' }
const shown = (value: unknown) => (value === 'completed' ? 'Done' : value === 'pending' ? 'Not done' : value === null || value === '' ? 'None' : String(value))

/** Everything on this device that has not reached the cloud. */
export function WaitingList({ actions = true }: { actions?: boolean }) {
  const { operations } = useOutbox()
  const { pages } = useWorkspace()
  const reachable = useReachable()
  if (!operations.length) return <p className="muted waiting-none">Everything is in the cloud.</p>
  return (
    <ul className="waiting">
      {operations.map((o) => (
        <li key={o.id} data-stuck={Boolean(o.problem) || undefined}>
          {o.problem ? <TriangleAlert aria-hidden /> : o.text ? <FileText aria-hidden /> : <CloudOff aria-hidden />}
          <div>
            <strong>{o.text ? `Text on “${pages.find((p) => p.id === o.text!.pageId)?.title ?? 'a page'}”` : o.label}</strong>
            <small>{o.problem ? o.problem.message : `Saved on this device ${timeAgo(o.at).toLowerCase()}`}</small>
            {o.problem && actions && <Decision operation={o} reachable={reachable} />}
          </div>
        </li>
      ))}
    </ul>
  )
}

function Decision({ operation: o, reachable }: { operation: Operation; reachable: boolean }) {
  const [busy, setBusy] = useState(false)
  const run = (work: () => Promise<unknown>) => async () => {
    setBusy(true)
    try { await work() } catch (err) { toastError(errorMessage(err)) } finally { setBusy(false) }
  }
  const remove = async () => {
    const more = dependents(o.id).length
    const lost = o.makes || o.text ? 'Its text is removed from this device and can’t be brought back.' : 'It is removed from this device.'
    if (await confirm({ title: 'Give up this change?', body: more && o.makes ? `${lost} So ${more === 1 ? 'is the change' : `are the ${more} changes`} that came after it.` : lost, action: 'Give it up', danger: true })) await giveUp(o.id)
  }
  if (o.text) {
    if (o.problem!.code === 'page_conflict') return <div className="row"><Button size="small" variant="primary" onClick={() => { closeDialog(); navigate(pagePath(o.text!.pageId)) }}>Open the page to choose</Button></div>
    return (
      <div className="row">
        <Button size="small" variant="primary" busy={busy} disabled={!reachable} onClick={run(async () => {
          const { page } = await api.pages.create({ id: o.id, title: 'Recovered text', icon: '🛟', initialBlocks: o.text!.blocks })
          dropText(o.id)
          closeDialog()
          navigate(pagePath(page.id))
        })}>Keep it as a new page</Button>
        <Button size="small" onClick={() => void remove()}>Give it up</Button>
      </div>
    )
  }
  const current = o.problem!.code === 'changed_elsewhere' ? o.problem!.current : undefined
  if (!current) {
    return (
      <div className="row">
        {o.problem!.code !== 'gone' && <Button size="small" variant="primary" busy={busy} disabled={!reachable} onClick={run(() => tryAgain(o.id))}>Try again</Button>}
        <Button size="small" onClick={() => void remove()}>Give it up</Button>
      </div>
    )
  }
  const deleting = o.call!.method === 'DELETE'
  return (
    <>
      <dl className="versions">
        {Object.entries(current).filter(([k]) => FIELDS[k]).map(([k, theirs]) => (
          <div key={k}><dt>{FIELDS[k]}</dt><dd><span>{deleting ? 'Yours: deleted' : `Yours: ${shown(o.call!.body[k])}`}</span><span>In the cloud: {shown(theirs)}</span></dd></div>
        ))}
      </dl>
      <div className="row">
        <Button size="small" variant="primary" busy={busy} disabled={!reachable} onClick={run(() => tryAgain(o.id, { overwrite: true }))}>{deleting ? 'Delete it anyway' : 'Use mine'}</Button>
        <Button size="small" onClick={() => void giveUp(o.id)}>Keep the cloud’s</Button>
      </div>
    </>
  )
}

export default function WaitingDialog({ onClose }: { onClose: () => void }) {
  const { operations, syncing } = useOutbox()
  const [busy, setBusy] = useState(false)
  return (
    <Dialog
      title="Saved on this device" lightDismiss onClose={onClose}
      description="Without a connection, new pages, writing, tasks and deadlines are kept here and sent when Orbyt can be reached."
      footer={operations.some((o) => !o.problem) && <Button busy={busy || syncing} onClick={() => { setBusy(true); void sync().finally(() => setBusy(false)) }}>Sync now</Button>}
    >
      <WaitingList />
    </Dialog>
  )
}
