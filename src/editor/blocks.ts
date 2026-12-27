import type { Block, BlockType } from '../lib/types'
import { EMPTY_TABLE, cellText } from './table'

/** Pure operations on a page's list of blocks. */

const DEFAULTS: Partial<Record<BlockType, Block['properties']>> = { heading: { level: 2 }, checklist: { checked: false }, toggle: { open: true }, callout: { icon: '💡' }, table: { header: true } }

export const newBlock = (type: BlockType = 'paragraph', content = '', properties: Block['properties'] = {}): Block => ({
  id: crypto.randomUUID(),
  type,
  content: type === 'table' && !content ? EMPTY_TABLE : content,
  properties: { ...DEFAULTS[type], ...properties },
})

const propertyKey = ({ properties: p = {} }: Block) => [p.level, p.checked === true, p.language, p.indent ?? 0, p.open !== false, p.icon, p.header !== false].join('|')
export const sameBlock = (a: Block, b: Block) => a.type === b.type && a.content === b.content && propertyKey(a) === propertyKey(b)
export const sameBlocks = (a: Block[], b: Block[]) => a.length === b.length && a.every((x, i) => sameBlock(x, b[i]))

/**
 * Combines two sets of changes to the same page. Returns null when both sides changed the same
 * block, or when the structure differs in a way that needs a person to decide.
 */
export function mergeBlocks(base: Block[], mine: Block[], theirs: Block[]): Block[] | null {
  const baseById = new Map(base.map((b) => [b.id, b]))
  const theirsById = new Map(theirs.map((b) => [b.id, b]))
  // Their side may edit blocks and add some at the end, as ticking a task or an automation does.
  if (base.some((b, i) => theirs[i]?.id !== b.id)) return null

  const merged: Block[] = []
  for (const block of mine) {
    const before = baseById.get(block.id)
    const other = theirsById.get(block.id)
    if (!before || !other || sameBlock(before, other)) merged.push(block)
    else if (sameBlock(before, block) || sameBlock(block, other)) merged.push(other)
    else return null
  }
  const mineIds = new Set(mine.map((b) => b.id))
  // Something I removed was changed by them.
  if (base.some((b) => !mineIds.has(b.id) && !sameBlock(b, theirsById.get(b.id)!))) return null
  return [...merged, ...theirs.slice(base.length)]
}

const isList = (type: BlockType) => type === 'bulleted_list' || type === 'numbered_list' || type === 'checklist'

// Depth

const MAX_DEPTH = 6
export const depth = (b: Block) => b.properties?.indent ?? 0
const atDepth = (b: Block, indent: number): Block => {
  const { indent: _, ...properties } = b.properties
  const d = Math.min(MAX_DEPTH, indent)
  return d === depth(b) ? b : { ...b, properties: d > 0 ? { ...properties, indent: d } : properties }
}
/** The position after everything that sits inside a block. */
export function endOf(blocks: Block[], index: number): number {
  let end = index + 1
  while (end < blocks.length && depth(blocks[end]) > depth(blocks[index])) end++
  return end
}
/** Nothing may sit more than one step deeper than what is above it. */
function settle(blocks: Block[]): Block[] {
  let allowed = 0
  return blocks.map((b) => {
    const next = atDepth(b, Math.min(depth(b), allowed))
    allowed = depth(next) + 1
    return next
  })
}
/** Which blocks can be seen. What is inside a closed toggle cannot. */
export function visible(blocks: Block[]): boolean[] {
  let cut = Infinity
  return blocks.map((b) => {
    if (depth(b) > cut) return false
    cut = b.type === 'toggle' && b.properties.open === false ? depth(b) : Infinity
    return true
  })
}
/** Moves a block, with everything inside it, a step in or out. A closed toggle opens to take it in, or it would be gone from sight. Null when it cannot go further. */
export function indentBlock(blocks: Block[], index: number, by: 1 | -1): Block[] | null {
  const to = depth(blocks[index]) + by
  if (to < 0 || to > MAX_DEPTH || (by > 0 && (index === 0 || to > depth(blocks[index - 1]) + 1))) return null
  const end = endOf(blocks, index)
  let into = by > 0 ? index - 1 : -1
  while (into >= 0 && depth(blocks[into]) >= to) into--
  const opens = blocks[into]?.type === 'toggle' && blocks[into].properties.open === false
  return settle(blocks.map((b, i) => (i >= index && i < end ? atDepth(b, depth(b) + by) : opens && i === into ? { ...b, properties: { ...b.properties, open: true } } : b)))
}

/** Position of each numbered item within its own run of items. Deeper blocks do not end a run. */
export function listNumbers(blocks: Block[]): number[] {
  const counts: number[] = []
  return blocks.map((b) => {
    const d = depth(b)
    counts.length = Math.min(counts.length, d + 1)
    return (counts[d] = b.type === 'numbered_list' ? (counts[d] ?? 0) + 1 : 0)
  })
}

