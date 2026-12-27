import { CornerDownRight, Ellipsis, FilePlus2, Pin, PinOff, RotateCcw, Search, Trash2, UserRoundPlus, UsersRound } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api'
import { formatDateTime, timeAgo } from '../lib/dates'
import { errorMessage } from '../lib/http'
import { pagePath } from '../lib/router'
import type { Mode, Page, TrashedPage } from '../lib/types'
import { confirm, toast, toastError } from '../state/feedback'
import { openDialog } from '../state/ui'
import { actions, refresh, useWorkspace } from '../state/workspace'
import { Button, IconButton } from '../ui/Button'
import { EmptyState, ErrorNotice, Handoff, Skeleton } from '../ui/Feedback'
import { Link } from '../ui/Link'
import { Menu, MenuDivider, MenuItem } from '../ui/Menu'
import { ModeTag } from '../ui/Mode'
import { useReflow } from '../ui/motion'
import { NavTabs } from '../ui/NavTabs'
import { SwipeRow } from '../ui/SwipeRow'
import { useLoad } from '../ui/useLoad'
import { PageMap } from './PageMap'
import './lists.css'

export default function PagesScreen({ view }: { view: 'list' | 'map' | 'trash' }) {
  return (
    <div className="screen">
      <header className="screen-head"><h1>Pages</h1></header>
      <NavTabs label="Pages" tabs={[{ to: '/pages', label: 'All pages', current: view === 'list' }, { to: '/pages/map', label: 'Map', current: view === 'map' }, { to: '/pages/trash', label: 'Trash', current: view === 'trash' }]} />
      {view === 'list' ? <><PageList /><SharedList /></> : view === 'map' ? <PageMap /> : <Trash />}
    </div>
  )
}

type Sort = 'updated' | 'title' | 'created' | 'tree'

function PageList() {
  const { pages, modes } = useWorkspace()
  const [text, setText] = useState('')
  const [mode, setMode] = useState<Mode | 'all'>('all')
  const [sort, setSort] = useState<Sort>('updated')
  const shown = useMemo(() => {
    const q = text.trim().toLowerCase()
    const list = pages.filter((p) => (mode === 'all' || p.mode === mode) && (!q || `${p.title} ${p.content}`.toLowerCase().includes(q)))
    const by: Record<Exclude<Sort, 'tree'>, (a: Page, b: Page) => number> = {
      updated: (a, b) => b.updated_at.localeCompare(a.updated_at),
      created: (a, b) => b.created_at.localeCompare(a.created_at),
      title: (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }),
    }
    if (sort !== 'tree') return [...list].sort(by[sort]).map((page) => ({ page, depth: 0 }))
    const ids = new Set(list.map((p) => p.id))
    const out: { page: Page; depth: number }[] = []
    const visit = (parent: string | null, depth: number) => {
      for (const page of list.filter((p) => (p.parent_page_id && ids.has(p.parent_page_id) ? p.parent_page_id : null) === parent).sort(by.title)) {
        out.push({ page, depth })
        visit(page.id, depth + 1)
      }
    }
    visit(null, 0)
    return out
  }, [pages, text, mode, sort])
  const list = useReflow<HTMLUListElement>(shown.map(({ page }) => page.id).join())

  if (!pages.length) {
    return <EmptyState title="No pages yet" actions={<Button variant="primary" onClick={() => openDialog({ type: 'new-page' })}>New page</Button>}>A page holds notes, tasks and links. Start with whatever is on your mind.</EmptyState>
  }
  return (
    <>
      <div className="filters">
        <div className="filter-text"><Search aria-hidden /><input className="input" type="search" aria-label="Filter pages" placeholder="Filter pages" value={text} onChange={(e) => setText(e.target.value)} /></div>
        <select className="input" aria-label="Mode" value={mode} onChange={(e) => setMode(e.target.value as Mode | 'all')}><option value="all">All modes</option>{modes.map((m) => <option key={m.name}>{m.name}</option>)}</select>
        <select className="input" aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          <option value="updated">Last changed</option><option value="title">Title</option><option value="created">Newest</option><option value="tree">Grouped by parent</option>
        </select>
      </div>
      <p className="visually-hidden" role="status">{shown.length} pages</p>
      {shown.length ? (
        <ul className="row-list" ref={list}>
          {shown.map(({ page: p, depth }) => (
            <SwipeRow
              key={p.id} data-key={p.id} className="page-row" style={depth ? { paddingLeft: `${Math.min(depth, 6) * 1.5}rem` } : undefined}
              right={{ label: p.pinned ? 'Unpin' : 'Pin', icon: p.pinned ? <PinOff /> : <Pin />, run: () => void actions.togglePin(p) }}
              left={{ label: 'Trash', icon: <Trash2 />, tone: 'danger', run: () => void actions.trashPage(p) }}
            >
              {depth > 0 && <CornerDownRight className="nest" aria-hidden />}
              <Link to={pagePath(p.id)}>
                <span className="page-icon" aria-hidden>{p.icon}</span>
                <span className="page-row-text"><strong className="truncate">{p.title}</strong><small className="truncate">{p.content || 'Empty page'}</small></span>
              </Link>
              {p.shared && <UsersRound className="pinned" aria-label="Shared" />}
              {p.pinned && <Pin className="pinned" aria-label="Pinned" />}
              <ModeTag mode={p.mode} />
              <small className="page-row-time">{timeAgo(p.updated_at)}</small>
              <Menu label={`Actions for ${p.title}`} align="end" trigger={(props) => <IconButton label={`Actions for ${p.title}`} title="Actions" icon={<Ellipsis />} {...props} />}>
                <MenuItem icon={p.pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />} onSelect={() => void actions.togglePin(p)}>{p.pinned ? 'Unpin' : 'Pin'}</MenuItem>
                <MenuItem icon={<FilePlus2 aria-hidden />} onSelect={() => openDialog({ type: 'new-page', parentId: p.id })}>New sub-page</MenuItem>
                <MenuItem icon={<UserRoundPlus aria-hidden />} onSelect={() => openDialog({ type: 'share', pageId: p.id })}>Share</MenuItem>
                <MenuDivider />
                <MenuItem icon={<Trash2 aria-hidden />} danger onSelect={() => void actions.trashPage(p)}>Move to trash</MenuItem>
              </Menu>
            </SwipeRow>
          ))}
        </ul>
      ) : (
        <EmptyState title="No pages match" actions={<><Button onClick={() => { setText(''); setMode('all') }}>Clear filters</Button>{text.trim() && <Button variant="ghost" onClick={() => openDialog({ type: 'palette', query: text.trim() })}>Search everything</Button>}</>}>
          This filter looks at titles and the start of each page.
        </EmptyState>
      )}
    </>
  )
}

