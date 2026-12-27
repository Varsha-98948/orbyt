import { useEffect, useState } from 'react'
import { textToBlocks } from '../editor/importText'
import { calls } from '../lib/api'
import { newBlock } from '../editor/blocks'
import { toastError } from '../state/feedback'
import { Button } from '../ui/Button'
import { OrbytMark } from '../ui/Mode'
import { StartError } from '../shell/StartStates'
import { closeOutbox, lastAccount, openOutbox, useOutbox, write } from './outbox'
import { signOut } from '../state/session'
import { useReachable } from './connection'
import type { Account } from './store'
import { WaitingList } from './WaitingList'
import './offline.css'

/** When Orbyt opens without a connection: somewhere to write, for whoever was last signed in on this device. */
export function OfflineStart({ message, onRetry, canSignOut }: { message: string; onRetry: () => void; canSignOut?: boolean }) {
  const [account, setAccount] = useState<Account | null>()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const { operations } = useOutbox()
  const reachable = useReachable()
  useEffect(() => {
    let here = true
    void lastAccount().then(async (a) => {
      if (a && here) await openOutbox(a.userId)
      if (here) setAccount(a)
    })
    return () => { here = false }
  }, [])
  useEffect(() => {
    const retry = () => { if (!text.trim()) onRetry() }
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [onRetry, text])
  if (account === undefined) return null
  if (!account) return <StartError message={message} onRetry={onRetry} canSignOut={canSignOut} />

  const save = async () => {
    const [first, ...rest] = text.trim().split('\n')
    if (!first) return
    setBusy(true)
    const id = crypto.randomUUID()
    const title = first.trim().slice(0, 200)
    const blocks = rest.join('\n').trim() ? textToBlocks(rest.join('\n')) : [newBlock()]
    try {
      await write({ ...calls.createPage({ id, title, icon: '📝', mode: account.mode, initialBlocks: blocks }), label: `New page “${title}”`, about: [id], makes: { pageId: id, blocks } })
      setText('')
    } catch {
      toastError('This device didn’t let Orbyt keep the note. Copy it somewhere safe.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="offline-start">
      <p className="brand"><OrbytMark /><span>Orbyt</span></p>
      <h1>{reachable ? 'Orbyt isn’t answering' : `You’re offline, ${account.name.split(' ')[0]}`}</h1>
      {reachable && <p role="alert">{message}</p>}
      <p className="muted">Your pages are in the cloud and come back {reachable ? 'when it does' : 'with your connection'}. You can write now, and it turns into a page then.</p>
      <form onSubmit={(e) => { e.preventDefault(); void save() }}>
        <textarea className="input" rows={6} value={text} aria-label="A note for later" placeholder={'Title\nThen anything you like'} onChange={(e) => setText(e.target.value)} />
        <div className="row">
          <Button type="submit" variant="primary" busy={busy} disabled={!text.trim()}>Save on this device</Button>
          <Button onClick={() => { closeOutbox(); onRetry() }}>Try again</Button>
          {canSignOut && <Button variant="ghost" onClick={() => void signOut()}>Sign out</Button>}
        </div>
      </form>
      {operations.length > 0 && <section><h2>Waiting to sync</h2><WaitingList actions={false} /></section>}
    </main>
  )
}
