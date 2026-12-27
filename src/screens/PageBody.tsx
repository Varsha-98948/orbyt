import { BlockEditor } from '../editor/BlockEditor'
import { ConflictNotice } from '../editor/ConflictNotice'
import { PageView } from '../editor/PageView'
import type { DocumentState, PageDocument } from '../editor/pageDocument'
import { Button } from '../ui/Button'
import { ErrorNotice, Handoff, Skeleton, WarningNotice } from '../ui/Feedback'

/** What is on a page, and what stands between it and being saved. */
export function PageBody({ doc, state, page, readOnly }: { doc: PageDocument; state: DocumentState; page: { id: string; mode?: string }; readOnly?: boolean }) {
  if (state.status === 'error') return <ErrorNotice message={state.notFound ? 'This page was moved to the trash or deleted.' : `${state.loadError} The page isn’t shown, so nothing can be overwritten.`} onRetry={() => void doc.load()} />
  return (
    <Handoff ready={state.status === 'ready'} skeleton={<Skeleton lines={6} label="Loading page" />} className="page-body">
      {state.conflict && <ConflictNotice doc={doc} mine={state.blocks} theirs={state.conflict.blocks} />}
      {(state.save === 'error' || state.save === 'offline') && (
        <WarningNotice actions={<Button size="small" onClick={() => void doc.retry()}>Try again</Button>}>{state.save === 'offline' ? 'You’re offline. Keep writing: your text is kept on this device and saved when you’re back.' : `${state.saveError} Your text is kept on this device.`}</WarningNotice>
      )}
      {state.status === 'ready' && (readOnly ? <PageView blocks={state.blocks} /> : <BlockEditor doc={doc} state={state} page={page} />)}
    </Handoff>
  )
}
