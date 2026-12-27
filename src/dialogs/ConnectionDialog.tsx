import { useState } from 'react'
import { api } from '../lib/api'
import { SITES } from '../lib/connections'
import type { Connection, ConnectionKind } from '../lib/types'
import { toast } from '../state/feedback'
import { putConnection } from '../state/connections'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Field } from '../ui/Field'
import { useAction } from '../ui/useAction'

/** Connects a website, or changes one. Its address is write-only. */
export default function ConnectionDialog({ onClose, kind, connection }: { onClose: () => void; kind: ConnectionKind; connection?: Connection }) {
  const site = SITES[kind]
  const [name, setName] = useState(connection?.name ?? (kind === 'custom' ? '' : site.name))
  const [url, setUrl] = useState('')
  const { busy, error, setError, run } = useAction()
  const save = async () => {
    if (!name.trim()) return setError('Give it a name, so you can tell it apart in a recipe.')
    if (!connection && !url.trim()) return setError('Paste the address first.')
    const done = await run(async () => {
      const input = { name: name.trim(), url: url.trim() }
      const { connection: saved } = connection ? await api.connections.update(connection.id, { name: input.name, ...(input.url ? { url: input.url } : {}) }) : await api.connections.create({ kind, ...input })
      putConnection(saved)
      toast(connection ? 'Connection saved' : `${saved.name} is connected. Send a test to be sure.`)
    })
    if (done) onClose()
  }
  return (
    <Dialog
      title={connection ? `Edit ${connection.name}` : `Connect ${site.name === 'Another website' ? 'another website' : site.name}`} description={connection ? undefined : site.about} onClose={onClose} onSubmit={() => void save()}
      footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" busy={busy}>{connection ? 'Save' : 'Connect'}</Button></>}
    >
      <div className="form">
        <ol className="how-to">{site.steps.map((s) => <li key={s}>{s}</li>)}</ol>
        <Field label="Address" hint={connection ? `Now ${connection.address}. Leave this empty to keep it.` : `Looks like ${site.hint}`}><input type="url" value={url} maxLength={2000} onChange={(e) => setUrl(e.target.value)} autoComplete="off" spellCheck={false} data-autofocus /></Field>
        <Field label="Name"><input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoComplete="off" /></Field>
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
    </Dialog>
  )
}