export interface Edit {
  blocks: Block[]
  /** Where the cursor goes next, and how far the selection reaches. */
  focus?: { id: string; at: number; to?: number }
}

const replace = (blocks: Block[], index: number, ...next: Block[]) => [...blocks.slice(0, index), ...next, ...blocks.slice(index + 1)]

export function setType(blocks: Block[], index: number, type: BlockType, level?: 1 | 2 | 3): Block[] {
  const { id, type: was, content, properties } = blocks[index]
  if (was === type && type !== 'heading') return blocks
  const flat = was === 'table' ? content.split(/[\t\n]/).filter(Boolean).join(' ') : content
  return replace(blocks, index, atDepth({
    ...newBlock(type, type === 'table' ? (flat ? `${cellText(flat)}${EMPTY_TABLE}` : '') : flat, type === 'heading' ? { level: level ?? 2 } : type === 'code' ? { language: properties.language ?? 'plain' } : {}),
    id,
  }, properties.indent ?? 0))
}

/** Enter: splits at the cursor, continues lists, opens into a toggle, and steps out from an empty line. */
export function splitBlock(blocks: Block[], index: number, start: number, end: number): Edit {
  const block = blocks[index]
  const { type } = block
  const d = depth(block)
  if (!block.content && (isList(type) || type === 'toggle' || d > 0)) {
    const out = d > 0 ? indentBlock(blocks, index, -1)! : setType(blocks, index, 'paragraph')
    return { blocks: out, focus: { id: block.id, at: 0 } }
  }
  const before = block.content.slice(0, start)
  const after = block.content.slice(end)
  if (!before && after) {
    // Cursor at the start: add a line above and keep this block, and its links from elsewhere, intact.
    const above = atDepth(newBlock(isList(type) ? type : 'paragraph'), d)
    return { blocks: replace(blocks, index, above, { ...block, content: after }), focus: { id: block.id, at: 0 } }
  }
  const closed = type === 'toggle' && block.properties.open === false
  const next = atDepth(newBlock(isList(type) || closed ? type : 'paragraph', after), type === 'toggle' && !closed ? d + 1 : d)
  const kept = replace(blocks, index, { ...block, content: before })
  const at = closed ? endOf(blocks, index) : index + 1
  return { blocks: [...kept.slice(0, at), next, ...kept.slice(at)], focus: { id: next.id, at: 0 } }
}

/** The nearest block above that can be seen. */
function above(blocks: Block[], index: number): number {
  const seen = visible(blocks)
  let i = index - 1
  while (i >= 0 && !seen[i]) i--
  return i
}

/** Backspace at the start: first becomes plain text, then steps out, then joins the block above. Null when there is nothing to do. */
export function joinBackward(blocks: Block[], index: number): Edit | null {
  const block = blocks[index]
  if (block.type !== 'paragraph') return { blocks: setType(blocks, index, 'paragraph'), focus: { id: block.id, at: 0 } }
  if (depth(block) > 0) return { blocks: indentBlock(blocks, index, -1)!, focus: { id: block.id, at: 0 } }
  if (index === 0) return null
  const up = above(blocks, index)
  const target = blocks[up]
  const at = target.content.length
  if (target.type === 'divider') return { blocks: settle(blocks.filter((_, i) => i !== up)), focus: { id: block.id, at: 0 } }
  if (target.type === 'code' || target.type === 'table') return { blocks: block.content ? blocks : settle(blocks.filter((_, i) => i !== index)), focus: { id: target.id, at } }
  const joined = blocks.map((b, i) => (i === up ? { ...b, content: b.content + block.content } : b)).filter((_, i) => i !== index)
  return { blocks: settle(joined), focus: { id: target.id, at } }
}

/** A toggle goes with what is inside it. What is inside anything else stays, one step further out. */
export function removeBlock(blocks: Block[], index: number): Edit {
  const end = endOf(blocks, index)
  const toggle = blocks[index].type === 'toggle'
  const next = blocks.flatMap((b, i) => (i < index || i >= end ? [b] : i === index || toggle ? [] : [atDepth(b, depth(b) - 1)]))
  if (!next.length) next.push(newBlock())
  const settled = settle(next)
  const target = settled[Math.max(0, above(settled, Math.min(index, settled.length)))]
  return { blocks: settled, focus: { id: target.id, at: target.content.length } }
}

export function duplicateBlock(blocks: Block[], index: number): Edit {
  const end = endOf(blocks, index)
  const copy = blocks.slice(index, end).map((b) => ({ ...b, id: crypto.randomUUID() }))
  return { blocks: [...blocks.slice(0, end), ...copy, ...blocks.slice(end)], focus: { id: copy[0].id, at: copy[0].content.length } }
}

