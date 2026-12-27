import { useState } from 'react'
import { actions, useWorkspace } from '../state/workspace'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { EmojiBoard } from '../ui/EmojiBoard'
import { Field } from '../ui/Field'
import { useAction } from '../ui/useAction'

/** A page’s name and icon, without opening it. */
export default function RenameDialog({ onClose, pageId }: { onClose: () => void; pageId: string }) {
  const page = useWorkspace().pages.find((p) => p.id === pageId)
  const [title, setTitle] = useState(page?.title ?? '')
  const [icon, setIcon] = useState(page?.icon ?? '📄')
  const { busy, run } = useAction()
  if (!page) return null
  const save = async () => {
    let ok: boolean | undefined
    await run(async () => { ok = await actions.updatePage(page.id, { title: title.trim() || page.title, icon }) })
    if (ok) onClose()
  }
  return (
    <Dialog title="Name and icon" onClose={onClose} onSubmit={() => void save()} footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" busy={busy}>Save</Button></>}>
      <div className="form">
        <div className="rename-row"><span className="page-emoji is-still" aria-hidden>{icon}</span><Field label="Name"><input value={title} maxLength={200} autoComplete="off" onChange={(e) => setTitle(e.target.value)} data-autofocus /></Field></div>
        <EmojiBoard value={icon} onPick={setIcon} />
      </div>
    </Dialog>
  )
}
