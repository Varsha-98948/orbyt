import type { Block, BlockType } from '../lib/types'

/** Pure operations on a page's list of blocks. */

export const newBlock = (type: BlockType = 'paragraph', content = '', properties: Block['properties'] = {}): Block => ({
  id: crypto.randomUUID(),
  type,
  content,
  properties: type === 'heading' ? { level: 2, ...properties } : type === 'checklist' ? { checked: false, ...properties } : properties,
})

const propertyKey = (b: Block) => `${b.properties?.level ?? ''}|${b.properties?.checked === true}|${b.properties?.language ?? ''}`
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

/** Position of each numbered item within its own run of items. */
export function listNumbers(blocks: Block[]): number[] {
  let n = 0
  return blocks.map((b) => (n = b.type === 'numbered_list' ? n + 1 : 0))
}

export interface Edit {
  blocks: Block[]
  /** Where the cursor goes next. */
  focus?: { id: string; at: number }
}

const replace = (blocks: Block[], index: number, ...next: Block[]) => [...blocks.slice(0, index), ...next, ...blocks.slice(index + 1)]

export function setType(blocks: Block[], index: number, type: BlockType, level?: 1 | 2 | 3): Block[] {
  const { id, content, properties } = blocks[index]
  return replace(blocks, index, {
    ...newBlock(type, content, type === 'heading' ? { level: level ?? 2 } : type === 'code' ? { language: properties.language ?? 'plain' } : {}),
    id,
  })
}

/** Enter: splits at the cursor, continues lists, and leaves a list from an empty item. */
export function splitBlock(blocks: Block[], index: number, start: number, end: number): Edit {
  const block = blocks[index]
  if (isList(block.type) && !block.content) return { blocks: setType(blocks, index, 'paragraph'), focus: { id: block.id, at: 0 } }
  const before = block.content.slice(0, start)
  const after = block.content.slice(end)
  if (!before && after) {
    // Cursor at the start: add a line above and keep this block, and its links from elsewhere, intact.
    const above = newBlock(isList(block.type) ? block.type : 'paragraph')
    return { blocks: replace(blocks, index, above, { ...block, content: after }), focus: { id: block.id, at: 0 } }
  }
  const next = newBlock(isList(block.type) ? block.type : 'paragraph', after)
  return { blocks: replace(blocks, index, { ...block, content: before }, next), focus: { id: next.id, at: 0 } }
}

/** Backspace at the start: first becomes plain text, then joins the block above. Null when there is nothing to do. */
export function joinBackward(blocks: Block[], index: number): Edit | null {
  const block = blocks[index]
  if (block.type !== 'paragraph') return { blocks: setType(blocks, index, 'paragraph'), focus: { id: block.id, at: 0 } }
  if (index === 0) return null
  const above = blocks[index - 1]
  const at = above.content.length
  if (above.type === 'code' && block.content) return { blocks, focus: { id: above.id, at } }
  return {
    blocks: [...blocks.slice(0, index - 1), { ...above, content: above.content + block.content }, ...blocks.slice(index + 1)],
    focus: { id: above.id, at },
  }
}

export function removeBlock(blocks: Block[], index: number): Edit {
  const next = blocks.filter((_, i) => i !== index)
  if (!next.length) next.push(newBlock())
  const target = next[Math.max(0, index - 1)]
  return { blocks: next, focus: { id: target.id, at: target.content.length } }
}

export function moveBlock(blocks: Block[], index: number, by: -1 | 1): Block[] {
  const to = index + by
  if (to < 0 || to >= blocks.length) return blocks
  const next = [...blocks]
  ;[next[index], next[to]] = [next[to], next[index]]
  return next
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

/** Turns a paragraph into another type once a marker such as "# " or "- " has been typed. */
export function applyMarker(blocks: Block[], index: number): Edit | null {
  const block = blocks[index]
  if (block.type !== 'paragraph') return null
  if (block.content === '```') {
    return { blocks: replace(blocks, index, { ...newBlock('code', '', { language: 'plain' }), id: block.id }), focus: { id: block.id, at: 0 } }
  }
  const parsed = parseLine(block.content)
  if (parsed.type === 'paragraph') return null
  return { blocks: replace(blocks, index, { ...parsed, id: block.id }), focus: { id: block.id, at: 0 } }
}

/** Pastes several lines as separate blocks. Null when the browser's own paste is right. */
export function pasteText(blocks: Block[], index: number, start: number, end: number, text: string): Edit | null {
  const block = blocks[index]
  if (block.type === 'code' || !/\r?\n/.test(text.trim())) return null
  const pasted: Block[] = []
  let code: string[] | null = null
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (/^```/.test(line)) {
      if (code) pasted.push(newBlock('code', code.join('\n'), { language: 'plain' }))
      code = code ? null : []
    } else if (code) code.push(line)
    else if (line.trim()) pasted.push(parseLine(line.trimEnd()))
  }
  if (code) pasted.push(newBlock('code', code.join('\n'), { language: 'plain' }))
  if (!pasted.length) return null

  const before = block.content.slice(0, start)
  const after = block.content.slice(end)
  const last = pasted[pasted.length - 1]
  const at = last.content.length
  const result = [...(before ? [{ ...block, content: before }] : []), ...pasted.slice(0, -1), { ...last, content: last.content + after }]
  if (!before) result[0] = { ...result[0], id: block.id }
  const focusBlock = result[result.length - 1]
  return { blocks: replace(blocks, index, ...result), focus: { id: focusBlock.id, at } }
}