/** Puts a block, with what is inside it, right before or after another. Where a place has several depths, as after the last line in a toggle, it keeps its own if it can. */
export function dropBlock(blocks: Block[], index: number, target: number, after: boolean): Block[] {
  const end = endOf(blocks, index)
  if (target >= index && target < end) return blocks
  const closed = blocks[target].type === 'toggle' && blocks[target].properties.open === false
  const place = after ? (closed ? endOf(blocks, target) : target + 1) : target
  const next = blocks[place >= index && place < end ? end : place]
  const beside = depth(blocks[target])
  const least = next ? depth(next) : 0
  // After an open toggle that holds something, the first place is inside it.
  const d = after ? Math.max(least, Math.min(Math.max(beside, least), depth(blocks[index]))) : beside
  const shift = d - depth(blocks[index])
  const moved = blocks.slice(index, end).map((b) => atDepth(b, Math.max(0, depth(b) + shift)))
  const rest = blocks.filter((_, i) => i < index || i >= end)
  const at = place > index ? place - (end - index) : place
  return settle([...rest.slice(0, at), ...moved, ...rest.slice(at)])
}

/** One place up or down among the blocks that can be seen. */
export function moveBlock(blocks: Block[], index: number, by: 1 | -1): Block[] {
  const seen = visible(blocks)
  let to = by > 0 ? endOf(blocks, index) : index - 1
  while (to > 0 && to < blocks.length && !seen[to]) to += by
  return to < 0 || to >= blocks.length ? blocks : dropBlock(blocks, index, to, by > 0)
}

const PREFIXES: [RegExp, BlockType, Block['properties']?][] = [
  [/^#\s/, 'heading', { level: 1 }],
  [/^##\s/, 'heading', { level: 2 }],
  [/^###\s/, 'heading', { level: 3 }],
  [/^(?:[-*]\s)?\[[xX]\]\s/, 'checklist', { checked: true }],
  [/^(?:[-*]\s)?\[\s?\]\s/, 'checklist', { checked: false }],
  [/^[-*•]\s/, 'bulleted_list'],
  [/^\d{1,3}[.)]\s/, 'numbered_list'],
]

/** Reads Markdown-style markers at the start of a line. */
export function parseLine(line: string): Block {
  for (const [pattern, type, properties] of PREFIXES) {
    const match = pattern.exec(line)
    if (match) return newBlock(type, line.slice(match[0].length), properties)
  }
  return newBlock('paragraph', line)
}

/** Signs that only mean something while typing. In pasted text the same ones are read as Markdown. */
const TYPED: [RegExp, BlockType][] = [[/^>\s/, 'toggle'], [/^["“”]\s/, 'quote'], [/^!!\s/, 'callout']]

/** Turns a paragraph into another type once a marker such as "# " or "- " has been typed. */
export function applyMarker(blocks: Block[], index: number): Edit | null {
  const block = blocks[index]
  if (block.type !== 'paragraph') return null
  const become = (next: Block): Edit => ({ blocks: replace(blocks, index, atDepth({ ...next, id: block.id }, depth(block))), focus: { id: block.id, at: 0 } })
  if (block.content === '```') return become(newBlock('code', '', { language: 'plain' }))
  if (block.content === '---') return insertDivider(blocks, index)
  for (const [pattern, type] of TYPED) {
    const match = pattern.exec(block.content)
    if (match) return become(newBlock(type, block.content.slice(match[0].length)))
  }
  const parsed = parseLine(block.content)
  return parsed.type === 'paragraph' ? null : become(parsed)
}

/** Turns a line into a divider and gives the cursor somewhere to go. */
export function insertDivider(blocks: Block[], index: number): Edit {
  const d = depth(blocks[index])
  const line = atDepth({ ...newBlock('divider'), id: blocks[index].id }, d)
  const next = atDepth(newBlock(), d)
  return { blocks: replace(blocks, index, line, next), focus: { id: next.id, at: 0 } }
}

const joins = (b: Block) => b.type !== 'code' && b.type !== 'table' && b.type !== 'divider'

/** Puts blocks where the cursor is. Null when the browser's own paste is right. */
export function insertBlocks(blocks: Block[], index: number, start: number, end: number, pasted: Block[]): Edit | null {
  const block = blocks[index]
  if (block.type === 'code' || block.type === 'table' || !pasted.length) return null
  const before = block.content.slice(0, start)
  const after = block.content.slice(end)
  const d = depth(block)
  const added = pasted.map((b) => atDepth(b, depth(b) + d))
  // What stood behind the cursor continues the last line, if that is a line.
  if (!joins(added[added.length - 1])) added.push(atDepth(newBlock(), d))
  const last = added[added.length - 1]
  const at = last.content.length
  const result = [...(before ? [{ ...block, content: before }] : []), ...added.slice(0, -1), { ...last, content: last.content + after }]
  if (!before) result[0] = { ...result[0], id: block.id }
  const focusBlock = result[result.length - 1]
  return { blocks: settle(replace(blocks, index, ...result)), focus: { id: focusBlock.id, at } }
}
