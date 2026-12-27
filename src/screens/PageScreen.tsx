import { X } from 'lucide-react'
import { useEffect } from 'react'
import { useDocument, useLiveSync } from '../editor/useDocument'
import type { Page } from '../lib/types'
import { useStore } from '../state/feedback'
import { panelStore } from '../state/ui'
import { actions, useWorkspace, workspaceStore } from '../state/workspace'
import { IconButton } from '../ui/Button'
import { ModeTag } from '../ui/Mode'
import { PageBody } from './PageBody'
import { IconPicker, TitleField } from './PageHead'
import { PagePanel } from './PagePanel'
import './page.css'

export default function PageScreen({ page }: { page: Page }) {
  const { doc, state } = useDocument(page.id)
  const panel = useStore(panelStore)
  // Being on a page means being in its mode.
  useEffect(() => {
    if (workspaceStore.get().settings.active_mode !== page.mode) void actions.setMode(page.mode)
  }, [page.id, page.mode])
  const friends = useWorkspace().modes.find((m) => m.name === page.mode)?.shared
  useLiveSync(doc, page.shared === true || friends === true)
  const change = (changes: Parameters<typeof actions.updatePage>[1]) => actions.updatePage(page.id, changes)
  return (
    <div className={`page-layout${panel ? ' has-panel' : ''}`}>
      <article className="page">
        <header className="page-head">
          <IconPicker page={page} onChange={change} />
          <TitleField page={page} onChange={change} onLeave={() => document.querySelector<HTMLTextAreaElement>('textarea[data-block]')?.focus()} />
          <ModeTag mode={page.mode} />
        </header>
        <PageBody doc={doc} state={state} page={page} />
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
