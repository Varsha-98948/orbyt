import { ChartNoAxesColumn, ChevronRight, ChevronsUpDown, FileText, House, LogOut, Monitor, Moon, Palette, PanelLeft, Plus, Search, Settings, Sun, Workflow, type LucideIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { MOD } from '../lib/commands'
import { pagePath, useRoute, type Route } from '../lib/router'
import type { Page, SharedPage } from '../lib/types'
import { useStore } from '../state/feedback'
import { signOut } from '../state/session'
import { drawerStore, openDialog, themeStore } from '../state/ui'
import { useWorkspace } from '../state/workspace'
import { IconButton } from '../ui/Button'
import { Link } from '../ui/Link'
import { Menu, MenuDivider, MenuItem, MenuLabel } from '../ui/Menu'
import { ModeSwitch, OrbytMark } from '../ui/Mode'
import { useGlide } from '../ui/motion'
import { changeTheme } from '../ui/reveal'

const NAV: Record<string, { to: string; icon: LucideIcon; route: Route['name'][] }> = {
  nav_home: { to: '/', icon: House, route: ['home'] },
  nav_pages: { to: '/pages', icon: FileText, route: ['pages'] },
  nav_automations: { to: '/automations', icon: Workflow, route: ['automations'] },
  nav_analytics: { to: '/insights', icon: ChartNoAxesColumn, route: ['insights'] },
  nav_settings: { to: '/settings', icon: Settings, route: ['settings'] },
}

export function Sidebar() {
  const { settings, workspace, pages, shared, user } = useWorkspace()
  const route = useRoute()
  const mode = settings.active_mode
  const openPage = route.name === 'page' ? route.id : null
  const inMode = useMemo(() => pages.filter((p) => p.mode === mode), [pages, mode])
  const pinned = pages.filter((p) => p.pinned)
  const nav = useGlide<HTMLElement>('.nav-item[aria-current]:not(.nav-pinned *)')

  return (
    <div
      className="sidebar-content"
      // Following a link closes the drawer on small screens.
      onClick={(e) => { if ((e.target as HTMLElement).closest('a')) drawerStore.set(false) }}
    >
      <Link to="/" className="brand">
        <OrbytMark />
        <span className="truncate">{workspace.name}</span>
      </Link>

      <ModeSwitch onAdd={() => drawerStore.set(false)} />

      <button type="button" className="search-button" onClick={() => { drawerStore.set(false); openDialog({ type: 'palette' }) }}>
        <Search aria-hidden /><span>Search</span><span className="keys" aria-hidden><kbd>{MOD}</kbd><kbd>K</kbd></span>
      </button>

      <nav aria-label="Workspace" className="nav" ref={nav}>
        <i className="glide" aria-hidden />
        {settings.sidebar_preferences.sections.filter((s) => s.visible).map((s) => {
          if (s.id === 'pages_tree') return <PageTree key={s.id} label={s.label} pages={inMode} openPage={openPage} />
          if (s.id === 'quick_pinned') return pinned.length > 0 && <PageGroup key={s.id} label={s.label} pages={pinned} openPage={openPage} />
          const item = NAV[s.id]
          if (!item) return null
          const current = item.route.includes(route.name)
          return (
            <Link key={s.id} to={item.to} className="nav-item" aria-current={current ? 'page' : undefined}>
              <item.icon aria-hidden /><span className="truncate">{s.label}</span>
            </Link>
          )
        })}
        {shared.length > 0 && <SharedGroup pages={shared} openPage={openPage} />}
      </nav>

      <AccountMenu name={user.name || user.email} email={user.email} />
    </div>
  )
}

function PageGroup({ label, pages, openPage }: { label: string; pages: Page[]; openPage: string | null }) {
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

function SharedGroup({ pages, openPage }: { pages: SharedPage[]; openPage: string | null }) {
  return (
    <section className="nav-group nav-pinned">
      <h2>Shared with me</h2>
      <ul>{pages.slice(0, 12).map((p) => <li key={p.id}><PageLink page={p} current={p.id === openPage} /></li>)}</ul>
      {pages.length > 12 && <Link className="nav-item nav-page" to="/pages">All {pages.length}</Link>}
    </section>
  )
}

const PageLink = ({ page, current }: { page: Pick<Page, 'id' | 'icon' | 'title'>; current: boolean }) => (
  <Link to={pagePath(page.id)} className="nav-item nav-page" aria-current={current ? 'page' : undefined}>
    <span className="page-icon" aria-hidden>{page.icon}</span><span className="truncate">{page.title}</span>
  </Link>
)

function PageTree({ label, pages, openPage }: { label: string; pages: Page[]; openPage: string | null }) {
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

function AccountMenu({ name, email }: { name: string; email: string }) {
  const theme = useStore(themeStore)
  return (
    <Menu
      label="Account"
      trigger={(props) => (
        <button type="button" className="account" {...props}>
          <span className="avatar" aria-hidden>{name.slice(0, 1).toUpperCase()}</span>
          <span className="truncate"><strong>{name}</strong>{name !== email && <small>{email}</small>}</span>
          <ChevronsUpDown aria-hidden />
        </button>
      )}
    >
      <MenuItem icon={<Palette aria-hidden />} onSelect={() => { drawerStore.set(false); openDialog({ type: 'look' }) }}>Themes</MenuItem>
      <MenuDivider />
      <MenuLabel>Brightness</MenuLabel>
      <MenuItem icon={<Monitor aria-hidden />} checked={theme === 'system'} onSelect={() => changeTheme('system')}>Match device</MenuItem>
      <MenuItem icon={<Sun aria-hidden />} checked={theme === 'light'} onSelect={() => changeTheme('light')}>Light</MenuItem>
      <MenuItem icon={<Moon aria-hidden />} checked={theme === 'dark'} onSelect={() => changeTheme('dark')}>Dark</MenuItem>
      <MenuDivider />
      <MenuItem icon={<PanelLeft aria-hidden />} onSelect={() => { drawerStore.set(false); openDialog({ type: 'sidebar' }) }}>Customise sidebar</MenuItem>
      <MenuItem icon={<LogOut aria-hidden />} onSelect={() => { drawerStore.set(false); void signOut() }}>Sign out</MenuItem>
    </Menu>
  )
}
