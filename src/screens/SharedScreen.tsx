import { Ellipsis, FilePlus2, Globe, UserRoundPlus, UsersRound } from 'lucide-react'
import { useEffect } from 'react'
import { timeAgo } from '../lib/dates'
import { pagePath } from '../lib/router'
import { toneProps } from '../lib/modes'
import type { ModeInfo, Page, SharedMode, SharedPage } from '../lib/types'
import { sharedModeMenu, sharedPageMenu } from '../shell/things'
import { openDialog } from '../state/ui'
import { actions, refresh, useWorkspace } from '../state/workspace'
import { Button, IconButton } from '../ui/Button'
import { EmptyState } from '../ui/Feedback'
import { glance } from '../ui/glance'
import { Link } from '../ui/Link'
import { ModeTag, Sign } from '../ui/Mode'
import { useReflow } from '../ui/motion'
import './lists.css'

/** Every page and mode that more than one person can open, whoever made it. */
export default function SharedScreen() {
  const { shared, sharedModes, modes, pages, user } = useWorkspace()
  useEffect(() => void refresh('shared', 'pages'), [])
  const myModes = modes.filter((m) => m.shared)
  const mine = pages.filter((p) => p.shared || p.linked).sort((a, b) => b.updated_at.localeCompare(a.updated_at))
  const newest = [...shared].sort((a, b) => Number(b.unopened) - Number(a.unopened) || b.updated_at.localeCompare(a.updated_at))
  // A page that comes with a mode is listed under that mode.
  const theirs = newest.filter((p) => !sharedModes.some((m) => m.id === p.mode_share_id))
  const list = useReflow<HTMLUListElement>(theirs.map((p) => p.id).join())
  return (
    <div className="screen">
      <header className="screen-head">
        <div><h1>Shared</h1><p>Pages and whole modes from your friends, and yours that others can open.</p></div>
      </header>
      {!user.emailVerified && <p className="notice"><span>Friends can invite {user.email}, but their pages open only once you <Link className="sweep" to="/settings">confirm that address</Link>.</span></p>}
      <section className="shared-list" aria-labelledby="with-me">
        <h2 id="with-me">With me</h2>
        {sharedModes.map((m) => <TheirMode key={m.id} mode={m} pages={newest.filter((p) => p.mode_share_id === m.id)} />)}
        {theirs.length > 0 && <ul className="row-list" ref={list}>{theirs.map((p) => <TheirRow key={p.id} page={p} />)}</ul>}
        {!theirs.length && !sharedModes.length && <EmptyState level="h3" title="Nothing from friends yet">When someone shares a page or a mode with {user.email}, it lands here and the bell rings.</EmptyState>}
      </section>
      <section className="shared-list" aria-labelledby="by-me">
        <h2 id="by-me">By me</h2>
        {myModes.length + mine.length > 0
          ? <ul className="row-list">{myModes.map((m) => <MyMode key={m.name} mode={m} count={pages.filter((p) => p.mode === m.name).length} />)}{mine.map((p) => <MyRow key={p.id} page={p} />)}</ul>
          : <EmptyState level="h3" title="You haven’t shared anything" actions={<Link className="btn btn-secondary" to="/pages">Pick a page</Link>}>Open any page and press Share. To share a whole mode, right-click it and choose Share.</EmptyState>}
      </section>
    </div>
  )
}

const TheirRow = ({ page: p }: { page: SharedPage }) => (
  <li data-key={p.id} className="page-row" onContextMenu={sharedPageMenu(p)}>
    <Link to={pagePath(p.id)}>
      <span className="page-icon" aria-hidden>{p.icon}</span>
      <span className="page-row-text"><strong className="truncate">{p.title}</strong><small className="truncate">{glance(p.content)}</small></span>
    </Link>
    {p.unopened && <span className="badge badge-new">New</span>}
    {!p.mode_share_id && <span className="shared-by"><span className="avatar" aria-hidden>{p.owner_name.slice(0, 1).toUpperCase()}</span><small className="truncate">{p.owner_name}{p.role === 'view' ? ', read only' : ''}</small></span>}
    <small className="page-row-time">{timeAgo(p.updated_at)}</small>
  </li>
)

/** A friend's whole mode, with every page in it. */
function TheirMode({ mode: m, pages }: { mode: SharedMode; pages: SharedPage[] }) {
  const { style, ...tone } = toneProps(m.tone)
  return (
    <article className="their-mode" {...tone} style={style} aria-label={`${m.owner_name}’s ${m.name}`}>
      <header onContextMenu={sharedModeMenu(m)}>
        <Sign tone={m.tone} symbol={m.symbol} />
        <div><h3 className="truncate">{m.name}</h3><small>{m.owner_name}’s mode. {m.role === 'edit' ? 'You can write in it.' : 'Read only.'}</small></div>
        {m.role === 'edit' && <Button size="small" icon={<FilePlus2 aria-hidden />} onClick={() => void actions.createSharedPage(m)}>New page</Button>}
        <IconButton size="small" label={`Options for ${m.name}`} icon={<Ellipsis />} aria-haspopup="menu" onClick={sharedModeMenu(m)} />
      </header>
      {pages.length ? <ul className="row-list">{pages.map((p) => <TheirRow key={p.id} page={p} />)}</ul> : <p className="muted">No pages in it yet. New ones show up here by themselves.</p>}
    </article>
  )
}

const MyMode = ({ mode: m, count }: { mode: ModeInfo; count: number }) => (
  <li className="page-row">
    <Link to="/pages">
      <Sign tone={m.tone} symbol={m.symbol} />
      <span className="page-row-text"><strong className="truncate">{m.name}</strong><small className="shared-how"><UsersRound aria-hidden />The whole mode, {count === 1 ? '1 page' : `${count} pages`}</small></span>
    </Link>
    <Button size="small" icon={<UserRoundPlus aria-hidden />} aria-label={`Manage who can open ${m.name}`} onClick={() => openDialog({ type: 'share-mode', mode: m.name })}>Manage</Button>
  </li>
)

const MyRow = ({ page: p }: { page: Page }) => (
  <li className="page-row">
    <Link to={pagePath(p.id)}>
      <span className="page-icon" aria-hidden>{p.icon}</span>
      <span className="page-row-text"><strong className="truncate">{p.title}</strong><small className="shared-how">{p.shared && <><UsersRound aria-hidden />Invited people</>}{p.linked && <><Globe aria-hidden />Anyone with the link</>}</small></span>
    </Link>
    <ModeTag mode={p.mode} />
    <Button size="small" icon={<UserRoundPlus aria-hidden />} aria-label={`Manage who can open ${p.title}`} onClick={() => openDialog({ type: 'share', pageId: p.id })}>Manage</Button>
  </li>
)
