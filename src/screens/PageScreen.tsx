import { X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BlockEditor } from '../editor/BlockEditor'
import { ConflictNotice } from '../editor/ConflictNotice'
import { useDocument } from '../editor/useDocument'
import type { Page } from '../lib/types'
import { useStore } from '../state/feedback'
import { panelStore } from '../state/ui'
import { actions, workspaceStore } from '../state/workspace'
import { Button, IconButton } from '../ui/Button'
import { ErrorNotice, Skeleton, WarningNotice } from '../ui/Feedback'
import { Menu } from '../ui/Menu'
import { ModeTag } from '../ui/Mode'
import { PagePanel } from './PagePanel'
import './page.css'

const ICONS: [string, string][] = [
  ['📄', 'Document'], ['🪐', 'Planet'], ['🛠️', 'Tools'], ['🎯', 'Target'], ['📚', 'Books'], ['💡', 'Idea'], ['⚡', 'Energy'], ['📝', 'Note'], ['🚀', 'Rocket'], ['🧪', 'Experiment'], ['🔖', 'Bookmark'], ['🗂️', 'Folder'],
]

export default function PageScreen({ page }: { page: Page }) {
  const { doc, state } = useDocument(page.id)
  const panel = useStore(panelStore)
  // Being on a page means being in its mode.
  useEffect(() => {
    if (workspaceStore.get().settings.active_mode !== page.mode) void actions.setMode(page.mode)
  }, [page.id, page.mode])
  return (
    <div className={`page-layout${panel ? ' has-panel' : ''}`}>
      <article className="page">
        <header className="page-head">
          <IconPicker page={page} />
          <TitleField page={page} onLeave={() => document.querySelector<HTMLTextAreaElement>('textarea[data-block]')?.focus()} />
          <ModeTag mode={page.mode} />
        </header>
        {state.status === 'loading' && <Skeleton lines={6} label="Loading page" />}
        {state.status === 'error' && <ErrorNotice message={state.notFound ? 'This page was moved to the trash or deleted.' : `${state.loadError} The page isn’t shown, so nothing can be overwritten.`} onRetry={() => void doc.load()} />}
        {state.status === 'ready' && (
          <>
            {state.conflict && <ConflictNotice doc={doc} mine={state.blocks} theirs={state.conflict.blocks} />}
            {(state.save === 'error' || state.save === 'offline') && (
              <WarningNotice actions={<Button size="small" onClick={() => void doc.retry()}>Try again</Button>}>{state.save === 'offline' ? 'You’re offline. Keep writing: your text is kept on this device and saved when you’re back.' : `${state.saveError} Your text is kept on this device.`}</WarningNotice>
            )}
            <BlockEditor doc={doc} state={state} page={page} />
          </>
        )}
      </article>
      {panel && (
        <aside className="page-panel" aria-label="About this page">
          <IconButton className="page-panel-close" label="Close panel" icon={<X />} onClick={() => panelStore.set(null)} />
          <PagePanel page={page} tab={panel} blocks={state.blocks} />
        </aside>
      )}
    </div>
  )
}

function IconPicker({ page }: { page: Page }) {
  return (
    <Menu label="Page icon" trigger={(props) => <button type="button" className="page-emoji" aria-label={`Change icon, now ${ICONS.find(([i]) => i === page.icon)?.[1] ?? page.icon}`} {...props}>{page.icon}</button>}>
      <div className="icon-grid" role="none">
        {ICONS.map(([icon, name]) => (
          <button key={icon} type="button" role="menuitemradio" tabIndex={-1} aria-checked={icon === page.icon} aria-label={name} title={name} onClick={() => void actions.updatePage(page.id, { icon })}>{icon}</button>
        ))}
      </div>
    </Menu>
  )
}

function TitleField({ page, onLeave }: { page: Page; onLeave: () => void }) {
  const [value, setValue] = useState(page.title)
  const editing = useRef(false)
  const latest = useRef({ value, page })
  useLayoutEffect(() => { latest.current = { value, page } })
  const field = useRef<HTMLTextAreaElement>(null)

  useEffect(() => { if (!editing.current) setValue(page.title) }, [page.title])
  useLayoutEffect(() => {
    // A page that was just created is ready to be named.
    if (page.title === 'Untitled' && Date.now() - new Date(page.created_at).getTime() < 5000) field.current?.select()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const commit = () => {
    const { value: typed, page: now } = latest.current
    editing.current = false
    const title = typed.trim() || now.title
    setValue(title)
    if (title !== now.title) void actions.updatePage(now.id, { title }).then((ok) => { if (!ok) setValue(now.title) })
  }
  // Leaving the screen does not blur the field first.
  useEffect(() => () => {
    const { value: typed, page: now } = latest.current
    if (editing.current && typed.trim() && typed.trim() !== now.title) void actions.updatePage(now.id, { title: typed.trim() })
  }, [])
  return (
    <h1 className="page-title grow">
      <span className="grow-text" aria-hidden>{value}{'\u200b'}</span>
      <textarea
        ref={field} rows={1} aria-label="Page title" value={value} maxLength={200} spellCheck
        onChange={(e) => { editing.current = true; setValue(e.target.value.replace(/\n/g, ' ')) }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter' || (e.key === 'ArrowDown' && e.currentTarget.selectionStart === value.length)) {
            e.preventDefault()
            // Saves the title even when there is no text to move to yet, because the page is still loading.
            e.currentTarget.blur()
            onLeave()
          }
          if (e.key === 'Escape') { editing.current = false; setValue(page.title) }
        }}
      />
    </h1>
  )
}
