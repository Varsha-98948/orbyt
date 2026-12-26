import { Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { errorMessage } from '../lib/http'
import { navigate } from '../lib/router'
import { BLUEPRINT_PRESETS } from '../lib/templates'
import type { Blueprint, BlueprintShare, Mode } from '../lib/types'
import { toast, toastError } from '../state/feedback'
import { actions, dashboardFor, useWorkspace } from '../state/workspace'
import { Button, IconButton } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { ErrorNotice, Skeleton } from '../ui/Feedback'
import { Checkbox, Field } from '../ui/Field'
import { ModePicker, ModeTag } from '../ui/Mode'
import { SetupPreview } from '../ui/SetupPreview'
import { useAction } from '../ui/useAction'
import { useLoad } from '../ui/useLoad'

const MAX_PAGES = 5

/** Saves the current setup as a new blueprint, or edits one that exists. */
export function BlueprintDialog({ onClose, blueprintId }: { onClose: () => void; blueprintId?: string }) {
  const { blueprints, settings, pages } = useWorkspace()
  const existing = blueprints.find((b) => b.id === blueprintId)
  const [name, setName] = useState(existing?.name ?? '')
  const [description, setDescription] = useState(existing?.description ?? '')
  const [mode, setMode] = useState<Mode>(existing?.target_mode ?? settings.active_mode)
  const [replaceSetup, setReplaceSetup] = useState(false)
  const [changePages, setChangePages] = useState(!existing)
  const [chosen, setChosen] = useState<string[]>([])
  const { busy, error, setError, run } = useAction()
  const bundled = existing?.content_bundle.pages ?? []
  const current = { dashboard_layout: dashboardFor(settings, mode), sidebar_preferences: settings.sidebar_preferences }
  const shown = existing && !replaceSetup ? existing.config : current

  const save = async () => {
    if (!name.trim()) return setError('Give the blueprint a name.')
    const done = await run(async () => {
      const { blueprint } = existing
        ? await api.blueprints.update(existing.id, {
          name, description, target_mode: mode, base_version: existing.version,
          ...(replaceSetup ? { replace_setup: true } : {}), ...(changePages ? { content_page_ids: chosen } : {}),
        })
        : await api.blueprints.create({ name, description, target_mode: mode, content_page_ids: chosen })
      actions.upsertBlueprint(blueprint)
      navigate('/blueprints/saved')
      toast(existing ? 'Blueprint saved' : 'Blueprint created')
    })
    if (done) onClose()
  }

  return (
    <Dialog
      wide title={existing ? 'Edit blueprint' : 'Save this setup as a blueprint'} onClose={onClose} onSubmit={() => void save()}
      description={existing ? 'The saved setup stays as it is unless you choose to replace it.' : 'A blueprint is a reusable copy of a home screen and sidebar. Changing your home later doesn’t change it.'}
      footer={
        <>
          {error && <p className="form-error push" role="alert">{error}</p>}
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy}>{existing ? 'Save' : 'Create blueprint'}</Button>
        </>
      }
    >
      <div className="split">
        <div className="form">
          <Field label="Name"><input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} autoComplete="off" data-autofocus /></Field>
          <Field label="Description"><textarea value={description} maxLength={500} rows={2} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" /></Field>
          <ModePicker label={existing ? 'For mode' : 'Copy the setup from'} value={mode} onChange={setMode} />
          {existing && <Checkbox label="Replace the saved setup" hint={`Swaps it for your ${mode} home and sidebar as they are now.`} checked={replaceSetup} onChange={(e) => setReplaceSetup(e.target.checked)} />}
          {existing && <Checkbox label="Change the included pages" hint={bundled.length ? `Now included: ${bundled.map((p) => p.title).join(', ')}.` : 'No pages are included now.'} checked={changePages} onChange={(e) => setChangePages(e.target.checked)} />}
          {changePages && pages.length > 0 && (
            <fieldset className="field">
              <legend className="field-label">Include copies of pages (up to {MAX_PAGES})</legend>
              <div className="pick-list">
                {[...pages].sort((a, b) => Number(b.mode === mode) - Number(a.mode === mode) || a.title.localeCompare(b.title)).map((p) => (
                  <Checkbox
                    key={p.id} label={<>{p.icon} {p.title}</>} checked={chosen.includes(p.id)} disabled={!chosen.includes(p.id) && chosen.length >= MAX_PAGES}
                    onChange={(e) => setChosen((c) => (e.target.checked ? [...c, p.id] : c.filter((id) => id !== p.id)))}
                  />
                ))}
              </div>
            </fieldset>
          )}
        </div>
        <figure className="split-preview">
          <figcaption>{existing && !replaceSetup ? 'Saved setup' : `Your ${mode} setup now`}</figcaption>
          <SetupPreview config={shown} mode={mode} />
        </figure>
      </div>
    </Dialog>
  )
}