/** Pages other people own. Asks again on each visit, because an invitation arrives without a sign here. */
function SharedList() {
  const { shared, user } = useWorkspace()
  useEffect(() => void refresh('shared'), [])
  if (!shared.length) return user.emailVerified ? null : <p className="muted shared-note">Pages your friends share with you show up here once you <Link className="sweep" to="/settings">confirm your email</Link>.</p>
  return (
    <section className="shared-list" aria-labelledby="shared-title">
      <h2 id="shared-title">Shared with me</h2>
      <ul className="row-list">
        {shared.map((p) => (
          <li key={p.id} className="page-row">
            <Link to={pagePath(p.id)}>
              <span className="page-icon" aria-hidden>{p.icon}</span>
              <span className="page-row-text"><strong className="truncate">{p.title}</strong><small className="truncate">{p.content || 'Empty page'}</small></span>
            </Link>
            <small className="shared-by truncate">{p.owner_name}{p.role === 'view' ? ', read only' : ''}</small>
            <small className="page-row-time">{timeAgo(p.updated_at)}</small>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Trash() {
  const { data, error, reload, setData } = useLoad(async (signal) => (await api.trash.list(signal)).pages, [])
  if (error) return <ErrorNotice message={error} onRetry={reload} />
  const drop = (id: string) => setData((all) => all.filter((p) => p.id !== id))
  const extra = (p: TrashedPage) => (p.child_count ? ` and ${p.child_count} sub-page${p.child_count === 1 ? '' : 's'}` : '')
  const remove = async (p: TrashedPage) => {
    if (!(await confirm({ title: `Delete “${p.title}” for good?`, body: `The page${extra(p)} and its history will be removed. This can’t be undone.`, action: 'Delete for good', danger: true }))) return
    try {
      await api.trash.remove(p.id)
      drop(p.id)
      toast(`Deleted “${p.title}”`)
    } catch (err) {
      toastError(errorMessage(err))
    }
  }
  return (
    <Handoff ready={!!data} skeleton={<Skeleton />}>
    {!data?.length ? <EmptyState title="The trash is empty">Pages you delete stay here until you restore them or remove them for good.</EmptyState> : <ul className="row-list">
      {data.map((p) => (
        <li key={p.id} className="page-row">
          <span className="page-icon" aria-hidden>{p.icon}</span>
          <span className="page-row-text"><strong className="truncate">{p.title}</strong><small>Deleted {formatDateTime(p.deleted_at)}{p.child_count ? `, with ${p.child_count} sub-page${p.child_count === 1 ? '' : 's'}` : ''}</small></span>
          <Button size="small" icon={<RotateCcw aria-hidden />} onClick={() => void actions.restorePage(p.id).then((ok) => ok && drop(p.id))}>Restore</Button>
          <IconButton label={`Delete ${p.title} for good`} icon={<Trash2 />} onClick={() => void remove(p)} />
        </li>
      ))}
    </ul>}
    </Handoff>
  )
}
