import { useEffect } from 'react'
import { useDocument, useLiveSync } from '../editor/useDocument'
import type { SharedPage } from '../lib/types'
import { actions } from '../state/workspace'
import { PageBody } from './PageBody'
import { IconPicker, TitleField } from './PageHead'
import './page.css'

/** A page someone else owns, to read or to edit as they chose. */
export default function SharedPageScreen({ page }: { page: SharedPage }) {
  const { doc, state } = useDocument(page.id)
  const edits = page.role === 'edit'
  useLiveSync(doc, true)
  useEffect(() => { if (state.status === 'ready') actions.sawSharedPage(page.id) }, [page.id, state.status])
  const change = (changes: { title?: string; icon?: string }) => actions.updateSharedPage(page.id, changes)
  return (
    <div className="page-layout">
      <article className="page">
        <header className="page-head">
          {edits ? <IconPicker page={page} onChange={change} /> : <span className="page-emoji is-still" aria-hidden>{page.icon}</span>}
          {edits ? <TitleField page={page} onChange={change} onLeave={() => document.querySelector<HTMLTextAreaElement>('textarea[data-block]')?.focus()} /> : <h1 className="page-title">{page.title}</h1>}
          <p className="muted">{page.owner_name}’s page. {edits ? 'You can edit it, and they see your changes.' : 'You can read it.'}</p>
        </header>
        <PageBody doc={doc} state={state} page={{ id: page.id }} readOnly={!edits} />
      </article>
    </div>
  )
}