export function ApplyBlueprintDialog({ onClose, blueprintId, preset }: { onClose: () => void; blueprintId?: string; preset?: number }) {
  const { blueprints } = useWorkspace()
  const source: Pick<Blueprint, 'name' | 'description' | 'target_mode' | 'config'> & Partial<Blueprint> | undefined =
    preset === undefined ? blueprints.find((b) => b.id === blueprintId) : BLUEPRINT_PRESETS[preset]
  const bundled = source?.content_bundle?.pages ?? []
  const [sidebar, setSidebar] = useState(true)
  const [content, setContent] = useState(bundled.length > 0)
  const { busy, error, run } = useAction()
  if (!source) return <Dialog title="This blueprint isn’t available" onClose={onClose}><p className="muted">It was deleted, or it is no longer shared with you.</p></Dialog>

  const apply = async () => {
    const done = await run(async () => {
      const { settings, pages } = source.id
        ? await api.blueprints.apply(source.id, { apply_sidebar: sidebar, apply_content: content })
        : await api.blueprints.applySetup({ target_mode: source.target_mode, config: source.config, apply_sidebar: sidebar })
      actions.applied(settings, pages)
      navigate('/')
      toast(`“${source.name}” is now your ${source.target_mode} home`, { action: { label: 'Undo', run: () => void actions.undoInterface() } })
    })
    if (done) onClose()
  }
  return (
    <Dialog
      wide title={source.name} description={source.description || undefined} onClose={onClose} onSubmit={() => void apply()}
      footer={<>{error && <p className="form-error push" role="alert">{error}</p>}<Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" busy={busy}>Use this setup</Button></>}
    >
      <div className="split">
        <div className="form">
          <p>This replaces the home screen of <ModeTag mode={source.target_mode} />. Your pages, tasks and deadlines stay as they are, and you can undo it.</p>
          {source.config.sidebar_preferences && <Checkbox label="Use its sidebar too" hint="The sidebar is shared by all modes." checked={sidebar} onChange={(e) => setSidebar(e.target.checked)} />}
          {bundled.length > 0 && <Checkbox label={`Add its ${bundled.length === 1 ? 'page' : `${bundled.length} pages`}`} hint={bundled.map((p) => p.title).join(', ')} checked={content} onChange={(e) => setContent(e.target.checked)} />}
        </div>
        <figure className="split-preview"><figcaption>Preview</figcaption><SetupPreview config={{ ...source.config, sidebar_preferences: sidebar ? source.config.sidebar_preferences : null }} mode={source.target_mode} /></figure>
      </div>
    </Dialog>
  )
}

export function ShareBlueprintDialog({ onClose, blueprintId }: { onClose: () => void; blueprintId: string }) {
  const { user } = useWorkspace()
  const [email, setEmail] = useState('')
  const [permission, setPermission] = useState<'view' | 'edit'>('view')
  const { busy, error, run } = useAction()
  const { data, error: loadError, reload } = useLoad((signal) => api.blueprints.get(blueprintId, signal), [blueprintId])
  const [shares, setShares] = useState<BlueprintShare[]>([])
  useEffect(() => { if (data) setShares(data.shares) }, [data])
  const update = (next: BlueprintShare[]) => {
    setShares(next)
    if (data) actions.upsertBlueprint({ ...data.blueprint, share_count: next.length })
  }
  const add = async () => {
    const done = await run(async () => {
      const { share } = await api.blueprints.share(blueprintId, email.trim(), permission)
      update([share, ...shares.filter((s) => s.id !== share.id)])
    })
    if (done) setEmail('')
  }
  const remove = async (share: BlueprintShare) => {
    try {
      await api.blueprints.unshare(blueprintId, share.id)
      update(shares.filter((s) => s.id !== share.id))
    } catch (err) {
      toastError(errorMessage(err))
    }
  }
  return (
    <Dialog title={data ? `Share “${data.blueprint.name}”` : 'Share blueprint'} description="People see it under Blueprints once they sign in with this address and have confirmed it. Orbyt doesn’t send them an email." onClose={onClose} onSubmit={() => void add()}>
      {loadError ? <ErrorNotice message={loadError} onRetry={reload} /> : !data ? <Skeleton /> : (
        <div className="form">
          <div className="share-row">
            <Field label="Email"><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" autoComplete="off" data-autofocus /></Field>
            <Field label="They can"><select value={permission} onChange={(e) => setPermission(e.target.value as 'view' | 'edit')}><option value="view">Use it</option><option value="edit">Use and edit it</option></select></Field>
            <Button type="submit" variant="primary" busy={busy}>Share</Button>
          </div>
          {!user.emailVerified && <p className="field-hint">Confirm your own address in Settings so people can share with you.</p>}
          {error && <p className="form-error" role="alert">{error}</p>}
          {shares.length > 0 && (
            <ul className="row-list" aria-label="Shared with">
              {shares.map((s) => (
                <li key={s.id} className="share">
                  <span className="truncate">{s.shared_with_email}</span><span className="muted">{s.permission === 'edit' ? 'Can edit' : 'Can use'}</span>
                  <IconButton label={`Stop sharing with ${s.shared_with_email}`} icon={<Trash2 />} onClick={() => void remove(s)} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Dialog>
  )
}
