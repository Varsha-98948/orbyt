import { useState } from 'react'
import { today } from '../lib/dates'
import type { Deadline, Mode, Page } from '../lib/types'
import { actions, useWorkspace } from '../state/workspace'
import { toast } from '../state/feedback'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Field } from '../ui/Field'
import { ModePicker } from '../ui/Mode'
import { useAction } from '../ui/useAction'

/** Pages for a select, those in the given mode first. */
export function PageOptions({ pages, first }: { pages: Page[]; first: Mode }) {
  const sorted = [...pages].sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }))
  const mine = sorted.filter((p) => p.mode === first)
  const rest = sorted.filter((p) => p.mode !== first)
  return (
    <>
      {mine.length > 0 && <optgroup label={first}>{mine.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</optgroup>}
      {rest.length > 0 && <optgroup label="Other modes">{rest.map((p) => <option key={p.id} value={p.id}>{p.title} ({p.mode})</option>)}</optgroup>}
    </>
  )
}

export function NewPageDialog({ onClose, parentId }: { onClose: () => void; parentId?: string | null }) {
  const { pages, settings } = useWorkspace()
  const [parent, setParent] = useState(parentId ?? '')
  const [mode, setMode] = useState<Mode>(pages.find((p) => p.id === parentId)?.mode ?? settings.active_mode)
  const [title, setTitle] = useState('')
  const { busy, error, run } = useAction()
  return (
    <Dialog
      title={parentId ? 'New sub-page' : 'New page'} onClose={onClose}
      onSubmit={() => void run(() => actions.createPage({ title: title.trim() || 'Untitled', mode, parent_page_id: parent || null })).then((ok) => ok && onClose())}
      footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" busy={busy}>Create page</Button></>}
    >
      <div className="form">
        <Field label="Title"><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Untitled" autoComplete="off" data-autofocus /></Field>
        <ModePicker value={mode} onChange={setMode} />
        {pages.length > 0 && (
          <Field label="Inside">
            <select value={parent} onChange={(e) => setParent(e.target.value)}>
              <option value="">No parent page</option>
              <PageOptions pages={pages} first={mode} />
            </select>
          </Field>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
    </Dialog>
  )
}

const NEW_PAGE = 'new'

export function NewTaskDialog({ onClose, pageId }: { onClose: () => void; pageId?: string }) {
  const { pages, settings } = useWorkspace()
  const mode = settings.active_mode
  const suggested = pageId ?? pages.find((p) => p.mode === mode && p.title === 'Tasks')?.id ?? [...pages].filter((p) => p.mode === mode).sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0]?.id
  const [content, setContent] = useState('')
  const [target, setTarget] = useState(suggested ?? NEW_PAGE)
  const { busy, error, setError, run } = useAction()
  const save = async () => {
    const text = content.trim()
    if (!text) return setError('Say what needs doing.')
    const done = await run(async () => {
      if (target !== NEW_PAGE) return actions.addTask(target, text)
      await actions.createPage({ title: 'Tasks', mode, icon: '🎯', initialBlocks: [{ type: 'checklist', content: text, properties: { checked: false } }] }, { open: false })
      toast('Added to a new page, “Tasks”')
    })
    if (done) onClose()
  }
  return (
    <Dialog
      title="New task" onClose={onClose} onSubmit={() => void save()} description="Tasks live on a page, as a checklist."
      footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" busy={busy}>Add task</Button></>}
    >
      <div className="form">
        <Field label="Task"><input value={content} onChange={(e) => setContent(e.target.value)} maxLength={500} autoComplete="off" data-autofocus /></Field>
        <Field label="Page">
          <select value={target} onChange={(e) => setTarget(e.target.value)}>
            <PageOptions pages={pages} first={mode} />
            <option value={NEW_PAGE}>New page called “Tasks”</option>
          </select>
        </Field>
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
    </Dialog>
  )
}

export function DeadlineDialog({ onClose, deadline, date }: { onClose: () => void; deadline?: Deadline; date?: string }) {
  const { settings } = useWorkspace()
  const [title, setTitle] = useState(deadline?.title ?? '')
  const [due, setDue] = useState(deadline?.due_date ?? date ?? '')
  const [mode, setMode] = useState<Mode>(deadline?.mode ?? settings.active_mode)
  const { busy, error, setError, run } = useAction()
  const save = async () => {
    if (!title.trim()) return setError('Give the deadline a name.')
    if (!due) return setError('Choose a date.')
    if (await run(() => actions.saveDeadline({ title: title.trim(), due_date: due, mode }, deadline?.id))) {
      if (!deadline) toast('Deadline added')
      onClose()
    }
  }
  return (
    <Dialog
      title={deadline ? 'Edit deadline' : 'New deadline'} onClose={onClose} onSubmit={() => void save()}
      footer={
        <>
          {deadline && <Button variant="ghost" className="push" onClick={() => { onClose(); void actions.deleteDeadline(deadline) }}>Delete</Button>}
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy}>{deadline ? 'Save' : 'Add deadline'}</Button>
        </>
      }
    >
      <div className="form">
        <Field label="What is due?"><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} autoComplete="off" data-autofocus /></Field>
        <Field label="Date" hint={!deadline && due && due < today() ? 'This date has passed.' : undefined}><input type="date" value={due} onChange={(e) => setDue(e.target.value)} max="2999-12-31" /></Field>
        <ModePicker value={mode} onChange={setMode} />
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
    </Dialog>
  )
}
