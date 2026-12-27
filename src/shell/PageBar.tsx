import { CopyPlus, Ellipsis, FilePlus2, History, Link2, LogOut, MessagesSquare, PanelRight, Pin, PinOff, Redo2, Trash2, Undo2, UserRoundPlus } from 'lucide-react'
import { Fragment, useEffect, useMemo } from 'react'
import { SaveStatus } from '../editor/SaveStatus'
import { useDocument } from '../editor/useDocument'
import { pagePath } from '../lib/router'
import { errorMessage } from '../lib/http'
import { keepCopy } from '../lib/keep'
import type { Page, SharedPage } from '../lib/types'
import { toastError, useStore } from '../state/feedback'
import { openDialog, panelStore } from '../state/ui'
import { actions, useWorkspace } from '../state/workspace'
import { openPad } from '../study/pad'
import { Button, IconButton } from '../ui/Button'
import { Link } from '../ui/Link'
import { Menu, MenuDivider, MenuItem } from '../ui/Menu'

/** Undo and redo for everything done on the page. Ctrl+Z does the same, unless another field or a dialog wants it. */
function Steps({ doc, state }: ReturnType<typeof useDocument>) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase()
      if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey || (key !== 'z' && key !== 'y')) return
      if ((e.target as Element).closest('input, select, [contenteditable], textarea:not([data-cell])') || document.querySelector('dialog[open]')) return
      e.preventDefault()
      if (key === 'y' || e.shiftKey) doc.redo()
      else doc.undo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [doc])
  return (
    <div className="undo" role="group" aria-label="Undo and redo">
      <IconButton label="Undo" title="Undo (Ctrl+Z)" icon={<Undo2 />} disabled={!state.canUndo} onClick={() => doc.undo()} />
      <IconButton label="Redo" title="Redo (Ctrl+Y)" icon={<Redo2 />} disabled={!state.canRedo} onClick={() => doc.redo()} />
    </div>
  )
}

/** Where the page sits, whether it is saved, and what can be done with it. */
export function PageBar({ page }: { page: Page }) {
  const { pages } = useWorkspace()
  const { doc, state } = useDocument(page.id)
  const panel = useStore(panelStore)
  const parents = useMemo(() => {
    const byId = new Map(pages.map((p) => [p.id, p]))
    const out: Page[] = []
    for (let p = byId.get(page.parent_page_id ?? ''); p && !out.includes(p); p = byId.get(p.parent_page_id ?? '')) out.unshift(p)
    return out
  }, [pages, page.parent_page_id])
  const ready = state.status === 'ready'

  return (
    <>
      <nav aria-label="Location" className="crumbs">
        <ol>
          <li className="crumb-parent"><Link to="/pages">Pages</Link></li>
          {parents.map((p) => <Fragment key={p.id}><li className="crumb-parent"><Link className="truncate" to={pagePath(p.id)}>{p.title}</Link></li></Fragment>)}
          <li aria-current="page" className="truncate">{page.title}</li>
        </ol>
      </nav>
      <SaveStatus state={state} />
      <Steps doc={doc} state={state} />
      <div className="page-actions">
        <Button variant="ghost" className="share-button" icon={<UserRoundPlus aria-hidden />} title={page.shared ? 'Other people can open this page' : 'Share this page'} onClick={() => openDialog({ type: 'share', pageId: page.id })}><span>{page.shared ? 'Shared' : 'Share'}</span></Button>
        <IconButton className="only-wide study-button" label="Study with ChatGPT" icon={<MessagesSquare />} disabled={!ready} onClick={() => void openPad(page.id)} />
        <IconButton
          className="only-roomy pin-button" label={page.pinned ? 'Pinned. Unpin this page' : 'Pin this page'} aria-pressed={page.pinned} icon={<Pin />}
          onClick={() => void actions.togglePin(page)}
        />
        <IconButton className="only-roomy" label="Page details" aria-pressed={panel !== null} icon={<PanelRight />} onClick={() => panelStore.set(panel ? null : 'references')} />
        <Menu label="Page actions" align="end" trigger={(props) => <IconButton label="Page actions" icon={<Ellipsis />} {...props} />}>
          <MenuItem icon={page.pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />} onSelect={() => void actions.togglePin(page)}>{page.pinned ? 'Unpin' : 'Pin'}</MenuItem>
          <MenuItem icon={<UserRoundPlus aria-hidden />} onSelect={() => openDialog({ type: 'share', pageId: page.id })}>Share</MenuItem>
          <MenuItem icon={<MessagesSquare aria-hidden />} disabled={!ready} onSelect={() => void openPad(page.id)}>Study with ChatGPT</MenuItem>
          <MenuItem icon={<FilePlus2 aria-hidden />} onSelect={() => openDialog({ type: 'new-page', parentId: page.id })}>New sub-page</MenuItem>
          <MenuItem icon={<Link2 aria-hidden />} onSelect={() => panelStore.set('references')}>What links here</MenuItem>
          <MenuItem icon={<PanelRight aria-hidden />} onSelect={() => panelStore.set('details')}>Details</MenuItem>
          <MenuItem icon={<History aria-hidden />} disabled={!ready} onSelect={() => openDialog({ type: 'history', pageId: page.id })}>History</MenuItem>
          <MenuDivider />
          <MenuItem icon={<Trash2 aria-hidden />} danger onSelect={() => void actions.trashPage(page)}>Move to trash</MenuItem>
        </Menu>
      </div>
    </>
  )
}

/** The same for a page that belongs to someone else. */
export function SharedPageBar({ page }: { page: SharedPage }) {
  const { doc, state } = useDocument(page.id)
  const ready = state.status === 'ready'
  const edits = page.role === 'edit'
  return (
    <>
      <nav aria-label="Location" className="crumbs">
        <ol>
          <li className="crumb-parent"><Link to="/shared">Shared</Link></li>
          <li aria-current="page" className="truncate">{page.title}</li>
        </ol>
      </nav>
      {edits ? <><SaveStatus state={state} /><Steps doc={doc} state={state} /></> : <span className="badge">Read only</span>}
      <div className="page-actions">
        {edits && <IconButton className="only-wide study-button" label="Study with ChatGPT" icon={<MessagesSquare />} disabled={!ready} onClick={() => void openPad(page.id)} />}
        <Menu label="Page actions" align="end" trigger={(props) => <IconButton label="Page actions" icon={<Ellipsis />} {...props} />}>
          {edits && <MenuItem icon={<MessagesSquare aria-hidden />} disabled={!ready} onSelect={() => void openPad(page.id)}>Study with ChatGPT</MenuItem>}
          <MenuItem icon={<CopyPlus aria-hidden />} disabled={!ready} onSelect={() => void keepCopy({ ...page, blocks: state.blocks }).catch((err) => toastError(errorMessage(err)))}>Save a copy</MenuItem>
          <MenuDivider />
          <MenuItem icon={<LogOut aria-hidden />} danger onSelect={() => void actions.leaveSharedPage(page)}>Take off my list</MenuItem>
        </Menu>
      </div>
    </>
  )
}
