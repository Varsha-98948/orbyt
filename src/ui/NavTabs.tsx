import type { ReactNode } from 'react'
import { Link } from './Link'
import { useGlide } from './motion'

/** Tabs that are separate addresses. */
export function NavTabs({ label, tabs }: { label: string; tabs: { to: string; label: ReactNode; current: boolean }[] }) {
  const ref = useGlide<HTMLElement>('[aria-current]')
  return (
    <nav ref={ref} aria-label={label} className="tabs nav-tabs">
      <i className="glide" aria-hidden />
      {tabs.map((t) => <Link key={t.to} to={t.to} aria-current={t.current ? 'page' : undefined}>{t.label}</Link>)}
    </nav>
  )
}
