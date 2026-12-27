import { ArrowRight, CalendarDays, Copy, Ellipsis, Pencil, Plus, Send, Trash2, Webhook } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { siteUrl } from '../lib/platform'
import { SITES } from '../lib/connections'
import { copy } from '../lib/copy'
import { timeAgo } from '../lib/dates'
import { errorMessage } from '../lib/http'
import { hookAddress } from '../lib/router'
import type { Connection, ConnectionKind } from '../lib/types'
import { connectionsStore, loadConnections, useConnections } from '../state/connections'
import { confirm, toast, toastError } from '../state/feedback'
import { openDialog } from '../state/ui'
import { useWorkspace } from '../state/workspace'
import { Button, IconButton } from '../ui/Button'
import { ErrorNotice, Skeleton } from '../ui/Feedback'
import { Menu, MenuDivider, MenuItem } from '../ui/Menu'

/** Where Orbyt meets other websites: messages out, calls in, and a calendar of its own. */
export function Connections() {
  const data = useConnections()
  const [problem, setProblem] = useState<string | null>(null)
  const load = () => { setProblem(null); loadConnections().catch((err) => setProblem(errorMessage(err))) }
  useEffect(load, [])
  if (!data) return problem ? <ErrorNotice message={problem} onRetry={load} /> : <Skeleton lines={6} />
  return (
    <div className="links-screen">
      <section aria-labelledby="send-title">
        <h2 id="send-title">Send from Orbyt</h2>
        <p className="muted">Connect a website, then use the step “Send to a website” in a recipe.</p>
        {data.connections.length > 0 && <ul className="row-list">{data.connections.map((c) => <Row key={c.id} connection={c} />)}</ul>}
        <ul className="sites">
          {(Object.keys(SITES) as ConnectionKind[]).map((kind) => {
            const site = SITES[kind]
            return <li key={kind}><button type="button" onClick={() => openDialog({ type: 'connection', kind })}><span className="site-icon" aria-hidden><site.icon /></span><span><strong>{site.name}</strong><small>{site.about}</small></span><Plus aria-hidden /></button></li>
          })}
        </ul>
      </section>
      <Incoming />
      <Calendar address={data.calendar} />
    </div>
  )
}

function Row({ connection: c }: { connection: Connection }) {
  const { recipes } = useWorkspace()
  const [busy, setBusy] = useState(false)
  const site = SITES[c.kind]
  const used = recipes.filter((r) => r.actions.some((a) => a.params.connection_id === c.id)).length
  const test = async () => {
    setBusy(true)
    try {
      const { connections } = await api.connections.test(c.id)
      connectionsStore.set((s) => s && { ...s, connections })
      toast(`Sent a hello to ${c.name}. Go and look.`)
    } catch (err) {
      toastError(errorMessage(err))
      await loadConnections().catch(() => {})
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    if (!(await confirm({ title: `Disconnect ${c.name}?`, body: used ? `${used === 1 ? 'One recipe sends' : `${used} recipes send`} to it. That step will fail until you choose another website.` : 'Orbyt forgets its address.', action: 'Disconnect', danger: true }))) return
    try {
      await api.connections.remove(c.id)
      connectionsStore.set((s) => s && { ...s, connections: s.connections.filter((x) => x.id !== c.id) })
    } catch (err) {
      toastError(errorMessage(err))
    }
  }
  return (
    <li className="page-row">
      <span className="site-icon" aria-hidden><site.icon /></span>
      <span className="page-row-text"><strong className="truncate">{c.name}</strong><small className={`truncate${c.last_error ? ' is-problem' : ''}`}>{c.last_error ?? (c.last_used_at ? `Last sent ${timeAgo(c.last_used_at)}` : 'Nothing sent yet')} · {c.address}</small></span>
      <Button size="small" icon={<Send aria-hidden />} busy={busy} aria-label={`Send a test to ${c.name}`} onClick={() => void test()}>Test</Button>
      <Menu label={`Actions for ${c.name}`} align="end" trigger={(props) => <IconButton label={`Actions for ${c.name}`} title="Actions" icon={<Ellipsis />} {...props} />}>
        <MenuItem icon={<Pencil aria-hidden />} onSelect={() => openDialog({ type: 'connection', kind: c.kind, connection: c })}>Edit</MenuItem>
        <MenuDivider />
        <MenuItem icon={<Trash2 aria-hidden />} danger onSelect={() => void remove()}>Disconnect</MenuItem>
      </Menu>
    </li>
  )
}

function Incoming() {
  const { recipes } = useWorkspace()
  const mine = recipes.filter((r) => r.trigger_type === 'webhook')
  return (
    <section aria-labelledby="in-title">
      <h2 id="in-title">Start from another website</h2>
      <p className="muted">A form, a phone shortcut or a Zap can start a recipe by calling its secret address. What it sends can fill in your page or task.</p>
      {mine.length > 0 && (
        <ul className="row-list">
          {mine.map((r) => (
            <li key={r.id} className="page-row">
              <span className="site-icon" aria-hidden><Webhook /></span>
              <span className="page-row-text"><strong className="truncate">{r.name}</strong><small>{r.enabled ? 'Listening' : 'Off, so calls are refused'}</small></span>
              {r.hook_token && <Button size="small" icon={<Copy aria-hidden />} aria-label={`Copy the address of ${r.name}`} onClick={() => void copy(hookAddress(r.hook_token!), 'Address copied')}>Copy address</Button>}
              <IconButton label={`Edit ${r.name}`} icon={<Pencil />} onClick={() => openDialog({ type: 'recipe', recipeId: r.id })} />
            </li>
          ))}
        </ul>
      )}
      <Button icon={<ArrowRight aria-hidden />} onClick={() => openDialog({ type: 'recipe', trigger: 'webhook' })}>Make a recipe with an address</Button>
    </section>
  )
}

function Calendar({ address }: { address: string | null }) {
  const [busy, setBusy] = useState(false)
  const url = address && `${siteUrl}/api/calendar/${address}.ics`
  const change = async (on: boolean) => {
    if (!on && !(await confirm({ title: 'Stop sharing your deadlines?', body: 'Calendars that use this address stop updating. Turning it on again makes a new address.', action: 'Stop sharing' }))) return
    setBusy(true)
    try {
      const calendar = on ? (await api.connections.openCalendar()).calendar : (await api.connections.closeCalendar(), null)
      connectionsStore.set((s) => s && { ...s, calendar })
    } catch (err) {
      toastError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section aria-labelledby="calendar-title">
      <label className="share-switch">
        <span className="site-icon" aria-hidden><CalendarDays /></span>
        <span><strong id="calendar-title">Deadlines in your calendar</strong><small>Google, Apple and Outlook calendars can follow a private address and keep up by themselves.</small></span>
        <input type="checkbox" role="switch" className="switch" checked={address !== null} disabled={busy} onChange={(e) => void change(e.target.checked)} />
      </label>
      {url && (
        <>
          <div className="share-url"><input className="input" readOnly aria-label="Calendar address" value={url} onFocus={(e) => e.target.select()} /><Button icon={<Copy aria-hidden />} onClick={() => void copy(url, 'Address copied')}>Copy address</Button></div>
          <p className="muted">Google Calendar: Other calendars, From URL. Outlook: Add calendar, Subscribe from web. Apple: File, New Calendar Subscription. Anyone with the address can read your deadlines, so keep it to yourself.</p>
        </>
      )}
    </section>
  )
}
