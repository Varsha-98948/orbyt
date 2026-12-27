import { Check, CloudOff, TriangleAlert } from 'lucide-react'
import type { DocumentState } from './pageDocument'

/** Says whether the text is safe. The page itself explains a problem and offers a way out. Announced to screen readers only when that changes in a way that matters. */
export function SaveStatus({ state }: { state: DocumentState }) {
  if (state.status !== 'ready') return null
  const { save } = state
  const problem = save === 'error' || save === 'offline' || save === 'conflict'
  return (
    <div className={`save-status${problem ? ' is-problem' : ''}`} data-state={save}>
      <span role="status" className="save-status-text">
        {save === 'saved' && <><Check aria-hidden />Saved</>}
        {(save === 'saving' || save === 'unsaved') && <span aria-hidden>Saving…</span>}
        {save === 'offline' && <><CloudOff aria-hidden />On this device</>}
        {save === 'error' && <><TriangleAlert aria-hidden />Not saved</>}
        {save === 'conflict' && <><TriangleAlert aria-hidden />Two versions</>}
      </span>
    </div>
  )
}
