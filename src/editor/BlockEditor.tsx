import { ArrowDown, ArrowUp, Check, ChevronRight, ChevronsDownUp, ChevronsUpDown, Copy, CopyPlus, GripVertical, MessageCircleQuestion, Plus, Trash2 } from 'lucide-react'
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Block, Page } from '../lib/types'
import { IconButton } from '../ui/Button'
import { Menu, MenuDivider, MenuItem, MenuLabel, MenuTile, MenuTiles, Popover, placeNear } from '../ui/Menu'
import { EmojiBoard } from '../ui/EmojiBoard'
import { useDragLift } from '../ui/motion'
import { pulse } from '../state/ui'
import { actions, useWorkspace } from '../state/workspace'
import { askAbout } from '../study/study'
import { BLOCK_KINDS, LANGUAGES, QUICK_KINDS, isField, kindOf, type BlockKind } from './blockTypes'
import {
  applyMarker, depth, dropBlock, duplicateBlock, endOf, indentBlock, insertBlocks, insertDivider, joinBackward, listNumbers, moveBlock, newBlock, removeBlock, setType, splitBlock, visible,
  type Edit,
} from './blocks'
import { CodeText } from './CodeText'
import { readClipboard, worthReading } from './importText'
import { linkTo, plainText, toggleMark, type Mark, type Selected } from './inline'
import { atEdge, columnIn, xOf } from './caret'
import { findLinks, followLink, offsetAt, renderText } from './linkText'
import { SelectionBar } from './SelectionBar'
import { TableBlock } from './TableBlock'
import type { DocumentState, PageDocument } from './pageDocument'
import './editor.css'

const NO_PAGES: Page[] = []
interface Suggestion { key: string; label: string; hint?: string; icon?: React.ReactNode; pick: () => void }

const PLACEHOLDER: Partial<Record<Block['type'], string>> = {
  heading: 'Heading', checklist: 'To do', bulleted_list: 'List item', numbered_list: 'List item', code: 'Code', toggle: 'Toggle list', quote: 'Quote', callout: 'Something to remember',
}
const NAME: Record<Block['type'], string> = {
  paragraph: 'Text', heading: 'Heading', checklist: 'Checklist item', bulleted_list: 'List item', numbered_list: 'List item', code: 'Code',
  toggle: 'Toggle', quote: 'Quote', callout: 'Callout', divider: 'Divider', table: 'Table',
}
const MARK_KEYS: Record<string, Mark> = { b: 'bold', i: 'italic', e: 'code', S: 'strike', H: 'highlight' }

