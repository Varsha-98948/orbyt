import { Bell, CheckCheck, CircleAlert, Eraser } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { timeAgo } from '../lib/dates'
import { navigate, pagePath } from '../lib/router'
import type { Notification } from '../lib/types'
import { drawerStore, openDialog } from '../state/ui'
import { actions, checkNews, useWorkspace } from '../state/workspace'
import { Button, IconButton } from '../ui/Button'
import { Count } from '../ui/Feedback'
import { placeNear } from '../ui/Menu'
import { Sign } from '../ui/Mode'

/** The server keeps facts. This is where they become sentences. */
function wording({ kind, data }: Notification): { text: string; about?: string; icon: string | null } {
  const page = `“${data.title}”`
  switch (kind) {
    case 'invite': return { text: `${data.person} shared ${page} with you`, about: data.role === 'edit' ? 'You can edit it' : 'You can read it', icon: data.icon ?? '📄' }
    case 'mode_invite': return { text: `${data.person} shared the ${data.title} mode with you`, about: data.role === 'edit' ? 'You can edit every page in it' : 'You can read every page in it', icon: data.symbol ?? '' }
    case 'mode_opened': return { text: `${data.person} opened your ${data.title} mode`, icon: data.symbol ?? '' }
    case 'opened': return { text: `${data.person} opened ${page}`, icon: data.icon ?? '📄' }
    case 'edited': return { text: `${data.person} edited ${page}`, icon: data.icon ?? '📄' }
    case 'deadline': return { text: `${page} is due today`, icon: '⏰' }
    case 'run_failed': return { text: `“${data.name}” didn’t finish`, about: data.message, icon: null }
  }
}

function open(n: Notification, deadlines: ReturnType<typeof useWorkspace>['deadlines']) {
  drawerStore.set(false)
  if (n.kind === 'deadline') {
    const deadline = deadlines.find((d) => d.id === n.data.deadline_id)
    return deadline ? openDialog({ type: 'deadline', deadline }) : navigate('/')
  }
  if (n.kind === 'mode_invite' || n.kind === 'mode_opened') return navigate('/shared')
  navigate(n.kind === 'run_failed' ? '/automations/history' : pagePath(n.data.page_id!))
}

/** A bell that opens a list of news. */
export function Notifications({ className = '' }: { className?: string }) {
  const { notifications, deadlines, user } = useWorkspace()
  const [shown, setShown] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const id = useId()
  const unread = notifications.filter((n) => !n.read_at).length

  const close = (refocus = true) => {
    setShown(false)
    if (refocus) button.current?.focus()
  }
  useLayoutEffect(() => {
    if (!shown || !panel.current) return
    panel.current.showPopover?.()
    placeNear(panel.current, button.current!.getBoundingClientRect(), 'end')
    panel.current.focus({ preventScroll: true })
  }, [shown, notifications.length])
  useEffect(() => {
    if (!shown) return
    void checkNews()
    const away = (e: Event) => { if (!panel.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setShown(false) }
    document.addEventListener('pointerdown', away, true)
    document.addEventListener('focusin', away)
    window.addEventListener('resize', away)
    return () => {
      document.removeEventListener('pointerdown', away, true)
      document.removeEventListener('focusin', away)
      window.removeEventListener('resize', away)
    }
  }, [shown])

  return (
    <span className={`bell ${className}`}>
      <IconButton
        ref={button} label={unread ? `Notifications, ${unread} new` : 'Notifications'} title="Notifications" icon={<Bell key={unread} className={unread ? 'is-ringing' : ''} />}
        aria-expanded={shown} aria-controls={shown ? id : undefined} onClick={() => setShown((s) => !s)}
      />
      <span aria-hidden><Count value={unread} /></span>
      {shown && (
        <div ref={panel} id={id} popover="manual" role="dialog" aria-label="Notifications" tabIndex={-1} className="menu news" onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') close() }}>
          <div className="news-head">
            <h2>Notifications</h2>
            {unread > 0 && <Button size="small" variant="ghost" icon={<CheckCheck aria-hidden />} onClick={() => { panel.current?.focus(); void actions.readNotifications() }}>Mark all read</Button>}
            {unread < notifications.length && <IconButton size="small" label="Clear read ones" icon={<Eraser />} onClick={() => { panel.current?.focus(); void actions.clearNotifications() }} />}
          </div>
          {notifications.length ? (
            <ul>
              {notifications.map((n) => {
                const { text, about, icon } = wording(n)
                return (
                  <li key={n.id}>
                    <button type="button" className={`news-item${n.read_at ? '' : ' is-new'}`} onClick={() => { close(); if (!n.read_at) void actions.readNotifications([n.id]); open(n, deadlines) }}>
                      <span className="page-icon" aria-hidden>{n.data.symbol ? <Sign tone={n.data.tone ?? 'silver'} symbol={n.data.symbol} /> : icon ?? <CircleAlert />}</span>
                      <span><b>{text}</b><small>{about ? `${about} · ` : ''}{timeAgo(n.created_at)}</small></span>
                      {!n.read_at && <i><span className="visually-hidden">New</span></i>}
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="news-empty">{user.emailVerified ? 'All quiet. You’ll hear here when someone shares a page with you, edits one of yours, or something is due.' : 'All quiet. Confirm your email in Settings to hear when someone shares a page with you.'}</p>
          )}
        </div>
      )}
    </span>
  )
}
