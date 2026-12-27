import { ExternalLink, History, Pencil, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { api } from '../lib/api'
import { formatDateTime } from '../lib/dates'
import { errorMessage } from '../lib/http'
import { pagePath } from '../lib/router'
import { plainText } from '../editor/inline'
import type { Block, Page, PageLink } from '../lib/types'
import { toast, toastError } from '../state/feedback'
import { openDialog, panelStore, type PagePanel as Tab } from '../state/ui'
import { actions, useStoredRenames, useWorkspace } from '../state/workspace'
import { PageOptions } from '../dialogs/CreateDialogs'
import { Button, IconButton } from '../ui/Button'
import { ErrorNotice, Skeleton } from '../ui/Feedback'
import { Field, Tabs } from '../ui/Field'
import { Link } from '../ui/Link'
import { ModePicker } from '../ui/Mode'
import { useAction } from '../ui/useAction'
import { useLoad } from '../ui/useLoad'

export function PagePanel({ page, tab, blocks }: { page: Page; tab: Tab; blocks: Block[] }) {
  return (
    <>
      <Tabs label="Page information" value={tab} onChange={(t) => panelStore.set(t)} tabs={[{ value: 'references', label: 'References' }, { value: 'links', label: 'Web links' }, { value: 'details', label: 'Details' }]} />
      <div role="tabpanel" className="panel-body">
        {tab === 'references' && <References page={page} />}
        {tab === 'links' && <WebLinks page={page} />}
        {tab === 'details' && <Details page={page} blocks={blocks} />}
      </div>
    </>
  )
}

function References({ page }: { page: Page }) {
  const renames = useStoredRenames()
  const { data, error, reload } = useLoad(async (signal) => (await api.pages.backlinks(page.id, signal)).backlinks, [page.id, renames])
  if (error) return <ErrorNotice message={error} onRetry={reload} />
  if (!data) return <Skeleton />
  const linked = data.filter((b) => b.linked)
  const mentioned = data.filter((b) => !b.linked)
  if (!data.length) return <p className="muted">No other page mentions this one. Type <code>[[</code> on any page to link to it.</p>
  const list = (items: typeof data) => (
    <ul className="references">
      {items.map((b) => (
        <li key={b.pageId}>
          <Link to={pagePath(b.pageId)}><span aria-hidden>{b.icon}</span> {b.title}</Link>
          {b.snippets.map((s, i) => <p key={i}>{plainText(s)}</p>)}
        </li>
      ))}
    </ul>
  )
  return (
    <>
      {linked.length > 0 && <section><h3>Links here</h3>{list(linked)}</section>}
      {mentioned.length > 0 && <section><h3>Mentions without a link</h3>{list(mentioned)}</section>}
    </>
  )
}

function WebLinks({ page }: { page: Page }) {
  const { data, error, reload, setData } = useLoad(async (signal) => (await api.links.list(page.id, signal)).links, [page.id])
  const [editing, setEditing] = useState<PageLink | 'new' | null>(null)
  if (error) return <ErrorNotice message={error} onRetry={reload} />
  if (!data) return <Skeleton />
  const remove = async (link: PageLink) => {
    try {
      await api.links.remove(link.id)
      setData((all) => all.filter((l) => l.id !== link.id))
      toast(`Removed “${link.title}”`)
    } catch (err) {
      toastError(errorMessage(err))
    }
  }
  const saved = (link: PageLink) => {
    setData((all) => (all.some((l) => l.id === link.id) ? all.map((l) => (l.id === link.id ? link : l)) : [...all, link]))
    setEditing(null)
  }
  return (
    <>
      {data.length === 0 && editing !== 'new' && <p className="muted">Keep websites, files and tools that belong to this page here.</p>}
      <ul className="row-list">
        {data.map((l) => (editing !== 'new' && editing?.id === l.id ? <li key={l.id}><LinkForm pageId={page.id} link={l} onSaved={saved} onCancel={() => setEditing(null)} /></li> : (
          <li key={l.id} className="web-link">
            <a href={l.url} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden /><span><strong>{l.title}</strong><small className="truncate">{l.url.replace(/^https?:\/\/(www\.)?/, '')}</small></span></a>
            <IconButton size="small" label={`Edit ${l.title}`} icon={<Pencil />} onClick={() => setEditing(l)} />
            <IconButton size="small" label={`Remove ${l.title}`} icon={<Trash2 />} onClick={() => void remove(l)} />
          </li>
        )))}
      </ul>
      {editing === 'new' ? <LinkForm pageId={page.id} onSaved={saved} onCancel={() => setEditing(null)} /> : <Button size="small" icon={<Plus aria-hidden />} onClick={() => setEditing('new')}>Add link</Button>}
    </>
  )
}

function LinkForm({ pageId, link, onSaved, onCancel }: { pageId: string; link?: PageLink; onSaved: (link: PageLink) => void; onCancel: () => void }) {
  const [url, setUrl] = useState(link?.url ?? '')
  const [title, setTitle] = useState(link?.title ?? '')
  const { busy, error, run } = useAction()
  const save = () => run(async () => {
    const address = /^[a-z]+:/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`
    const body = { url: address, title: title.trim() || address.replace(/^https?:\/\/(www\.)?/, '').split('/')[0] }
    onSaved((link ? await api.links.update(link.id, body) : await api.links.create(pageId, body)).link)
  })
  return (
    <form className="form link-form" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <Field label="Address"><input required value={url} maxLength={2000} onChange={(e) => setUrl(e.target.value)} placeholder="example.com" inputMode="url" autoCapitalize="none" autoFocus /></Field>
      <Field label="Name"><input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="Optional" /></Field>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="row"><Button type="submit" size="small" variant="primary" busy={busy}>{link ? 'Save' : 'Add'}</Button><Button size="small" onClick={onCancel}>Cancel</Button></div>
    </form>
  )
}

function Details({ page, blocks }: { page: Page; blocks: Block[] }) {
  const { pages } = useWorkspace()
  const words = useMemo(() => blocks.reduce((n, b) => n + (b.content.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0), 0), [blocks])
  // A page cannot go inside itself or anything beneath it.
  const allowed = useMemo(() => {
    const below = new Set([page.id])
    for (let grew = true; grew;) {
      grew = false
      for (const p of pages) if (p.parent_page_id && below.has(p.parent_page_id) && !below.has(p.id)) { below.add(p.id); grew = true }
    }
    return pages.filter((p) => !below.has(p.id))
  }, [pages, page.id])
  return (
    <div className="form">
      <ModePicker value={page.mode} onChange={(mode) => void actions.updatePage(page.id, { mode })} />
      <Field label="Inside">
        <select value={page.parent_page_id ?? ''} onChange={(e) => void actions.updatePage(page.id, { parent_page_id: e.target.value || null })}>
          <option value="">No parent page</option><PageOptions pages={allowed} first={page.mode} />
        </select>
      </Field>
      <dl className="facts">
        <dt>Words</dt><dd>{words.toLocaleString()}</dd>
        <dt>Changed</dt><dd>{formatDateTime(page.updated_at)}</dd>
        <dt>Created</dt><dd>{formatDateTime(page.created_at)}</dd>
      </dl>
      <div className="row">
        <Button size="small" icon={<History aria-hidden />} onClick={() => openDialog({ type: 'history', pageId: page.id })}>History</Button>
        <Button size="small" icon={<Trash2 aria-hidden />} onClick={() => void actions.trashPage(page)}>Move to trash</Button>
      </div>
    </div>
  )
}
