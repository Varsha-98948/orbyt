import { Menu as MenuIcon, Plus, Search, Sparkle, X } from 'lucide-react'
import { Suspense, lazy, useEffect, useRef } from 'react'
import { useRoute, type Route } from '../lib/router'
import { useStore } from '../state/feedback'
import { customizingStore, drawerStore, openDialog } from '../state/ui'
import { useWorkspace } from '../state/workspace'
import { Button, IconButton } from '../ui/Button'
import { EmptyState, Skeleton } from '../ui/Feedback'
import { Link } from '../ui/Link'
import { HomeScreen } from '../screens/HomeScreen'
import { DialogHost } from './DialogHost'
import { ErrorBoundary } from './ErrorBoundary'
import { PageBar } from './PageBar'
import { Sidebar } from './Sidebar'

const PageScreen = lazy(() => import('../screens/PageScreen'))
const PagesScreen = lazy(() => import('../screens/PagesScreen'))
const AutomationsScreen = lazy(() => import('../screens/AutomationsScreen'))
const BlueprintsScreen = lazy(() => import('../screens/BlueprintsScreen'))
const InsightsScreen = lazy(() => import('../screens/InsightsScreen'))
const SettingsScreen = lazy(() => import('../screens/SettingsScreen'))

const TITLES: Record<Exclude<Route['name'], 'page' | 'reset-password'>, string> = {
  home: 'Home', pages: 'Pages', automations: 'Automations', blueprints: 'Blueprints', insights: 'Insights', settings: 'Settings', 'not-found': 'Not found',
}

export function Shell() {
  const route = useRoute()
  const { settings, pages, workspace } = useWorkspace()
  const main = useRef<HTMLElement>(null)
  const page = route.name === 'page' ? pages.find((p) => p.id === route.id) : undefined
  const title = page?.title ?? (route.name === 'page' ? 'Not found' : TITLES[route.name as keyof typeof TITLES])
  const place = route.name === 'page' ? route.id : route.name

  useEffect(() => {
    document.documentElement.dataset.mode = settings.active_mode
  }, [settings.active_mode])
  useEffect(() => {
    document.title = `${title} · ${workspace.name}`
  }, [title, workspace.name])
  useEffect(() => {
    main.current?.scrollTo(0, 0)
    customizingStore.set((c) => c && place === 'home')
    // The control that led here may be gone. Carry on from the new screen, not the top of the document.
    if (document.activeElement === document.body) main.current?.focus({ preventScroll: true })
  }, [place])

  return (
    <div className="shell">
      <a href="#main" className="skip-link" onClick={(e) => { e.preventDefault(); main.current?.focus() }}>Skip to content</a>
      <aside className="sidebar" aria-label="Sidebar"><Sidebar /></aside>
      <Drawer />
      <div className="column">
        <header className="topbar">
          <IconButton className="only-narrow" label="Open menu" icon={<MenuIcon />} onClick={() => drawerStore.set(true)} />
          {page ? <PageBar page={page} /> : <p className="topbar-title truncate">{title}</p>}
          <div className="topbar-end">
            <IconButton className="only-narrow" label="Search" icon={<Search />} onClick={() => openDialog({ type: 'palette' })} />
            <Button variant="ghost" className="ask-button" icon={<Sparkle aria-hidden />} onClick={() => openDialog({ type: 'assistant' })}><span>Ask Orbyt</span></Button>
            <Button variant={page ? 'secondary' : 'primary'} className="new-button" icon={<Plus aria-hidden />} onClick={() => openDialog({ type: 'new-page' })}><span>New page</span></Button>
          </div>
        </header>
        <main id="main" ref={main} tabIndex={-1}>
          <p className="visually-hidden" role="status">{title}</p>
          <ErrorBoundary inline key={place}>
            <Suspense fallback={<div className="screen"><Skeleton /></div>}>
              {route.name === 'home' && <HomeScreen />}
              {route.name === 'page' && (page ? <PageScreen key={page.id} page={page} /> : <PageMissing />)}
              {route.name === 'pages' && <PagesScreen view={route.view} />}
              {route.name === 'automations' && <AutomationsScreen view={route.view} />}
              {route.name === 'blueprints' && <BlueprintsScreen view={route.view} />}
              {route.name === 'insights' && <InsightsScreen />}
              {route.name === 'settings' && <SettingsScreen />}
              {route.name === 'not-found' && (
                <div className="screen"><EmptyState title="There’s nothing here" actions={<Link className="btn btn-secondary" to="/">Go to home</Link>}>The address may be mistyped, or the item was removed.</EmptyState></div>
              )}
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
      <DialogHost />
    </div>
  )
}

const PageMissing = () => (
  <div className="screen">
    <EmptyState title="This page isn’t available" actions={<><Link className="btn btn-secondary" to="/pages/trash">Look in the trash</Link><Link className="btn btn-ghost" to="/pages">All pages</Link></>}>
      It may be in the trash, or it belongs to another account.
    </EmptyState>
  </div>
)

function Drawer() {
  const open = useStore(drawerStore)
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 60.01rem)')
    const close = () => wide.matches && drawerStore.set(false)
    wide.addEventListener('change', close)
    return () => wide.removeEventListener('change', close)
  }, [])
  return (
    <dialog
      ref={ref} className="drawer" aria-label="Menu" onClose={() => drawerStore.set(false)}
      onMouseDown={(e) => { if (e.target === ref.current) drawerStore.set(false) }}
    >
      {open && (
        <>
          <Sidebar />
          <IconButton className="drawer-close" label="Close menu" icon={<X />} onClick={() => drawerStore.set(false)} />
        </>
      )}
    </dialog>
  )
}
