import { Menu as MenuIcon, Plus, Search, Sparkle, X } from 'lucide-react'
import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { keepWhatWasAsked } from '../lib/keep'
import { styleOf, wearTone } from '../lib/modes'
import { useRoute, type Route } from '../lib/router'
import { useStore } from '../state/feedback'
import { styleStore } from '../state/style'
import { customizingStore, drawerStore, openDialog, tourStore } from '../state/ui'
import { refresh, useWorkspace } from '../state/workspace'
import { SyncStatus } from '../offline/SyncStatus'
import StudyPad from '../study/StudyPad'
import { Backdrop } from '../ui/Backdrop'
import { Button, IconButton } from '../ui/Button'
import { ConfirmHost } from '../ui/Confirm'
import { FloatingMenu } from '../ui/Menu'
import { OrbytMark } from '../ui/Mode'
import { EmptyState, Skeleton } from '../ui/Feedback'
import { sunlight } from '../ui/sun'
import { Link } from '../ui/Link'
import { HomeScreen } from '../screens/HomeScreen'
import { DialogHost } from './DialogHost'
import { ErrorBoundary } from './ErrorBoundary'
import { PageBar, SharedPageBar } from './PageBar'
import { Notifications } from './Notifications'
import { Dock } from './Dock'
import { AccountMenu, Sidebar } from './Sidebar'

const loadPage = () => import('../screens/PageScreen')
const loadPages = () => import('../screens/PagesScreen')
const PageScreen = lazy(loadPage)
const SharedPageScreen = lazy(() => import('../screens/SharedPageScreen'))
const PagesScreen = lazy(loadPages)
const AutomationsScreen = lazy(() => import('../screens/AutomationsScreen'))
const SharedScreen = lazy(() => import('../screens/SharedScreen'))
const InsightsScreen = lazy(() => import('../screens/InsightsScreen'))
const SettingsScreen = lazy(() => import('../screens/SettingsScreen'))

const Tour = lazy(() => import('../help/Tour'))

const TITLES: Record<Exclude<Route['name'], 'page' | 'reset-password' | 'linked-page' | 'download'>, string> = {
  home: 'Home', pages: 'Pages', shared: 'Shared', automations: 'Automations', insights: 'Insights', settings: 'Settings', 'not-found': 'Not found',
}

