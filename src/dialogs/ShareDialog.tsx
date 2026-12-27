import { Copy, Link2, UserRound, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { documents } from '../editor/pageDocument'
import { api, type Shareable } from '../lib/api'
import { siteUrl } from '../lib/platform'
import { copy } from '../lib/copy'
import { errorMessage } from '../lib/http'
import { linkFor, pagePath } from '../lib/router'
import type { PagePerson } from '../lib/types'
import { toastError } from '../state/feedback'
import { openDialog } from '../state/ui'
import { actions, useWorkspace } from '../state/workspace'
import { Button, IconButton } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { ErrorNotice, Skeleton } from '../ui/Feedback'
import { Field } from '../ui/Field'
import { useAction } from '../ui/useAction'
import { useLoad } from '../ui/useLoad'

/** Invites people to a page or a whole mode, or opens a page to anyone with a private link. */
export default function ShareDialog({ onClose, thing }: { onClose: () => void; thing: Shareable }) {
  const { pages, modes } = useWorkspace()
  const whole = 'mode' in thing ? modes.find((m) => m.name === thing.mode) : undefined
  const pageId = 'pageId' in thing ? thing.pageId : ''
  const page = pages.find((p) => p.id === pageId)
  const around = page && modes.find((m) => m.name === page.mode)
  const inside = whole ? pages.filter((p) => p.mode === whole.name).length : 0
  const { data, error: loadError, reload } = useLoad((signal) => api.sharing.people(thing, signal), [whole?.name, pageId])
  const [people, setPeople] = useState<PagePerson[]>([])
  const [token, setToken] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<PagePerson['role']>('edit')
  const [linking, setLinking] = useState(false)
  const { busy, error, setError, run } = useAction()
  useEffect(() => { if (data) { setPeople(data.people); setToken(data.token ?? null) } }, [data])
  // What is shared should be what is on the screen.
  useEffect(() => { void (pageId ? documents.peek(pageId)?.flush() : documents.flushAll()) }, [pageId])

  const update = (next: PagePerson[]) => {
    setPeople(next)
    if (whole) actions.setModeShared(whole.name, next.length > 0)
    else actions.setPageShared(pageId, { shared: next.length > 0 })
  }
  const invite = async () => {
    if (!email.trim()) return setError('Enter an email address.')
    const done = await run(async () => update((await api.sharing.invite(thing, email.trim(), role)).people))
    if (done) setEmail('')
  }
  const change = (person: PagePerson, next: PagePerson['role']) => run(async () => update((await api.sharing.invite(thing, person.email, next)).people))
  const remove = (person: PagePerson) => run(async () => update((await api.sharing.remove(thing, person.id)).people))
  const toggleLink = async () => {
    setLinking(true)
    try {
      if (token) await api.sharing.closeLink(pageId)
      setToken(token ? null : (await api.sharing.openLink(pageId)).token)
      actions.setPageShared(pageId, { linked: !token })
    } catch (err) {
      toastError(errorMessage(err))
    } finally {
      setLinking(false)
    }
  }
  if (!page && !whole) return null
  const address = siteUrl + (page ? pagePath(page.id) : '/shared')
  return (
    <Dialog
      title={whole ? `Share ${whole.name}` : 'Share this page'} onClose={onClose}
      description={whole ? `Everyone here can open every page in ${whole.name}: ${inside === 1 ? 'the one' : `all ${inside}`} there now and any you add later. Your deadlines and recipes stay yours.` : `${page!.icon} ${page!.title}. Pages inside it are not shared.`}
    >
      {loadError ? <ErrorNotice message={loadError} onRetry={reload} /> : !data ? <Skeleton lines={4} /> : (
        <div className="share">
          {around?.shared && <p className="notice"><span>People you invited to the whole {around.name} mode can open this page too. <button type="button" className="text-button sweep" onClick={() => openDialog({ type: 'share-mode', mode: around.name })}>See who</button></span></p>}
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
                  <span className="avatar" aria-hidden><UserRound /></span><span className="share-who"><span className="truncate">{p.email}</span><small>{p.opened_at ? 'Has opened it' : 'Not opened yet'}</small></span>
                  <select className="input input-compact" aria-label={`What ${p.email} can do`} value={p.role} onChange={(e) => void change(p, e.target.value as PagePerson['role'])}><option value="edit">Can edit</option><option value="view">Can read</option></select>
                  <IconButton size="small" label={`Remove ${p.email}`} icon={<X />} onClick={() => void remove(p)} />
                </li>
              ))}
            </ul>
          )}
          {people.length > 0 && (
            <div className="share-note">
              <p>They get a notification in Orbyt. New to Orbyt? Send them this address; {whole ? 'the mode is there' : 'the page opens'} once they sign in with a confirmed email.</p>
              <Button size="small" icon={<Copy aria-hidden />} onClick={() => void copy(address, 'Address copied')}>Copy address</Button>
            </div>
          )}

          {page && <div className="share-link">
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
          </div>}
          {page && around && !around.shared && <p className="share-whole">Sharing a lot of pages? <button type="button" className="text-button sweep" onClick={() => openDialog({ type: 'share-mode', mode: around.name })}>Share the whole {around.name} mode</button></p>}
        </div>
      )}
    </Dialog>
  )
}
