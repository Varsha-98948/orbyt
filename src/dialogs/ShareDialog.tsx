import { Copy, Link2, UserRound, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { documents } from '../editor/pageDocument'
import { api } from '../lib/api'
import { errorMessage } from '../lib/http'
import { linkFor, pagePath } from '../lib/router'
import type { PagePerson } from '../lib/types'
import { toast, toastError } from '../state/feedback'
import { actions, useWorkspace } from '../state/workspace'
import { Button, IconButton } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { ErrorNotice, Skeleton } from '../ui/Feedback'
import { Field } from '../ui/Field'
import { useAction } from '../ui/useAction'
import { useLoad } from '../ui/useLoad'

async function copy(text: string, message: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast(message)
  } catch {
    toastError('The browser didn’t allow copying. Select the address and copy it yourself.')
  }
}

/** Invites people to a page, or opens it to anyone with a private link. */
export default function ShareDialog({ onClose, pageId }: { onClose: () => void; pageId: string }) {
  const page = useWorkspace().pages.find((p) => p.id === pageId)
  const { data, error: loadError, reload } = useLoad((signal) => api.sharing.get(pageId, signal), [pageId])
  const [people, setPeople] = useState<PagePerson[]>([])
  const [token, setToken] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<PagePerson['role']>('edit')
  const [linking, setLinking] = useState(false)
  const { busy, error, setError, run } = useAction()
  useEffect(() => { if (data) { setPeople(data.people); setToken(data.token) } }, [data])
  // What is shared should be what is on the screen.
  useEffect(() => void documents.peek(pageId)?.flush(), [pageId])

  const update = (next: PagePerson[]) => { setPeople(next); actions.setPageShared(pageId, next.length > 0) }
  const invite = async () => {
    if (!email.trim()) return setError('Enter an email address.')
    const done = await run(async () => update((await api.sharing.invite(pageId, email.trim(), role)).people))
    if (done) setEmail('')
  }
  const change = (person: PagePerson, next: PagePerson['role']) => run(async () => update((await api.sharing.invite(pageId, person.email, next)).people))
  const remove = (person: PagePerson) => run(async () => update((await api.sharing.remove(pageId, person.id)).people))
  const toggleLink = async () => {
    setLinking(true)
    try {
      if (token) await api.sharing.closeLink(pageId)
      setToken(token ? null : (await api.sharing.openLink(pageId)).token)
    } catch (err) {
      toastError(errorMessage(err))
    } finally {
      setLinking(false)
    }
  }
  if (!page) return null
  return (
    <Dialog title="Share this page" description={`${page.icon} ${page.title}. Pages inside it are not shared.`} onClose={onClose}>
      {loadError ? <ErrorNotice message={loadError} onRetry={reload} /> : !data ? <Skeleton lines={4} /> : (
        <div className="share">
          <form className="share-invite" onSubmit={(e) => { e.preventDefault(); void invite() }}>
            <Field label="Friend’s email"><input type="email" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} autoComplete="off" autoCapitalize="none" data-autofocus /></Field>
            <select className="input" aria-label="What they can do" value={role} onChange={(e) => setRole(e.target.value as PagePerson['role'])}><option value="edit">Can edit</option><option value="view">Can read</option></select>
            <Button type="submit" variant="primary" busy={busy}>Invite</Button>
          </form>
          {error && <p className="form-error" role="alert">{error}</p>}
          {people.length > 0 && (
            <ul className="share-people" aria-label="People with access">
              {people.map((p) => (
                <li key={p.id}>
                  <span className="avatar" aria-hidden><UserRound /></span><span className="truncate">{p.email}</span>
                  <select className="input input-compact" aria-label={`What ${p.email} can do`} value={p.role} onChange={(e) => void change(p, e.target.value as PagePerson['role'])}><option value="edit">Can edit</option><option value="view">Can read</option></select>
                  <IconButton size="small" label={`Remove ${p.email}`} icon={<X />} onClick={() => void remove(p)} />
                </li>
              ))}
            </ul>
          )}
          {people.length > 0 && (
            <div className="share-note">
              <p>Orbyt doesn’t send an email. Give them this address; the page opens once they sign in with a confirmed email.</p>
              <Button size="small" icon={<Copy aria-hidden />} onClick={() => void copy(window.location.origin + pagePath(pageId), 'Page address copied')}>Copy page address</Button>
            </div>
          )}

          <div className="share-link">
            <label className="share-switch">
              <span className="avatar" aria-hidden><Link2 /></span>
              <span><strong>Anyone with the link can read</strong><small>{token ? 'They don’t need an account. They see only this page.' : 'Off. Only you and the people above can open it.'}</small></span>
              <input type="checkbox" role="switch" className="switch" checked={token !== null} disabled={linking} onChange={() => void toggleLink()} />
            </label>
            {token && (
              <div className="share-url">
                <input className="input" readOnly aria-label="Link to this page" value={linkFor(token)} onFocus={(e) => e.target.select()} />
                <Button icon={<Copy aria-hidden />} onClick={() => void copy(linkFor(token), 'Link copied')}>Copy link</Button>
              </div>
            )}
          </div>
        </div>
      )}
    </Dialog>
  )
}
