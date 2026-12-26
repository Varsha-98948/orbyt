import { TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { errorMessage } from '../lib/http'
import type { Block } from '../lib/types'
import { toastError } from '../state/feedback'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { BlockPreview } from './BlockPreview'
import type { PageDocument } from './pageDocument'

export function ConflictNotice({ doc, mine, theirs }: { doc: PageDocument; mine: Block[]; theirs: Block[] }) {
  const [comparing, setComparing] = useState(false)
  const [busy, setBusy] = useState(false)
  const choose = async (keep: 'mine' | 'theirs') => {
    setBusy(true)
    try {
      await doc.resolveConflict(keep)
    } catch (err) {
      toastError(errorMessage(err))
    } finally {
      setBusy(false)
      setComparing(false)
    }
  }
  return (
    <div className="notice" role="alert">
      <TriangleAlert aria-hidden />
      <p><strong>This page was also changed somewhere else.</strong> Nothing is saved until you choose a version. The other one goes to the page history.</p>
      <Button size="small" variant="primary" onClick={() => setComparing(true)}>Compare</Button>
      {comparing && (
        <Dialog
          wide title="Choose a version" description="The one you don’t choose stays in the page history." onClose={() => setComparing(false)}
          footer={
            <>
              <Button busy={busy} onClick={() => void choose('theirs')}>Use the other version</Button>
              <Button busy={busy} variant="primary" onClick={() => void choose('mine')}>Keep this version</Button>
            </>
          }
        >
          <div className="compare">
            <section><h3>This version</h3><BlockPreview blocks={mine} /></section>
            <section><h3>The other version</h3><BlockPreview blocks={theirs} /></section>
          </div>
        </Dialog>
      )}
    </div>
  )
}
