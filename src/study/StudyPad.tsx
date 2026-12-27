import { ArrowUpRight, ClipboardPaste, NotebookPen, Undo2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { newBlock } from '../editor/blocks'
import { readClipboard } from '../editor/importText'
import { plainText } from '../editor/inline'
import { PageView } from '../editor/PageView'
import { SaveStatus } from '../editor/SaveStatus'
import { useDocument } from '../editor/useDocument'
import type { Block } from '../lib/types'
import { useStore } from '../state/feedback'
import { useWorkspace } from '../state/workspace'
import { Button, IconButton } from '../ui/Button'
import { ErrorNotice, Skeleton, WarningNotice } from '../ui/Feedback'
import { askedStore, closePad, padStore, type Pad } from './pad'
import { mayRead, openChat, readCopied, sameText } from './study'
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
  const [text, setText] = useState('')
  const asked = useStore(askedStore)
  const [over, setOver] = useState(false)
  const [added, setAdded] = useState<{ ids: string[]; count: number } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [offer, setOffer] = useState<{ blocks: Block[]; key: string } | null>(null)
  /** What has been dealt with, or was there before the notepad, is not offered. */
  const known = useRef<string | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const ready = state.status === 'ready' && !state.conflict

  useEffect(() => { end.current?.scrollTo({ top: end.current.scrollHeight }) }, [state.blocks.length, state.status])
  // What stands below grows and shrinks. The last line stays in sight, unless the reader has scrolled up.
  useEffect(() => {
    const el = end.current!
    let atEnd = true
    const look = () => { atEnd = el.scrollHeight - el.clientHeight - el.scrollTop < 24 }
    const size = new ResizeObserver(() => { if (atEnd) el.scrollTo({ top: el.scrollHeight }) })
    el.addEventListener('scroll', look)
    size.observe(el)
    return () => { el.removeEventListener('scroll', look); size.disconnect() }
  }, [])

  // A new question, from here or from the page, takes the place of whatever was still in the field.
  const [seen, setSeen] = useState(asked)
  if (asked !== seen) { setSeen(asked); setText(''); setOffer(null); setAdded(null); setProblem(null) }
  // The question itself was copied too, and is not an answer.
  useEffect(() => { if (asked) known.current = asked.question }, [asked])

  // Coming back from ChatGPT with something copied: offer it. Only for readers who allowed that before.
  useEffect(() => {
    const { view } = pad
    const peek = async () => ((await mayRead(view)) ? readCopied(view).catch(() => null) : null)
    const back = async () => {
      const copied = await peek()
      if (!copied || sameText(copied.key, known.current)) return
      if (known.current !== null && copied.blocks.length) { setOffer(copied); setAdded(null) }
      else known.current = copied.key
    }
    void peek().then((c) => { known.current ??= c?.key ?? '' })
    view.addEventListener('focus', back)
    return () => view.removeEventListener('focus', back)
  }, [pad])

  const add = (blocks: Block[], key?: string) => {
    if (key !== undefined) known.current = key
    setOver(false)
    setOffer(null)
    if (!blocks.length) return setProblem('There was no text in that. Copy the answer again, then paste it here.')
    if (!ready) return setProblem('The page isn’t ready yet. Try again in a moment.')
    setProblem(null)
    doc.append(blocks)
    setAdded({ ids: blocks.map((b) => b.id), count: blocks.length })
  }
  const paste = async () => {
    try {
      const copied = await readCopied(pad.view)
      add(copied.blocks, copied.key)
    } catch {
      setProblem('The browser didn’t let Orbyt read what you copied. Click here and press Ctrl+V or ⌘V instead.')
    }
  }
  const last = state.blocks.slice(-40)
  const typed = text.trim()
  const fresh = asked && asked === seen && !offer && !added && !problem

  return (
    <div
      className={`pad${over ? ' is-over' : ''}`}
      onPaste={(e) => {
        // The field takes a few words itself. Anything longer is an answer.
        if ((e.target as Element).closest('textarea') && !/\n/.test(e.clipboardData.getData('text/plain').trim())) return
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
        <Button size="small" variant="ghost" icon={<ArrowUpRight aria-hidden />} onClick={() => openChat('', pad.view)}>ChatGPT</Button>
      </header>
      <main className="pad-page" ref={end} tabIndex={0} aria-label={`The end of ${title}`}>
        {state.status === 'error' ? <ErrorNotice message={state.loadError ?? 'The page couldn’t be opened.'} onRetry={() => void doc.load()} /> : state.status === 'loading' ? <Skeleton lines={5} />
          : last.some((b) => b.content.trim()) ? <PageView blocks={last} /> : <p className="muted">What you add lands here, at the end of your page. Headings, lists, tables and code stay what they are.</p>}
        {state.conflict && <WarningNotice>Someone changed this page at the same time. Go back to Orbyt to choose what to keep.</WarningNotice>}
      </main>
      <footer className="pad-foot">
        <div role="status" className="pad-note">
          {offer ? <>
            <span className="truncate pad-words">{plainText(offer.blocks[0].content) || 'What you copied'}{offer.blocks.length > 1 && ` +${offer.blocks.length - 1}`}</span>
            <Button size="small" variant="primary" disabled={!ready} onClick={() => add(offer.blocks, offer.key)}>Add to page</Button>
            <IconButton size="small" label="No, thanks" icon={<X />} onClick={() => { known.current = offer.key; setOffer(null) }} />
          </> : problem ? <span className="is-problem">{problem}</span>
            : added ? <>Added {added.count === 1 ? 'one block' : `${added.count} blocks`}.<button type="button" className="text-button" onClick={() => { doc.withdraw(added.ids); setAdded(null); field.current?.focus() }}><Undo2 aria-hidden />Undo</button></>
            : fresh ? <><span className="truncate pad-words">Asked: {asked.about.slice(0, 200)}</span><small>{asked.long ? 'Too long to send along, so it was copied. Paste it into ChatGPT.' : 'Copied too. If ChatGPT still shows an old question, paste over it.'}</small></> : null}
        </div>
        <form className="pad-write" onSubmit={(e) => { e.preventDefault(); if (typed) openChat(text, pad.view) }}>
          <textarea
            ref={field}
            className="input" rows={1} aria-label="Ask ChatGPT, or write a note" placeholder="Ask ChatGPT, or write a note" value={text} maxLength={4000} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit() } }}
          />
          <div className="pad-buttons">
            {typed ? <>
              <Button icon={<NotebookPen aria-hidden />} disabled={!ready} onClick={() => { add([newBlock('paragraph', typed)]); setText(''); field.current?.focus() }}>Add as note</Button>
              <Button type="submit" variant="primary" icon={<ArrowUpRight aria-hidden />}>Ask</Button>
            </> : <Button variant="primary" className="pad-paste" disabled={!ready} icon={<ClipboardPaste aria-hidden />} onClick={() => void paste()}>Paste answer</Button>}
          </div>
        </form>
      </footer>
    </div>
  )
}
