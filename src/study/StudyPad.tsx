import { ArrowUpRight, ClipboardPaste, CornerDownLeft, Undo2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { newBlock } from '../editor/blocks'
import { readClipboard } from '../editor/importText'
import { PageView } from '../editor/PageView'
import { SaveStatus } from '../editor/SaveStatus'
import { useDocument } from '../editor/useDocument'
import type { Block } from '../lib/types'
import { useStore } from '../state/feedback'
import { useWorkspace } from '../state/workspace'
import { Button } from '../ui/Button'
import { ErrorNotice, Skeleton, WarningNotice } from '../ui/Feedback'
import { chatUrl, closePad, padStore, type Pad } from './pad'
import './study.css'

/** Draws the notepad into its own window for as long as that is open. */
export default function StudyPad() {
  const pad = useStore(padStore)
  const { pages, shared } = useWorkspace()
  const page = pad && (pages.find((p) => p.id === pad.pageId) ?? shared.find((p) => p.id === pad.pageId && p.role === 'edit'))
  // The page was deleted, or the user signed out.
  useEffect(() => { if (pad && !page) closePad() }, [pad, page])
  return pad && page ? createPortal(<Notepad key={page.id} pad={pad} title={page.title} icon={page.icon} />, pad.view.document.body) : null
}

function Notepad({ pad, title, icon }: { pad: Pad; title: string; icon: string }) {
  const { doc, state } = useDocument(pad.pageId)
  const [question, setQuestion] = useState('')
  const [note, setNote] = useState('')
  const [over, setOver] = useState(false)
  const [added, setAdded] = useState<{ ids: string[]; count: number } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const ready = state.status === 'ready' && !state.conflict

  useEffect(() => { end.current?.scrollTo({ top: end.current.scrollHeight }) }, [state.blocks.length, state.status])

  const add = (blocks: Block[]) => {
    setOver(false)
    if (!blocks.length) return setProblem('There was no text in that. Copy the answer again, then paste it here.')
    if (!ready) return setProblem('The page isn’t ready yet. Try again in a moment.')
    setProblem(null)
    doc.append(blocks)
    setAdded({ ids: blocks.map((b) => b.id), count: blocks.length })
  }
  const paste = async () => {
    try {
      // Rich text first, because it keeps lists, tables and code apart.
      const [item] = await pad.view.navigator.clipboard.read()
      const read = async (type: string) => (item?.types.includes(type) ? (await item.getType(type)).text() : '')
      const data: Record<string, string> = { 'text/html': await read('text/html'), 'text/plain': await read('text/plain') }
      add(readClipboard({ getData: (type) => data[type] ?? '' }))
    } catch {
      setProblem('The browser didn’t let Orbyt read what you copied. Click here and press Ctrl+V or ⌘V instead.')
    }
  }
  const last = state.blocks.slice(-40)

  return (
    <div
      className={`pad${over ? ' is-over' : ''}`}
      onPaste={(e) => {
        // The two fields take short text themselves.
        const field = (e.target as Element).closest('textarea')
        if (field && !/\n/.test(e.clipboardData.getData('text/plain').trim())) return
        if (field?.name === 'question') return
        e.preventDefault()
        add(readClipboard(e.clipboardData))
      }}
      onDragOver={(e) => { e.preventDefault(); setOver(true) }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) }}
      onDrop={(e) => { e.preventDefault(); add(readClipboard(e.dataTransfer)) }}
    >
      <header className="pad-head sky">
        <h1><span aria-hidden>{icon}</span><span className="truncate">{title}</span></h1>
        <SaveStatus state={state} />
        <form
          className="pad-ask"
          onSubmit={(e) => { e.preventDefault(); pad.view.open(chatUrl(question), '_blank', 'noopener,noreferrer'); setQuestion('') }}
        >
          <textarea
            name="question" className="input" rows={1} aria-label="Ask ChatGPT" placeholder="Ask ChatGPT" value={question} maxLength={4000} onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit() } }}
          />
          <Button type="submit" variant="primary" icon={<ArrowUpRight aria-hidden />}>{question.trim() ? 'Ask' : 'Open'}</Button>
        </form>
      </header>
      <main className="pad-page lit" ref={end} tabIndex={0} aria-label={`The end of ${title}`}>
        {state.status === 'error' ? <ErrorNotice message={state.loadError ?? 'The page couldn’t be opened.'} onRetry={() => void doc.load()} /> : state.status === 'loading' ? <Skeleton lines={5} />
          : last.some((b) => b.content.trim()) ? <PageView blocks={last} /> : <p className="muted">Copy an answer in ChatGPT and paste it here. Headings, lists, tables and code stay what they are.</p>}
        {state.conflict && <WarningNotice>Someone changed this page at the same time. Go back to Orbyt to choose what to keep.</WarningNotice>}
      </main>
      <footer className="pad-foot">
        <p role="status" className="pad-note">
          {problem ? <span className="is-problem">{problem}</span> : added ? <>Added {added.count === 1 ? 'one block' : `${added.count} blocks`}.<button type="button" className="text-button" onClick={() => { doc.withdraw(added.ids); setAdded(null) }}><Undo2 aria-hidden />Undo</button></> : 'Paste or drop an answer anywhere in this window.'}
        </p>
        <Button variant="primary" className="btn-wide" disabled={!ready} icon={<ClipboardPaste aria-hidden />} onClick={() => void paste()}>Paste answer</Button>
        <form className="pad-write" onSubmit={(e) => { e.preventDefault(); if (note.trim()) { add([newBlock('paragraph', note.trim())]); setNote('') } }}>
          <textarea
            name="note" className="input" rows={1} aria-label="Your own note" placeholder="Or add a note in your own words" value={note} onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit() } }}
          />
          <Button type="submit" aria-label="Add note" title="Add note" className="btn-icon" icon={<CornerDownLeft aria-hidden />} disabled={!note.trim()} />
        </form>
      </footer>
    </div>
  )
}
