import { ArrowDown, ArrowUp, Copy, GripVertical, MessageCircleQuestion, Plus, Trash2 } from 'lucide-react'
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Block, Page } from '../lib/types'
import { IconButton } from '../ui/Button'
import { Menu, MenuDivider, MenuItem, MenuLabel, placeNear } from '../ui/Menu'
import { useDragLift } from '../ui/motion'
import { pulse } from '../state/ui'
import { actions, useWorkspace } from '../state/workspace'
import { askAbout } from '../study/pad'
import { BLOCK_KINDS, LANGUAGES, kindOf, type BlockKind } from './blockTypes'
import { applyMarker, insertBlocks, joinBackward, listNumbers, moveBlock, newBlock, removeBlock, setType, splitBlock, type Edit } from './blocks'
import { readClipboard, worthReading } from './importText'
import { findLinks, followLink, renderText } from './linkText'
import type { DocumentState, PageDocument } from './pageDocument'
import './editor.css'

const NO_PAGES: Page[] = []
interface Suggestion { key: string; label: string; hint?: string; icon?: React.ReactNode; pick: () => void }
interface Snapshot { blocks: Block[]; focus?: Edit['focus'] }

const PLACEHOLDER: Partial<Record<Block['type'], string>> = {
  heading: 'Heading', checklist: 'To do', bulleted_list: 'List item', numbered_list: 'List item', code: 'Code',
}
const NAME: Record<Block['type'], string> = {
  paragraph: 'Text', heading: 'Heading', checklist: 'Checklist item', bulleted_list: 'List item', numbered_list: 'List item', code: 'Code',
}

