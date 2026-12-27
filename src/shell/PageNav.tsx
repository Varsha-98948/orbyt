import { ChevronRight, Ellipsis, Pin, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { pagePath } from '../lib/router'
import type { Page, SharedPage } from '../lib/types'
import { drawerStore, openDialog } from '../state/ui'
import { IconButton } from '../ui/Button'
import { Link } from '../ui/Link'
import { pageMenu, sharedPageMenu } from './things'

export function PageGroup({ label, pages, openPage }: { label: string; pages: Page[]; openPage: string | null }) {
  return (
    <section className="nav-group nav-pinned">
      <h2>{label}</h2>
      <ul>
        {pages.slice(0, 12).map((p) => (
          <li key={p.id}><PageLink page={p} current={p.id === openPage} /></li>
        ))}
      </ul>
    </section>
  )
}

export function SharedGroup({ pages, openPage }: { pages: SharedPage[]; openPage: string | null }) {
  return (
    <section className="nav-group nav-pinned">
      <h2>From friends</h2>
      <ul>{pages.slice(0, 12).map((p) => <li key={p.id}><PageLink shared={p} current={p.id === openPage} /></li>)}</ul>
      {!pages.length && <p className="nav-empty">Nothing from friends yet.</p>}
      {pages.length > 12 && <Link className="nav-item nav-page" to="/shared">All {pages.length}</Link>}
    </section>
  )
}

type Listed = { page: Page; shared?: undefined } | { shared: SharedPage; page?: undefined }
/** A page in a list. Right-click, or press “more”, for everything that can be done with it. */
function PageLink({ page, shared, current }: Listed & { current: boolean }) {
  const p = page ?? shared
  const menu = page ? pageMenu(page) : sharedPageMenu(shared)
  return (
    <span className="nav-row">
      <Link to={pagePath(p.id)} className="nav-item nav-page" aria-current={current ? 'page' : undefined} onContextMenu={menu}>
        <span className="page-icon" aria-hidden>{p.icon}</span><span className="truncate">{p.title}</span>
        {page?.pinned && <Pin className="nav-pin is-pin" aria-label="Pinned" />}
      </Link>
      <button type="button" className="nav-more" aria-label={`More for ${p.title}`} title="More" onClick={menu}><Ellipsis aria-hidden /></button>
    </span>
  )
}

export function PageTree({ label, pages, openPage }: { label: string; pages: Page[]; openPage: string | null }) {
  const children = useMemo(() => {
    const ids = new Set(pages.map((p) => p.id))
    const map = new Map<string | null, Page[]>()
    for (const p of pages) {
      // A page whose parent is in another mode starts its own branch here.
      const parent = p.parent_page_id && ids.has(p.parent_page_id) ? p.parent_page_id : null
      map.set(parent, [...(map.get(parent) ?? []), p])
    }
    for (const list of map.values()) list.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }))
    return map
  }, [pages])
  const ancestors = useMemo(() => {
    const byId = new Map(pages.map((p) => [p.id, p]))
    const out = new Set<string>()
    for (let p = byId.get(openPage ?? ''); p?.parent_page_id && !out.has(p.parent_page_id); p = byId.get(p.parent_page_id)) out.add(p.parent_page_id)
    return out
  }, [pages, openPage])
  const [toggled, setToggled] = useState<Record<string, boolean>>({})

  const branch = (parent: string | null) => (
    <ul>
      {(children.get(parent) ?? []).map((p) => {
        const nested = children.has(p.id)
        const open = toggled[p.id] ?? ancestors.has(p.id)
        return (
          <li key={p.id}>
            <div className="tree-row">
              <PageLink page={p} current={p.id === openPage} />
              {nested && (
                <button
                  type="button" className="tree-toggle" aria-expanded={open} aria-label={`Pages inside ${p.title}`}
                  onClick={() => setToggled((t) => ({ ...t, [p.id]: !open }))}
                ><ChevronRight aria-hidden /></button>
              )}
            </div>
            {nested && open && branch(p.id)}
          </li>
        )
      })}
    </ul>
  )
  return (
    <section className="nav-group">
      <h2>{label}<IconButton size="small" label="New page" icon={<Plus />} onClick={() => { drawerStore.set(false); openDialog({ type: 'new-page' }) }} /></h2>
      {pages.length ? branch(null) : <p className="nav-empty">No pages in this mode yet.</p>}
    </section>
  )
}