/** What the text before the cursor is asking for: a block type after "/", or a page after "[[". */
function readTrigger(block: Block | undefined, cursor: number): { kind: 'type' | 'page'; query: string } | null {
  if (!block || block.type === 'code' || !isField(block)) return null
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
  const { blocks } = state
  const root = useRef<HTMLDivElement>(null)
  const latest = useRef(blocks)
  useLayoutEffect(() => { latest.current = blocks }, [blocks])
  const pendingFocus = useRef<Edit['focus'] | undefined>(undefined)
  const [cursor, setCursor] = useState<{ id: string; at: number; to: number } | null>(null)
  const [dismissed, setDismissed] = useState(false)
  const [linking, setLinking] = useState(false)
  const numbers = useMemo(() => listNumbers(blocks), [blocks])
  const shown = useMemo(() => visible(blocks), [blocks])

  const commit = useCallback((edit: Edit, typingIn?: string) => {
    const el = document.activeElement
    const focus = el instanceof HTMLTextAreaElement && el.dataset.block ? { id: el.dataset.block, at: el.selectionStart, to: el.selectionEnd } : undefined
    if (edit.focus) pendingFocus.current = edit.focus
    latest.current = edit.blocks
    doc.edit(edit.blocks, { typingIn, focus })
  }, [doc])

  const stepHistory = useCallback((step: 'undo' | 'redo') => {
    const focus = doc[step]()
    latest.current = doc.getState().blocks
    if (focus) pendingFocus.current = focus
  }, [doc])

  const fieldFor = (id: string) => root.current?.querySelector<HTMLTextAreaElement>(`[data-key="${id}"] textarea`) ?? null
  const focusBlock = (id: string, at: number, to = at) => {
    const el = fieldFor(id)
    if (!el) return
    el.focus()
    if (!el.dataset.block) return
    el.setSelectionRange(at, to)
    setCursor({ id, at, to })
  }
  /** The nearest block in a direction that has something to type in. */
  const step = (index: number, by: 1 | -1) => {
    const seen = visible(latest.current)
    for (let i = index + by; i >= 0 && i < seen.length; i += by) if (seen[i] && latest.current[i].type !== 'divider') return latest.current[i]
  }

  useLayoutEffect(() => {
    if (!pendingFocus.current) return
    const { id, at, to } = pendingFocus.current
    pendingFocus.current = undefined
    focusBlock(id, at, to)
  })

  const typed = cursor && cursor.at === cursor.to && !dismissed ? readTrigger(blocks.find((b) => b.id === cursor.id), cursor.at) : null
  const trigger = typed?.kind === 'page' && page.mode === undefined ? null : typed

  const suggestions = useMemo<Suggestion[]>(() => {
    if (!trigger || !cursor) return []
    const index = blocks.findIndex((b) => b.id === cursor.id)
    const q = trigger.query.trim().toLowerCase()
    if (trigger.kind === 'type') {
      return BLOCK_KINDS.filter((k) => `${k.label} ${k.also ?? ''}`.toLowerCase().includes(q)).map((k) => ({
        key: k.key, label: k.label, hint: k.hint, icon: <k.icon aria-hidden />,
        pick: () => {
          const empty = blocks.map((b, i) => (i === index ? { ...b, content: '' } : b))
          commit(k.type === 'divider' ? insertDivider(empty, index) : { blocks: setType(empty, index, k.type, k.level), focus: { id: cursor.id, at: 0 } })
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

  const leaving = useRef(false)
  const format = useCallback((id: string, next: Selected) => {
    setLinking(false)
    commit({ blocks: latest.current.map((b) => (b.id === id ? { ...b, content: next.content } : b)), focus: { id, at: next.start, to: next.end } })
  }, [commit])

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
      stepHistory(e.key.toLowerCase() === 'y' || e.shiftKey ? 'redo' : 'undo')
    } else if (mod && !e.altKey && block.type !== 'code' && MARK_KEYS[e.shiftKey ? e.key.toUpperCase() : e.key.toLowerCase()]) {
      e.preventDefault()
      if (start !== end) format(id, toggleMark(block.content, start, end, MARK_KEYS[e.shiftKey ? e.key.toUpperCase() : e.key.toLowerCase()]))
    } else if (mod && e.shiftKey && e.key.toLowerCase() === 'k' && start !== end && block.type !== 'code') {
      e.preventDefault()
      setLinking(true)
    } else if (mod && e.key === 'Enter') {
      const link = findLinks(block.content, pages).find((l) => l.start <= start && start <= l.end)
      e.preventDefault()
      if (link) followLink(link)
      else if (block.type === 'checklist') commit({ blocks: all.map((b) => (b.id === id ? { ...b, properties: { ...b.properties, checked: !b.properties.checked } } : b)) })
      else if (block.type === 'toggle') act(id, { do: 'set', properties: { open: block.properties.open === false } })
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
      const by = e.key === 'ArrowUp' ? -1 : 1
      const target = step(index, by)
      if (!target || start !== end || !atEdge(field, by)) return
      e.preventDefault()
      focusBlock(target.id, columnIn(fieldFor(target.id), xOf(field), by) ?? (by < 0 ? target.content.length : 0))
    } else if (e.key === 'Tab' && !e.shiftKey && block.type === 'code') {
      e.preventDefault()
      const content = `${block.content.slice(0, start)}  ${block.content.slice(end)}`
      commit({ blocks: all.map((b) => (b.id === id ? { ...b, content } : b)), focus: { id, at: start + 2 } })
    } else if (e.key === 'Escape') {
      // The next Tab moves on instead of indenting, so the keyboard is never stuck in here.
      leaving.current = true
    } else if (e.key === 'Tab' && !mod && !e.altKey && block.type !== 'code' && !leaving.current) {
      const next = indentBlock(all, index, e.shiftKey ? -1 : 1)
      if (!next) return
      e.preventDefault()
      commit({ blocks: next, focus: { id, at: start, to: end } })
    }
    if (e.key !== 'Escape' && e.key !== 'Shift') leaving.current = false
  }, [commit, pages, stepHistory, format]) // eslint-disable-line react-hooks/exhaustive-deps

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
    setCursor({ id, at, to: at })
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
    const { selectionStart: start, selectionEnd: end } = e.currentTarget
    const block = latest.current[index]
    // An address pasted over some words makes them a link.
    const address = e.clipboardData.getData('text/plain').trim()
    if (start !== end && block.type !== 'code' && /^https?:\/\/[^\s()]+$/.test(address) && !block.content.slice(start, end).includes('\n')) {
      e.preventDefault()
      return format(id, linkTo(block.content, start, end, address))
    }
    // One line of plain text is left to the browser, which keeps its own undo.
    if (!/\n/.test(e.clipboardData.getData('text/plain').trim()) && !worthReading(e.clipboardData.getData('text/html'))) return
    const edit = insertBlocks(latest.current, index, e.currentTarget.selectionStart, e.currentTarget.selectionEnd, readClipboard(e.clipboardData))
    if (!edit) return
    e.preventDefault()
    commit(edit)
  }, [commit, format])

  const act = useCallback((id: string, action: BlockAction) => {
    const all = latest.current
    const index = all.findIndex((b) => b.id === id)
    if (index < 0) return
    const block = all[index]
    if (action.do === 'type') commit({ blocks: setType(all, index, action.kind.type, action.kind.level), focus: { id, at: block.content.length } })
    else if (action.do === 'move') commit({ blocks: moveBlock(all, index, action.by), focus: { id, at: 0 } })
    else if (action.do === 'write') commit({ blocks: all.map((b) => (b.id === id ? { ...b, content: action.content } : b)) }, action.typingIn)
    else if (action.do === 'duplicate') commit(duplicateBlock(all, index))
    else if (action.do === 'leave') {
      const target = step(index, action.by)
      if (target) focusBlock(target.id, action.by > 0 ? 0 : target.content.length)
      else if (action.by > 0) act(id, { do: 'add' })
    }
    else if (action.do === 'delete') commit(removeBlock(all, index))
    else if (action.do === 'set') {
      if (action.properties.checked) pulse(!all.some((b) => b.type === 'checklist' && b.id !== id && !b.properties.checked && b.content.trim()))
      commit({ blocks: all.map((b) => (b.id === id ? { ...b, properties: { ...b.properties, ...action.properties } } : b)) })
    }
    else if (action.do === 'end' && block.type === 'paragraph' && !block.content && !depth(block)) commit({ blocks: setType(all, index, action.kind.type, action.kind.level), focus: { id, at: 0 } })
    else if (action.do === 'end') {
      const added = newBlock('paragraph', '', {})
      commit({ blocks: setType([...all, added], all.length, action.kind.type, action.kind.level), focus: { id: added.id, at: 0 } })
    }
    else {
      // One toggle after another makes a list. Anything else goes into the open one.
      const kind = action.do === 'add' ? action.kind : undefined
      const inside = block.type === 'toggle' && block.properties.open !== false && kind?.type !== 'toggle'
      const at = inside ? index + 1 : endOf(all, index)
      const d = depth(block) + (inside ? 1 : 0)
      const added = newBlock('paragraph', '', d ? { indent: d } : {})
      const next = [...all.slice(0, at), added, ...all.slice(at)]
      commit({ blocks: kind ? setType(next, at, kind.type, kind.level) : next, focus: { id: added.id, at: 0 } })
    }
  }, [commit]) // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useRef<HTMLDivElement>(null)
  const lift = useDragLift(rows, (from, to) => {
    // Rows inside closed toggles are not drawn, so places are counted among the others.
    const all = latest.current
    const places = all.map((_, i) => i).filter((i) => visible(all)[i])
    commit({ blocks: dropBlock(all, places[from], places[to], to > from) })
  })

  const last = blocks[blocks.length - 1]
  const someOpen = blocks.some((b) => b.type === 'toggle' && b.properties.open !== false)
  const chosen = cursor && cursor.at !== cursor.to ? blocks.find((b) => b.id === cursor.id && b.type !== 'code') : undefined
  const field = chosen && cursor && chosen.content.slice(cursor.at, cursor.to).trim() ? fieldFor(chosen.id) : null
  const selection = field && { ...cursor!, field, content: chosen!.content }
  return (
    <div className="editor" ref={root} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) { setCursor(null); setLinking(false) } }}>
      <div
        ref={rows} role="group" aria-label="Page content"
        onKeyDownCapture={onMenuKey}
        onSelect={(e) => {
          const el = e.target as HTMLTextAreaElement
          if (el.dataset.block) setCursor({ id: el.dataset.block, at: el.selectionStart, to: el.selectionEnd })
        }}
        onFocus={(e) => { if (!(e.target as HTMLElement).dataset.block) setCursor(null) }}
      >
        {blocks.map((block, i) => shown[i] && (
          <BlockRow
            key={block.id} block={block} pageId={page.id} number={numbers[i]} first={i === 0} last={endOf(blocks, i) === blocks.length} pages={pages} focused={cursor?.id === block.id}
            childless={block.type === 'toggle' && endOf(blocks, i) === i + 1}
            placeholder={blocks.length === 1 || cursor?.id === block.id ? (PLACEHOLDER[block.type] ?? 'Write, or type / for headings, lists and more') : (PLACEHOLDER[block.type] ?? '')}
            suggesting={cursor?.id === block.id && suggestions.length > 0 ? listId : undefined} active={selected}
            onChange={onChange} onKeyDown={onKeyDown} onPaste={onPaste} act={act} lift={lift}
          />
        ))}
      </div>
      <div className="quick-add" role="group" aria-label="Add to the end of the page">
        {QUICK_KINDS.map((kind) => (
          <button key={kind.key} type="button" onClick={() => act(last.id, { do: 'end', kind })}><kind.icon aria-hidden /><span>{kind.type === 'bulleted_list' ? 'List' : kind.label.replace(/ [23]$/, '')}</span></button>
        ))}
        {blocks.filter((b) => b.type === 'toggle').length > 1 && (
          <button type="button" className="fold-all" onClick={() => commit({ blocks: blocks.map((b) => (b.type === 'toggle' ? { ...b, properties: { ...b.properties, open: !someOpen } } : b)) })}>
            {someOpen ? <ChevronsDownUp aria-hidden /> : <ChevronsUpDown aria-hidden />}<span>{someOpen ? 'Fold all' : 'Open all'}</span>
          </button>
        )}
      </div>
      <button
        type="button" className="editor-tail" aria-label="Add text at the end"
        onClick={() => {
          if (last.type === 'paragraph' && !last.content && shown[blocks.length - 1]) return focusBlock(last.id, 0)
          // Below everything, not inside whatever comes last: that may be a closed toggle.
          const added = newBlock()
          commit({ blocks: [...latest.current, added], focus: { id: added.id, at: 0 } })
        }}
      />
      {selection && (
        <SelectionBar
          key={selection.id} field={selection.field} start={selection.at} end={selection.to} linking={linking} setLinking={setLinking}
          mark={(m) => format(selection.id, toggleMark(selection.content, selection.at, selection.to, m))} link={(url) => format(selection.id, linkTo(selection.content, selection.at, selection.to, url))}
          ask={() => askAbout(plainText(selection.content.slice(selection.at, selection.to)), page.id)}
        />
      )}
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
  | { do: 'move' | 'leave'; by: 1 | -1 }
  | { do: 'write'; content: string; typingIn?: string }
  | { do: 'delete' | 'duplicate' }
  | { do: 'add'; kind?: BlockKind }
  | { do: 'end'; kind: BlockKind }
  | { do: 'set'; properties: Block['properties'] }

interface RowProps {
  block: Block
  pageId: string
  number: number
  first: boolean
  last: boolean
  focused: boolean
  /** A toggle with nothing inside it. */
  childless: boolean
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

const BlockRow = memo(function BlockRow({ block, pageId, number, first, last, focused, childless, pages, placeholder, suggesting, active, onChange, onKeyDown, onPaste, act, lift }: RowProps) {
  const { type, content, properties } = block
  const checked = properties.checked === true
  const kind = kindOf(block)
  const closed = properties.open === false
  const [copied, setCopied] = useState(false)
  const press = useRef<number | null>(null)
  return (
    <div data-key={block.id} style={{ '--depth': depth(block) } as React.CSSProperties} className={`block block-${kind.key}${checked && type === 'checklist' ? ' is-done' : ''}`}>
      <div className="block-tools">
        <Menu label="Add below" className="block-menu" trigger={(props) => <IconButton size="small" label="Add a line below" icon={<Plus />} {...props} tabIndex={-1} />}>
          {BLOCK_KINDS.map((k) => <MenuItem key={k.key} icon={<k.icon aria-hidden />} end={k.hint && <kbd>{k.hint}</kbd>} onSelect={() => act(block.id, { do: 'add', kind: k })}>{k.label}</MenuItem>)}
        </Menu>
        <Menu
          label="Block options" className="block-menu"
          trigger={(props) => <IconButton size="small" label={`Options for this ${NAME[type].toLowerCase()}`} title="Options. Drag to move" className="block-grip" icon={<GripVertical />} {...props} onPointerDown={lift} />}
        >
          {type !== 'divider' && (
            <>
              <MenuLabel>Turn into</MenuLabel>
              <MenuTiles>
                {BLOCK_KINDS.filter((k) => k.type !== 'divider').map((k) => (
                  <MenuTile key={k.key} icon={<k.icon aria-hidden />} checked={k.key === kind.key} label={k.label} onSelect={() => act(block.id, { do: 'type', kind: k })} />
                ))}
              </MenuTiles>
              <MenuDivider />
            </>
          )}
          {content.trim() && <MenuItem icon={<MessageCircleQuestion aria-hidden />} onSelect={() => askAbout(type === 'code' ? content : plainText(content), pageId)}>Ask ChatGPT about this</MenuItem>}
          <MenuItem icon={<CopyPlus aria-hidden />} onSelect={() => act(block.id, { do: 'duplicate' })}>Duplicate</MenuItem>
          <MenuItem icon={<ArrowUp aria-hidden />} disabled={first} onSelect={() => act(block.id, { do: 'move', by: -1 })}>Move up</MenuItem>
          <MenuItem icon={<ArrowDown aria-hidden />} disabled={last} onSelect={() => act(block.id, { do: 'move', by: 1 })}>Move down</MenuItem>
          <MenuItem icon={<Trash2 aria-hidden />} danger onSelect={() => act(block.id, { do: 'delete' })}>Delete</MenuItem>
        </Menu>
      </div>
      {type === 'checklist' && (
        <input
          type="checkbox" className="check" checked={checked} aria-label={content ? `Done: ${plainText(content)}` : 'Done'}
          onChange={(e) => act(block.id, { do: 'set', properties: { checked: e.target.checked } })}
        />
      )}
      {type === 'bulleted_list' && <span className="marker" aria-hidden>•</span>}
      {type === 'numbered_list' && <span className="marker" aria-hidden>{number}.</span>}
      {type === 'toggle' && (
        <button type="button" className="fold" aria-expanded={!closed} aria-label={`${closed ? 'Open' : 'Close'} ${content.trim() ? `“${plainText(content)}”` : 'this toggle'}`} onClick={() => act(block.id, { do: 'set', properties: { open: closed } })}>
          <ChevronRight aria-hidden />
        </button>
      )}
      {type === 'callout' && (
        <Popover label="Sign" className="pop-emoji" trigger={(props) => <button type="button" className="callout-sign" aria-label="Change the sign" {...props}>{properties.icon ?? '💡'}</button>}>
          {(close) => <EmojiBoard autoFocus value={properties.icon ?? '💡'} onPick={(icon) => { close(); act(block.id, { do: 'set', properties: { icon } }) }} />}
        </Popover>
      )}
      {type === 'divider' ? <hr /> : type === 'table' ? (
        <TableBlock block={block} write={(next, typingIn) => act(block.id, { do: 'write', content: next, typingIn })} setHeader={(header) => act(block.id, { do: 'set', properties: { header } })} leave={(by) => act(block.id, { do: 'leave', by })} />
      ) : (
        <div className="block-text">
          {type === 'code' && (
            <div className="code-head">
              <select className="input input-compact" aria-label="Language" value={properties.language ?? 'plain'} onChange={(e) => act(block.id, { do: 'set', properties: { language: e.target.value } })}>
                {!LANGUAGES.some(([v]) => v === (properties.language ?? 'plain')) && <option>{properties.language}</option>}
                {LANGUAGES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <button type="button" className="text-button" onClick={() => void navigator.clipboard.writeText(content).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600) }).catch(() => {})}>
                {copied ? <Check aria-hidden /> : <Copy aria-hidden />}<span role="status">{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          )}
          <div className="grow">
            {/* Sets the height of the field and shows its marks and links. */}
            <div className="grow-text" aria-hidden>{type === 'code' ? <CodeText code={content} language={properties.language} /> : renderText(content, pages, focused)}{'\u200b'}</div>
            <textarea
              data-block={block.id} rows={1} value={content} placeholder={placeholder} spellCheck={type !== 'code'} aria-label={NAME[type]}
              aria-autocomplete={type === 'code' ? undefined : 'list'} aria-controls={suggesting} aria-activedescendant={suggesting ? `${suggesting}-${active}` : undefined}
              onChange={(e) => onChange(block.id, e.target.value, e.target.selectionStart)}
              onKeyDown={(e) => onKeyDown(e, block.id)}
              onPaste={(e) => onPaste(e, block.id)}
              // Signs are hidden until the cursor is here, so the letter that was pressed is not where the field thinks it is.
              onPointerDown={(e) => { press.current = focused || type === 'code' ? null : offsetAt(e.currentTarget.previousElementSibling as HTMLElement, e.clientX, e.clientY) }}
              onClick={(e) => {
                const field = e.currentTarget
                if (press.current !== null && field.selectionStart === field.selectionEnd) field.setSelectionRange(press.current, press.current)
                press.current = null
              }}
            />
          </div>
          {type === 'toggle' && !closed && childless && <button type="button" className="fold-empty" onClick={() => act(block.id, { do: 'add' })}>Empty. Write something inside.</button>}
        </div>
      )}
    </div>
  )
})
