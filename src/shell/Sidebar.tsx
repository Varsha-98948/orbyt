import { ChartNoAxesColumn, ChevronsUpDown, CircleQuestionMark, FileText, House, LogOut, Monitor, MonitorDown, Moon, PanelLeft, Search, Settings, SlidersHorizontal, Sparkle, Sun, Workflow, type LucideIcon } from 'lucide-react'
import { useMemo } from 'react'
import { MOD } from '../lib/commands'
import { navigate, useRoute, type Route } from '../lib/router'
import { isDesktop } from '../lib/platform'
import { useStore } from '../state/feedback'
import { signOut } from '../state/session'
import { drawerStore, openDialog, themeStore } from '../state/ui'
import { useWorkspace } from '../state/workspace'
import { IconButton } from '../ui/Button'
import { Link } from '../ui/Link'
import { Notifications } from './Notifications'
import { PageGroup, PageTree, SharedGroup } from './PageNav'
import { Menu, MenuDivider, MenuItem, MenuLabel } from '../ui/Menu'
import { ModeSwitch, OrbytMark, useInShared } from '../ui/Mode'
import { modeMenu } from './things'
import { useGlide } from '../ui/motion'
import { changeTheme } from '../ui/reveal'

export const NAV: Record<string, { to: string; icon: LucideIcon; route: Route['name'][] }> = {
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
  const inShared = useInShared()
  const inMode = useMemo(() => pages.filter((p) => p.mode === mode), [pages, mode])
  const pinned = pages.filter((p) => p.pinned)
  const nav = useGlide<HTMLElement>('.nav-item[aria-current]:not(.nav-pinned *)')

  return (
    <div
      className="sidebar-content"
      // Following a link closes the drawer on small screens.
      onClick={(e) => { if ((e.target as HTMLElement).closest('a')) drawerStore.set(false) }}
    >
      <div className="sidebar-top">
        <Link to="/" className="brand">
          <OrbytMark />
          <span className="truncate">{workspace.name}</span>
        </Link>
        <Notifications className="only-narrow" />
      </div>

      <ModeSwitch onAdd={() => drawerStore.set(false)} modeMenu={modeMenu} />

      <button type="button" className="search-button" onClick={() => { drawerStore.set(false); openDialog({ type: 'palette' }) }}>
        <Search aria-hidden /><span>Search</span><span className="keys" aria-hidden><kbd>{MOD}</kbd><kbd>K</kbd></span>
      </button>

      <button type="button" className="search-button only-narrow" onClick={() => { drawerStore.set(false); openDialog({ type: 'assistant' }) }}><Sparkle aria-hidden /><span>Ask Orbyt</span></button>

      <nav aria-label="Workspace" className="nav" ref={nav}>
        <i className="glide" aria-hidden />
        {settings.sidebar_preferences.sections.filter((s) => s.visible).map((s) => {
          if (s.id === 'pages_tree') return inShared ? <SharedGroup key={s.id} pages={shared} openPage={openPage} /> : <PageTree key={s.id} label={s.label} pages={inMode} openPage={openPage} />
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
      </nav>

      <div className="sidebar-foot">
        <AccountMenu name={user.name || user.email} email={user.email} />
        <IconButton label="Help" title="Help (?)" icon={<CircleQuestionMark />} onClick={() => { drawerStore.set(false); openDialog({ type: 'help' }) }} />
      </div>
    </div>
  )
}

export function AccountMenu({ name, email, small }: { name: string; email: string; small?: boolean }) {
  const theme = useStore(themeStore)
  return (
    <Menu
      label="Account" align={small ? 'end' : 'start'}
      trigger={(props) => (
        small ? <button type="button" className="account-dot" aria-label="Account" title={email} {...props}><span className="avatar" aria-hidden>{name.slice(0, 1).toUpperCase()}</span></button> : <button type="button" className="account" {...props}>
          <span className="avatar" aria-hidden>{name.slice(0, 1).toUpperCase()}</span>
          <span className="truncate"><strong>{name}</strong>{name !== email && <small>{email}</small>}</span>
          <ChevronsUpDown aria-hidden />
        </button>
      )}
    >
      <MenuItem icon={<SlidersHorizontal aria-hidden />} onSelect={() => { drawerStore.set(false); openDialog({ type: 'look' }) }}>Make it yours</MenuItem>
      <MenuItem icon={<Settings aria-hidden />} onSelect={() => { drawerStore.set(false); navigate('/settings') }}>Settings</MenuItem>
      {!isDesktop && <MenuItem icon={<MonitorDown aria-hidden />} onSelect={() => { drawerStore.set(false); navigate('/download') }}>Get the desktop app</MenuItem>}
      {small && <MenuItem icon={<CircleQuestionMark aria-hidden />} onSelect={() => openDialog({ type: 'help' })}>Help</MenuItem>}
      <MenuDivider />
      <MenuLabel>Brightness</MenuLabel>
      <MenuItem icon={<Monitor aria-hidden />} checked={theme === 'system'} onSelect={() => changeTheme('system')}>Match device</MenuItem>
      <MenuItem icon={<Sun aria-hidden />} checked={theme === 'light'} onSelect={() => changeTheme('light')}>Light</MenuItem>
      <MenuItem icon={<Moon aria-hidden />} checked={theme === 'dark'} onSelect={() => changeTheme('dark')}>Dark</MenuItem>
      <MenuDivider />
      <MenuItem icon={<PanelLeft aria-hidden />} onSelect={() => { drawerStore.set(false); openDialog({ type: 'sidebar' }) }}>Change what’s in the bar</MenuItem>
      <MenuItem icon={<LogOut aria-hidden />} onSelect={() => { drawerStore.set(false); void signOut() }}>Sign out</MenuItem>
    </Menu>
  )
}
