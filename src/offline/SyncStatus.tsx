import { CloudOff, CloudUpload, TriangleAlert } from 'lucide-react'
import { openDialog } from '../state/ui'
import { useReachable } from './connection'
import { useOutbox } from './outbox'
import './offline.css'

/** Shown only when something is not in the cloud yet, or can't get there right now. */
export function SyncStatus() {
  const { operations, syncing } = useOutbox()
  const reachable = useReachable()
  const stuck = operations.filter((o) => o.problem).length
  // While there is a connection, an open page saves its own text and says so itself.
  const waiting = operations.filter((o) => !o.problem && (o.call || !reachable)).length
  if (!stuck && !waiting && reachable) return null
  const state = stuck ? 'stuck' : syncing && reachable ? 'syncing' : 'waiting'
  const text = stuck ? `${stuck} need${stuck === 1 ? 's' : ''} a look` : state === 'syncing' ? 'Syncing' : waiting ? <>{waiting}<i> on this device</i></> : 'Offline'
  const meaning = stuck ? 'Some changes need a decision from you' : state === 'syncing' ? 'Sending what was saved on this device' : waiting ? `${waiting} change${waiting === 1 ? '' : 's'} saved on this device, not in the cloud yet` : 'Offline. What you change is saved on this device'
  return (
    <button type="button" className="sync-status" data-state={state} title={meaning} aria-label={meaning} onClick={() => openDialog({ type: 'waiting' })}>
      {stuck ? <TriangleAlert aria-hidden /> : state === 'syncing' ? <CloudUpload aria-hidden /> : <CloudOff aria-hidden />}
      <span>{text}</span>
    </button>
  )
}
