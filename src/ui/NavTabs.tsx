import { Link } from './Link'

/** Tabs that are separate addresses. */
export const NavTabs = ({ label, tabs }: { label: string; tabs: { to: string; label: string; current: boolean }[] }) => (
  <nav aria-label={label} className="tabs nav-tabs">
    {tabs.map((t) => <Link key={t.to} to={t.to} aria-current={t.current ? 'page' : undefined}>{t.label}</Link>)}
  </nav>
)