/** What the text before the cursor is asking for: a block type after "/", or a page after "[[". */
function readTrigger(block: Block | undefined, cursor: number): { kind: 'type' | 'page'; query: string } | null {
  if (!block || block.type === 'code') return null
  const before = block.content.slice(0, cursor)
  const page = /\[\[([^[\]\n]{0,80})$/.exec(before)
  if (page) return { kind: 'page', query: page[1] }
  const type = block.type === 'paragraph' ? /^\/([\w ]{0,20})$/.exec(block.content) : null
  return type && cursor === block.content.length ? { kind: 'type', query: type[1] } : null
}

/** `mode` is missing for a page that belongs to someone else, where links to your own pages would lead nowhere. */
export function BlockEditor({ doc, state, page }: { doc: PageDocument; state: DocumentState; page: { id: string; mode?: string } }) {
  const own = useWorkspace().pages
  const pages = page.mode === undefined ? NO_PAGES : own
  const { blocks, epoch } = state
  const root = useRef<HTMLDivElement>(null)
  const latest = useRef(blocks)
  useLayoutEffect(() => { latest.current = blocks }, [blocks])
  const pendingFocus = useRef<Edit['focus'] | undefined>(undefined)
  const [cursor, setCursor] = useState<{ id: string; at: number } | null>(null)
  const [dismissed, setDismissed] = useState(false)
  const numbers = useMemo(() => listNumbers(blocks), [blocks])

  // Undo covers the whole page, because one action often changes several blocks.
  const undo = useRef<{ past: Snapshot[]; future: Snapshot[]; typing: string | null; at: number }>({ past: [], future: [], typing: null, at: 0 })
  useEffect(() => {
    undo.current = { past: [], future: [], typing: null, at: 0 }
  }, [epoch, doc])

  const commit = useCallback((edit: Edit, typingIn: string | null = null) => {
    const u = undo.current
    const now = Date.now()
    if (!typingIn || u.typing !== typingIn || now - u.at > 1200) {
      const el = document.activeElement
      const focus = el instanceof HTMLTextAreaElement && el.dataset.block ? { id: el.dataset.block, at: el.selectionStart } : undefined
      u.past = [...u.past.slice(-99), { blocks: latest.current, focus }]
    }
    u.future = []
    u.typing = typingIn
    u.at = now
    if (edit.focus) pendingFocus.current = edit.focus
    latest.current = edit.blocks
    doc.edit(edit.blocks)
  }, [doc])

  const stepHistory = useCallback((from: 'past' | 'future') => {
    const u = undo.current
    const snapshot = u[from].pop()
    if (!snapshot) return
    u[from === 'past' ? 'future' : 'past'].push({ blocks: latest.current, focus: snapshot.focus })
    u.typing = null
    pendingFocus.current = snapshot.focus
    latest.current = snapshot.blocks
    doc.edit(snapshot.blocks)
  }, [doc])

  const fieldFor = (id: string) => root.current?.querySelector<HTMLTextAreaElement>(`textarea[data-block="${id}"]`) ?? null
  const focusBlock = (id: string, at: number) => {
    const el = fieldFor(id)
    if (!el) return
    el.focus()
    el.setSelectionRange(at, at)
    setCursor({ id, at })
  }

  useLayoutEffect(() => {
    if (!pendingFocus.current) return
    const { id, at } = pendingFocus.current
    pendingFocus.current = undefined
    focusBlock(id, at)
  })

  const typed = cursor && !dismissed ? readTrigger(blocks.find((b) => b.id === cursor.id), cursor.at) : null
  const trigger = typed?.kind === 'page' && page.mode === undefined ? null : typed

  const suggestions = useMemo<Suggestion[]>(() => {
    if (!trigger || !cursor) return []
    const index = blocks.findIndex((b) => b.id === cursor.id)
    const q = trigger.query.trim().toLowerCase()
    if (trigger.kind === 'type') {
      return BLOCK_KINDS.filter((k) => k.label.toLowerCase().includes(q)).map((k) => ({
        key: k.key, label: k.label, hint: k.hint, icon: <k.icon aria-hidden />,
        pick: () => {
          const next = setType(blocks, index, k.type, k.level)
          next[index] = { ...next[index], content: '' }
          commit({ blocks: next, focus: { id: cursor.id, at: 0 } })
        },
      }))
    }
    const insert = (title: string) => {
      const block = blocks[index]
      const start = cursor.at - trigger.query.length
      const after = block.content.slice(cursor.at).replace(/^\]\]/, '')
      const next = [...blocks]
      next[index] = { ...block, content: `${block.content.slice(0, start)}${title}]]${after}` }
      commit({ blocks: next, focus: { id: block.id, at: start + title.length + 2 } })
    }
    const found = pages
      .filter((p) => p.id !== page.id && !/[[\]]/.test(p.title) && p.title.toLowerCase().includes(q))
      .sort((a, b) => Number(b.title.toLowerCase().startsWith(q)) - Number(a.title.toLowerCase().startsWith(q)) || b.updated_at.localeCompare(a.updated_at))
      .slice(0, 7)
      .map((p): Suggestion => ({ key: p.id, label: p.title, hint: p.mode, icon: <span aria-hidden>{p.icon}</span>, pick: () => insert(p.title) }))
    const title = trigger.query.trim()
    if (title && !pages.some((p) => p.title.toLowerCase() === q)) {
      found.push({
        key: 'new', label: `Create “${title}”`, icon: <Plus aria-hidden />,
        pick: () => {
          insert(title)
          void actions.createPage({ title, mode: page.mode!, parent_page_id: page.id }, { open: false }).catch(() => {})
        },
      })
    }
    return found
  }, [trigger?.kind, trigger?.query, cursor, blocks, pages, page.id, page.mode, commit]) // eslint-disable-line react-hooks/exhaustive-deps

  const [selected, setSelected] = useState(0)
  useEffect(() => setSelected(0), [trigger?.kind, trigger?.query])
  const listId = useId()
  const menuRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!menuRef.current || !cursor) return
    if (!menuRef.current.matches(':popover-open')) menuRef.current.showPopover?.()
    const field = fieldFor(cursor.id)
    if (field) placeNear(menuRef.current, field.getBoundingClientRect())
    menuRef.current.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  })

  const onKeyDown = useCallback((e: React.KeyboardEvent<HTMLTextAreaElement>, id: string) => {
    if (e.nativeEvent.isComposing) return
    const field = e.currentTarget
    const { selectionStart: start, selectionEnd: end } = field
    const all = latest.current
    const index = all.findIndex((b) => b.id === id)
    const block = all[index]
    const mod = e.ctrlKey || e.metaKey

    if (mod && !e.altKey && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y')) {
      e.preventDefault()
      stepHistory(e.key.toLowerCase() === 'y' || e.shiftKey ? 'future' : 'past')
    } else if (mod && e.key === 'Enter') {
      const link = findLinks(block.content, pages).find((l) => l.start <= start && start <= l.end)
      e.preventDefault()
      if (link) followLink(link)
      else if (block.type === 'checklist') commit({ blocks: all.map((b) => (b.id === id ? { ...b, properties: { ...b.properties, checked: !b.properties.checked } } : b)) })
      else if (block.type === 'code') commit(splitBlock(all, index, block.content.length, block.content.length))
    } else if (e.key === 'Enter' && !e.shiftKey && block.type !== 'code') {
      e.preventDefault()
      commit(splitBlock(all, index, start, end))
    } else if (e.key === 'Backspace' && start === 0 && end === 0 && !mod && !e.altKey) {
      const edit = joinBackward(all, index)
      if (edit) {
        e.preventDefault()
        if (edit.blocks === all) focusBlock(edit.focus!.id, edit.focus!.at)
        else commit(edit)
      }
    } else if (e.altKey && e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault()
      commit({ blocks: moveBlock(all, index, e.key === 'ArrowUp' ? -1 : 1), focus: { id, at: start } })
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && !mod && !e.altKey) {
      const target = all[index + (e.key === 'ArrowUp' ? -1 : 1)]
      if (!target || start !== end) return
      // Let the field move the cursor first. If it could not, this was the first or last line.
      requestAnimationFrame(() => {
        if (document.activeElement !== field || field.selectionStart !== start) return
        focusBlock(target.id, e.key === 'ArrowUp' ? target.content.length : 0)
      })
    } else if (e.key === 'Tab' && !e.shiftKey && block.type === 'code') {
      e.preventDefault()
      const content = `${block.content.slice(0, start)}  ${block.content.slice(end)}`
      commit({ blocks: all.map((b) => (b.id === id ? { ...b, content } : b)), focus: { id, at: start + 2 } })
    }
  }, [commit, pages, stepHistory])

  const onMenuKey = (e: React.KeyboardEvent) => {
    if (!suggestions.length || e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') setSelected((s) => (s + (e.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length)
    else if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey && !e.ctrlKey && !e.metaKey) suggestions[Math.min(selected, suggestions.length - 1)].pick()
    else if (e.key === 'Escape') setDismissed(true)
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  const onChange = useCallback((id: string, content: string, at: number) => {
    setDismissed(false)
    setCursor({ id, at })
    const next = latest.current.map((b) => (b.id === id ? { ...b, content } : b))
    const index = next.findIndex((b) => b.id === id)
    const marker = applyMarker(next, index)
    if (marker) {
      // Recorded separately, so undo brings back the characters that were typed.
      commit({ blocks: next }, id)
      commit(marker)
    } else commit({ blocks: next }, id)
  }, [commit])

  const onPaste = useCallback((e: React.ClipboardEvent<HTMLTextAreaElement>, id: string) => {
    const index = latest.current.findIndex((b) => b.id === id)
    // One line of plain text is left to the browser, which keeps its own undo.
    if (!/\n/.test(e.clipboardData.getData('text/plain').trim()) && !worthReading(e.clipboardData.getData('text/html'))) return
    const edit = insertBlocks(latest.current, index, e.currentTarget.selectionStart, e.currentTarget.selectionEnd, readClipboard(e.clipboardData))
    if (!edit) return
    e.preventDefault()
    commit(edit)
  }, [commit])

  const act = useCallback((id: string, action: BlockAction) => {
    const all = latest.current
    const index = all.findIndex((b) => b.id === id)
    if (index < 0) return
    const block = all[index]
    if (action.do === 'type') commit({ blocks: setType(all, index, action.kind.type, action.kind.level), focus: { id, at: block.content.length } })
    else if (action.do === 'move') commit({ blocks: moveBlock(all, index, action.by), focus: { id, at: 0 } })
    else if (action.do === 'delete') commit(removeBlock(all, index))
    else if (action.do === 'set') {
      if (action.properties.checked) pulse(!all.some((b) => b.type === 'checklist' && b.id !== id && !b.properties.checked && b.content.trim()))
      commit({ blocks: all.map((b) => (b.id === id ? { ...b, properties: { ...b.properties, ...action.properties } } : b)) })
    }
    else {
      const added = action.do === 'duplicate' ? { ...block, id: crypto.randomUUID() } : newBlock()
      commit({ blocks: [...all.slice(0, index + 1), added, ...all.slice(index + 1)], focus: { id: added.id, at: added.content.length } })
    }
  }, [commit])

  const rows = useRef<HTMLDivElement>(null)
  const lift = useDragLift(rows, (from, to) => act(latest.current[from].id, { do: 'move', by: to - from }))

  const last = blocks[blocks.length - 1]
  return (
    <div className="editor" ref={root}>
      <div
        ref={rows} role="group" aria-label="Page content"
        onKeyDownCapture={onMenuKey}
        onSelect={(e) => {
          const el = e.target as HTMLTextAreaElement
          if (el.dataset.block) setCursor({ id: el.dataset.block, at: el.selectionStart })
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setCursor(null)
        }}
      >
        {blocks.map((block, i) => (
          <BlockRow
            key={block.id} block={block} number={numbers[i]} first={i === 0} last={i === blocks.length - 1} pages={pages}
            placeholder={blocks.length === 1 || cursor?.id === block.id ? (PLACEHOLDER[block.type] ?? 'Write, or type / for headings, lists and more') : (PLACEHOLDER[block.type] ?? '')}
            suggesting={cursor?.id === block.id && suggestions.length > 0 ? listId : undefined} active={selected}
            onChange={onChange} onKeyDown={onKeyDown} onPaste={onPaste} act={act} lift={lift}
          />
        ))}
      </div>
      <button
        type="button" className="editor-tail" aria-label="Add text at the end"
        onClick={() => {
          if (last.type === 'paragraph' && !last.content) focusBlock(last.id, 0)
          else act(last.id, { do: 'add' })
        }}
      />
      {suggestions.length > 0 && (
        <div ref={menuRef} id={listId} role="listbox" aria-label={trigger?.kind === 'page' ? 'Link to a page' : 'Block type'} popover="manual" className="menu">
          {suggestions.map((s, i) => (
            <div
              key={s.key} id={`${listId}-${i}`} role="option" aria-selected={i === selected} className="menu-item"
              // Keeps the cursor in the text while choosing with the mouse.
              onMouseDown={(e) => { e.preventDefault(); s.pick() }}
            >
              {s.icon}<span className="truncate">{s.label}</span>{s.hint && <span className="end">{s.hint}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

type BlockAction =
  | { do: 'type'; kind: BlockKind }
  | { do: 'move'; by: number }
  | { do: 'delete' | 'duplicate' | 'add' }
  | { do: 'set'; properties: Block['properties'] }

interface RowProps {
  block: Block
  number: number
  first: boolean
  last: boolean
  pages: Page[]
  placeholder: string
  suggesting?: string
  active: number
  onChange: (id: string, content: string, at: number) => void
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>, id: string) => void
  onPaste: (e: React.ClipboardEvent<HTMLTextAreaElement>, id: string) => void
  act: (id: string, action: BlockAction) => void
  lift: (e: React.PointerEvent<HTMLElement>) => void
}

const BlockRow = memo(function BlockRow({ block, number, first, last, pages, placeholder, suggesting, active, onChange, onKeyDown, onPaste, act, lift }: RowProps) {
  const { type, content, properties } = block
  const checked = properties.checked === true
  const kind = kindOf(block)
  return (
    <div data-key={block.id} className={`block block-${kind.key}${checked && type === 'checklist' ? ' is-done' : ''}`}>
      <div className="block-tools">
        <IconButton size="small" label="Add a line below" icon={<Plus />} tabIndex={-1} onClick={() => act(block.id, { do: 'add' })} />
        <Menu
          label="Block options"
          trigger={(props) => <IconButton size="small" label={`Options for this ${NAME[type].toLowerCase()}`} title="Options. Drag to move" className="block-grip" icon={<GripVertical />} {...props} onPointerDown={lift} />}
        >
          <MenuLabel>Turn into</MenuLabel>
          {BLOCK_KINDS.map((k) => (
            <MenuItem key={k.key} icon={<k.icon aria-hidden />} checked={k.key === kind.key} onSelect={() => act(block.id, { do: 'type', kind: k })}>{k.label}</MenuItem>
          ))}
          <MenuDivider />
          <MenuItem icon={<ArrowUp aria-hidden />} disabled={first} onSelect={() => act(block.id, { do: 'move', by: -1 })}>Move up</MenuItem>
          <MenuItem icon={<ArrowDown aria-hidden />} disabled={last} onSelect={() => act(block.id, { do: 'move', by: 1 })}>Move down</MenuItem>
          <MenuItem icon={<Copy aria-hidden />} onSelect={() => act(block.id, { do: 'duplicate' })}>Duplicate</MenuItem>
          {content.trim() && <MenuItem icon={<MessageCircleQuestion aria-hidden />} onSelect={() => askAbout(content)}>Ask ChatGPT about this</MenuItem>}
          <MenuItem icon={<Trash2 aria-hidden />} danger onSelect={() => act(block.id, { do: 'delete' })}>Delete</MenuItem>
        </Menu>
      </div>
      {type === 'checklist' && (
        <input
          type="checkbox" className="check" checked={checked} aria-label={content ? `Done: ${content}` : 'Done'}
          onChange={(e) => act(block.id, { do: 'set', properties: { checked: e.target.checked } })}
        />
      )}
      {type === 'bulleted_list' && <span className="marker" aria-hidden>•</span>}
      {type === 'numbered_list' && <span className="marker" aria-hidden>{number}.</span>}
      <div className="block-text">
        {type === 'code' && (
          <select className="input input-compact" aria-label="Language" value={properties.language ?? 'plain'} onChange={(e) => act(block.id, { do: 'set', properties: { language: e.target.value } })}>
            {!LANGUAGES.some(([v]) => v === (properties.language ?? 'plain')) && <option>{properties.language}</option>}
            {LANGUAGES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        )}
        <div className="grow">
          {/* Sets the height of the field and shows its links. */}
          <div className="grow-text" aria-hidden>{type === 'code' ? content : renderText(content, pages)}{'\u200b'}</div>
          <textarea
            data-block={block.id} rows={1} value={content} placeholder={placeholder} spellCheck={type !== 'code'} aria-label={NAME[type]}
            aria-autocomplete={type === 'code' ? undefined : 'list'} aria-controls={suggesting} aria-activedescendant={suggesting ? `${suggesting}-${active}` : undefined}
            onChange={(e) => onChange(block.id, e.target.value, e.target.selectionStart)}
            onKeyDown={(e) => onKeyDown(e, block.id)}
            onPaste={(e) => onPaste(e, block.id)}
          />
        </div>
      </div>
    </div>
  )
})