export function Shell() {
  const route = useRoute()
  const { settings, pages, shared, modes, workspace, notifications, user } = useWorkspace()
  const dock = !useStore(styleStore).bar
  const unread = notifications.filter((n) => !n.read_at).length
  const main = useRef<HTMLElement>(null)
  const touring = useStore(tourStore) !== null
  const [scrolled, setScrolled] = useState(false)
  const page = route.name === 'page' ? pages.find((p) => p.id === route.id) : undefined
  const theirs = route.name === 'page' && !page ? shared.find((p) => p.id === route.id) : undefined
  const title = (page ?? theirs)?.title ?? (route.name === 'page' ? 'Not found' : TITLES[route.name as keyof typeof TITLES])
  const place = route.name === 'page' ? route.id : route.name

  const { tone } = styleOf(modes, settings.active_mode)

  // Before anything is painted, so a change of mode is one change.
  useLayoutEffect(() => { wearTone(tone) }, [tone])
  useEffect(() => void keepWhatWasAsked(), [])
  // Fetched ahead, so that writing still works when the connection goes before the first page was opened.
  useEffect(() => {
    const timer = setTimeout(() => void Promise.allSettled([loadPage(), loadPages()]), 1500)
    return () => clearTimeout(timer)
  }, [])
  useEffect(() => {
    document.title = `${unread ? `(${unread}) ` : ''}${title} · ${workspace.name}`
  }, [title, workspace.name, unread])
  useEffect(() => {
    main.current?.scrollTo(0, 0)
    setScrolled(false)
    customizingStore.set((c) => c && place === 'home')
    // The control that led here may be gone. Carry on from the new screen, not the top of the document.
    if (document.activeElement === document.body) main.current?.focus({ preventScroll: true })
  }, [place])

  return (
    <div className="shell" data-scrolled={scrolled || undefined} style={sunlight()}>
      <Backdrop />
      <a href="#main" className="skip-link" onClick={(e) => { e.preventDefault(); main.current?.focus() }}>Skip to content</a>
      {!dock && <><aside className="sidebar sky" aria-label="Sidebar"><Sidebar /></aside><Drawer /></>}
      <div className="column">
        <header className="topbar sky">
          {dock ? <Link to="/" className="home-mark" aria-label={`${workspace.name}, home`} title={workspace.name}><OrbytMark /></Link>
            : <IconButton className="only-narrow menu-button" data-news={unread > 0 || undefined} label="Open menu" icon={<MenuIcon />} onClick={() => drawerStore.set(true)} />}
          {page ? <PageBar page={page} /> : theirs ? <SharedPageBar page={theirs} /> : <p className="topbar-title truncate">{title}</p>}
          <div className="topbar-end">
            {!dock && <IconButton className="only-narrow" label="Search" icon={<Search />} onClick={() => openDialog({ type: 'palette' })} />}
            <SyncStatus />
            <Notifications />
            <Button variant="ghost" className="ask-button" icon={<Sparkle aria-hidden />} onClick={() => openDialog({ type: 'assistant' })}><span>Ask Orbyt</span></Button>
            <Button variant={page || theirs ? 'secondary' : 'primary'} className="new-button" icon={<Plus aria-hidden />} onClick={() => openDialog({ type: 'new-page' })}><span>New page</span></Button>
            {dock && <AccountMenu small name={user.name || user.email} email={user.email} />}
          </div>
        </header>
        <main id="main" ref={main} tabIndex={-1} className={route.name === 'home' ? 'on-sky' : 'lit'}
          // The two limits are apart, because the bar gives its height to the content when it shrinks.
          onScroll={(e) => { if (e.target === e.currentTarget) { const { scrollTop } = e.currentTarget; setScrolled((s) => scrollTop > (s ? 20 : 56)) } }}
        >
          <p className="visually-hidden" role="status">{title}</p>
          <ErrorBoundary inline key={place}>
            <Suspense fallback={<div className="screen"><Skeleton /></div>}>
              {route.name === 'home' && <HomeScreen />}
              {route.name === 'page' && (page ? <PageScreen key={page.id} page={page} /> : theirs ? <SharedPageScreen key={theirs.id} page={theirs} /> : <PageMissing key={route.id} />)}
              {route.name === 'pages' && <PagesScreen view={route.view} />}
              {route.name === 'shared' && <SharedScreen />}
              {route.name === 'automations' && <AutomationsScreen view={route.view} />}
              {route.name === 'insights' && <InsightsScreen />}
              {route.name === 'settings' && <SettingsScreen />}
              {route.name === 'not-found' && (
                <div className="screen"><EmptyState title="There’s nothing here" actions={<Link className="btn btn-secondary" to="/">Go to home</Link>}>The address may be mistyped, or the item was removed.</EmptyState></div>
              )}
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
      {dock && <Dock />}
      <DialogHost />
      <ConfirmHost />
      <FloatingMenu />
      <StudyPad />
      {touring && <Suspense fallback={null}><Tour /></Suspense>}
    </div>
  )
}

function PageMissing() {
  const { user } = useWorkspace()
  const [asked, setAsked] = useState(false)
  // It may have been shared after this workspace was opened.
  useEffect(() => void refresh('shared').then(() => setAsked(true)), [])
  if (!asked) return <div className="screen"><Skeleton lines={6} label="Loading page" /></div>
  return (
    <div className="screen">
      <EmptyState
        title="This page isn’t available"
        actions={<>{!user.emailVerified && <Link className="btn btn-primary" to="/settings">Confirm your email</Link>}<Link className="btn btn-secondary" to="/pages/trash">Look in the trash</Link><Link className="btn btn-ghost" to="/pages">All pages</Link></>}
      >
        {user.emailVerified ? `It may be in the trash, or not shared with ${user.email}.` : `If someone shared it with ${user.email}, confirm that address in Settings first. Otherwise it may be in the trash.`}
      </EmptyState>
    </div>
  )
}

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
      ref={ref} className="drawer sky" aria-label="Menu" onClose={() => drawerStore.set(false)}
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
