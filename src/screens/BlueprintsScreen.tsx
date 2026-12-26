import { Copy, Download, Ellipsis, Pencil, Plus, Trash2, Upload, UserPlus } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { api } from '../lib/api'
import { downloadJson } from '../lib/download'
import { errorMessage } from '../lib/http'
import { navigate } from '../lib/router'
import { BLUEPRINT_PRESETS } from '../lib/templates'
import type { Blueprint, BlueprintConfig, Mode } from '../lib/types'
import { confirm, toast, toastError } from '../state/feedback'
import { openDialog } from '../state/ui'
import { actions, refresh, useWorkspace } from '../state/workspace'
import { Button, IconButton } from '../ui/Button'
import { EmptyState } from '../ui/Feedback'
import { Menu, MenuDivider, MenuItem } from '../ui/Menu'
import { ModeTag } from '../ui/Mode'
import { NavTabs } from '../ui/NavTabs'
import { SetupPreview } from '../ui/SetupPreview'
import './lists.css'

const MAX_FILE = 2_000_000

export default function BlueprintsScreen({ view }: { view: 'ready' | 'saved' }) {
  const { blueprints } = useWorkspace()
  const file = useRef<HTMLInputElement>(null)
  // Someone may have shared one since the app was opened.
  useEffect(() => void refresh('blueprints'), [])
  const load = async (chosen: File) => {
    try {
      if (chosen.size > MAX_FILE) return toastError('That file is too large to be a blueprint.')
      let data: unknown
      try { data = JSON.parse(await chosen.text()) } catch { return toastError('That file isn’t an Orbyt blueprint.') }
      const { blueprint } = await api.blueprints.import(data)
      actions.upsertBlueprint(blueprint)
      navigate('/blueprints/saved')
      toast(`Imported “${blueprint.name}”`)
    } catch (err) {
      toastError(errorMessage(err))
    }
  }
  return (
    <div className="screen">
      <header className="screen-head">
        <div><h1>Blueprints</h1><p>A blueprint is a reusable home screen and sidebar for one mode. Using one copies it to your home. The blueprint itself doesn’t change when you rearrange things later.</p></div>
        <div className="actions">
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void load(f) }} />
          <Button variant="ghost" icon={<Upload aria-hidden />} onClick={() => file.current?.click()}>Import</Button>
          <Button icon={<Plus aria-hidden />} onClick={() => openDialog({ type: 'blueprint' })}>Save my setup</Button>
        </div>
      </header>
      <NavTabs label="Blueprints" tabs={[{ to: '/blueprints', label: 'Ready-made', current: view === 'ready' }, { to: '/blueprints/saved', label: `Saved${blueprints.length ? ` (${blueprints.length})` : ''}`, current: view === 'saved' }]} />
      {view === 'ready' ? (
        <ul className="blueprints">
          {BLUEPRINT_PRESETS.map((p, i) => (
            <Item key={p.name} name={p.name} description={p.description} mode={p.target_mode} config={p.config} onUse={() => openDialog({ type: 'apply-blueprint', preset: i })} />
          ))}
        </ul>
      ) : blueprints.length ? (
        <ul className="blueprints">{blueprints.map((b) => <Saved key={b.id} blueprint={b} />)}</ul>
      ) : (
        <EmptyState title="No saved blueprints" actions={<Button onClick={() => openDialog({ type: 'blueprint' })}>Save my setup</Button>}>
          Arrange a home screen the way you like it, then save it here to use again or share.
        </EmptyState>
      )}
    </div>
  )
}

function Item({ name, description, mode, config, note, onUse, menu }: {
  name: string; description: string | null; mode: Mode; config: BlueprintConfig; note?: React.ReactNode; onUse: () => void; menu?: React.ReactNode
}) {
  return (
    <li className="blueprint">
      <SetupPreview config={config} mode={mode} />
      <div className="blueprint-head"><h2>{name}</h2>{menu}</div>
      {description && <p>{description}</p>}
      <div className="blueprint-foot"><ModeTag mode={mode} />{note}<Button size="small" aria-label={`Use ${name}`} onClick={onUse}>Use</Button></div>
    </li>
  )
}

function Saved({ blueprint: b }: { blueprint: Blueprint }) {
  const mine = b.user_permission === 'owner'
  const attempt = async (work: () => Promise<void>) => {
    try { await work() } catch (err) { toastError(errorMessage(err)) }
  }
  const remove = async () => {
    const shared = b.share_count ? ` ${b.share_count === 1 ? 'One person' : `${b.share_count} people`} will lose access to it.` : ''
    if (!(await confirm({ title: `Delete “${b.name}”?`, body: `Homes that already use this setup stay as they are.${shared}`, action: 'Delete blueprint', danger: true }))) return
    await attempt(async () => {
      await api.blueprints.remove(b.id)
      actions.removeBlueprint(b.id)
      toast(`Deleted “${b.name}”`)
    })
  }
  const pages = b.content_bundle.pages?.length ?? 0
  const note = [!mine && `From ${b.owner_name || b.owner_email}`, pages && `${pages} page${pages === 1 ? '' : 's'}`, mine && b.share_count && `Shared with ${b.share_count}`].filter(Boolean).join(' · ')
  return (
    <Item
      name={b.name} description={b.description} mode={b.target_mode} config={b.config} note={note && <span className="muted">{note}</span>}
      onUse={() => openDialog({ type: 'apply-blueprint', blueprintId: b.id })}
      menu={
        <Menu label={`Actions for ${b.name}`} align="end" trigger={(props) => <IconButton size="small" label={`Actions for ${b.name}`} title="Actions" icon={<Ellipsis />} {...props} />}>
          {b.user_permission !== 'view' && <MenuItem icon={<Pencil aria-hidden />} onSelect={() => openDialog({ type: 'blueprint', blueprintId: b.id })}>Edit</MenuItem>}
          {mine && <MenuItem icon={<UserPlus aria-hidden />} onSelect={() => openDialog({ type: 'share-blueprint', blueprintId: b.id })}>Share</MenuItem>}
          <MenuItem icon={<Copy aria-hidden />} onSelect={() => void attempt(async () => { actions.upsertBlueprint((await api.blueprints.duplicate(b.id)).blueprint); toast('Blueprint copied') })}>Duplicate</MenuItem>
          <MenuItem icon={<Download aria-hidden />} onSelect={() => downloadJson(`${b.name}.orbyt-blueprint`, {
            format: 'orbyt-blueprint', version: 1,
            blueprint: { name: b.name, description: b.description, target_mode: b.target_mode, config: b.config, include_content: pages > 0, content_bundle: b.content_bundle },
          })}>Export</MenuItem>
          {mine && <><MenuDivider /><MenuItem icon={<Trash2 aria-hidden />} danger onSelect={() => void remove()}>Delete</MenuItem></>}
        </Menu>
      }
    />
  )
}
