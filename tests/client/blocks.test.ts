import { describe, expect, it } from 'vitest'
import { applyMarker, dropBlock, duplicateBlock, endOf, indentBlock, insertBlocks, joinBackward, listNumbers, mergeBlocks, moveBlock, newBlock, removeBlock, setType, splitBlock, visible } from '../../src/editor/blocks'
import { textToBlocks } from '../../src/editor/importText'

const text = (blocks: { content: string }[]) => blocks.map((b) => b.content)
const p = (c: string) => newBlock('paragraph', c)

describe('typing', () => {
  it('Enter splits at the cursor and moves the cursor into the new block', () => {
    const blocks = [p('hello world')]
    const r = splitBlock(blocks, 0, 5, 6)
    expect(text(r.blocks)).toEqual(['hello', 'world'])
    expect(r.focus).toEqual({ id: r.blocks[1].id, at: 0 })
    expect(r.blocks[0].id).toBe(blocks[0].id)
  })
  it('Enter continues a list with an unticked item, and leaves it from an empty one', () => {
    const list = [newBlock('checklist', 'a', { checked: true })]
    const r = splitBlock(list, 0, 1, 1)
    expect(r.blocks[1]).toMatchObject({ type: 'checklist', properties: { checked: false } })
    expect(splitBlock(r.blocks, 1, 0, 0).blocks[1].type).toBe('paragraph')
  })
  it('Backspace joins with the block above without losing text', () => {
    const r = joinBackward([p('ab'), p('cd')], 1)!
    expect(text(r.blocks)).toEqual(['abcd'])
    expect(r.focus!.at).toBe(2)
    expect(joinBackward([p('x')], 0)).toBeNull()
    expect(joinBackward([newBlock('heading', 'x')], 0)!.blocks[0]).toMatchObject({ type: 'paragraph', content: 'x' })
  })
  it('recognises markers', () => {
    expect(applyMarker([p('# Title')], 0)!.blocks[0]).toMatchObject({ type: 'heading', content: 'Title', properties: { level: 1 } })
    expect(applyMarker([p('[] do')], 0)!.blocks[0]).toMatchObject({ type: 'checklist', content: 'do' })
    expect(applyMarker([p('1. one')], 0)!.blocks[0].type).toBe('numbered_list')
    expect(applyMarker([p('#hashtag')], 0)).toBeNull()
    expect(applyMarker([p('2026 was')], 0)).toBeNull()
  })
  it('pastes several lines as blocks between the text around the cursor', () => {
    const r = insertBlocks([p('startend')], 0, 5, 5, textToBlocks('- one\r\n\r\n```\nlet x\n  y\n```\ntwo'))!
    expect(r.blocks.map((b) => [b.type, b.content])).toEqual([['paragraph', 'start'], ['bulleted_list', 'one'], ['code', 'let x\n  y'], ['paragraph', 'twoend']])
    expect(insertBlocks([newBlock('code', '')], 0, 0, 0, textToBlocks('one'))).toBeNull()
  })
  it('always leaves one block, and numbers runs separately', () => {
    expect(removeBlock([p('x')], 0).blocks).toHaveLength(1)
    const n = () => newBlock('numbered_list', '')
    expect(listNumbers([n(), n(), p(''), n()])).toEqual([1, 2, 0, 1])
    expect(text(moveBlock([p('a'), p('b')], 1, -1))).toEqual(['b', 'a'])
  })
})

describe('toggles and nesting', () => {
  const at = (content: string, indent = 0, type: Parameters<typeof newBlock>[0] = 'paragraph', more = {}) => newBlock(type, content, { ...more, ...(indent ? { indent } : {}) })
  const toggle = (content: string, indent = 0, open = true) => at(content, indent, 'toggle', { open })
  const shape = (blocks: ReturnType<typeof p>[]) => blocks.map((b) => `${' '.repeat(b.properties.indent ?? 0)}${b.content}`)
  const tree = (open = true) => [toggle('T', 0, open), at('in', 1), at('deep', 2), p('after')]

  it('knows what belongs to a block, and hides it when the toggle is closed', () => {
    expect(endOf(tree(), 0)).toBe(3)
    expect(visible(tree())).toEqual([true, true, true, true])
    expect(visible(tree(false))).toEqual([true, false, false, true])
  })
  it('makes a toggle from "> ", a quote from a quotation mark, a callout, code and a divider', () => {
    expect(applyMarker([p('> Why?')], 0)!.blocks[0]).toMatchObject({ type: 'toggle', content: 'Why?' })
    expect(applyMarker([p('" said')], 0)!.blocks[0]).toMatchObject({ type: 'quote', content: 'said' })
    expect(applyMarker([p('!! mind')], 0)!.blocks[0]).toMatchObject({ type: 'callout', content: 'mind' })
    expect(applyMarker([p('```')], 0)!.blocks[0].type).toBe('code')
    expect(applyMarker([p('---')], 0)!.blocks.map((b) => b.type)).toEqual(['divider', 'paragraph'])
  })
  it('Enter goes into an open toggle and past a closed one', () => {
    expect(shape(splitBlock([toggle('T'), p('after')], 0, 1, 1).blocks)).toEqual(['T', ' ', 'after'])
    const past = splitBlock(tree(false), 0, 1, 1)
    expect(shape(past.blocks)).toEqual(['T', ' in', '  deep', '', 'after'])
    expect(past.focus!.id).toBe(past.blocks[3].id)
    expect(shape(splitBlock([toggle('T'), at('', 1)], 1, 0, 0).blocks)).toEqual(['T', ''])
  })
  it('moves in and out with what is inside, one step at a time', () => {
    const list = [at('a', 0, 'bulleted_list'), at('b', 0, 'bulleted_list'), at('c', 1, 'bulleted_list')]
    expect(shape(indentBlock(list, 1, 1)!)).toEqual(['a', ' b', '  c'])
    expect(indentBlock(list, 0, 1)).toBeNull()
    expect(indentBlock(list, 2, 1)).toBeNull()
    expect(indentBlock(list, 0, -1)).toBeNull()
  })
  it('moves, copies and removes a toggle whole', () => {
    expect(shape(moveBlock(tree(false), 0, 1))).toEqual(['after', 'T', ' in', '  deep'])
    expect(shape(moveBlock(tree(false), 3, -1))).toEqual(['after', 'T', ' in', '  deep'])
    const twice = duplicateBlock(tree(), 0).blocks
    expect(shape(twice)).toEqual(['T', ' in', '  deep', 'T', ' in', '  deep', 'after'])
    expect(new Set(twice.map((b) => b.id)).size).toBe(7)
    expect(shape(removeBlock(tree(), 0).blocks)).toEqual(['after'])
    // Anything else leaves what was under it behind.
    expect(shape(removeBlock([at('a', 0, 'bulleted_list'), at('b', 1)], 0).blocks)).toEqual(['b'])
  })
  it('drops into an open toggle, past a closed one, and never into itself', () => {
    expect(shape(dropBlock(tree(), 3, 0, true))).toEqual(['T', ' after', ' in', '  deep'])
    expect(shape(dropBlock([p('x'), ...tree(false)], 0, 1, true))).toEqual(['T', ' in', '  deep', 'x', 'after'])
    const same = tree()
    expect(dropBlock(same, 0, 2, true)).toBe(same)
  })
  it('a line that goes into a closed toggle opens it, so it stays in sight', () => {
    const next = indentBlock(tree(false), 3, 1)!
    expect(shape(next)).toEqual(['T', ' in', '  deep', ' after'])
    expect(visible(next)).toEqual([true, true, true, true])
  })
  it('a toggle dropped past an open one stands beside it, not inside', () => {
    const one = [at('one', 0, 'toggle'), at('a', 1), ...tree()]
    expect(shape(dropBlock(one, 0, 4, true))).toEqual(['T', ' in', '  deep', 'one', ' a', 'after'])
    // At the very end too, and what was inside may stay inside.
    expect(shape(dropBlock([...tree().slice(3), ...tree().slice(0, 3)], 0, 3, true))).toEqual(['T', ' in', '  deep', 'after'])
    expect(shape(dropBlock(tree().slice(0, 3), 1, 2, true))).toEqual(['T', ' in', '  deep'])
  })
  it('Backspace after a closed toggle joins its title, not the hidden text', () => {
    expect(shape(joinBackward(tree(false), 3)!.blocks)).toEqual(['Tafter', ' in', '  deep'])
  })
  it('keeps the words when a table becomes text, and the other way round', () => {
    expect(setType([newBlock('table', 'a\tb\nc\td')], 0, 'paragraph')[0].content).toBe('a b c d')
    expect(setType([p('a')], 0, 'table')[0].content.startsWith('a\t')).toBe(true)
  })
})

describe('merging changes made elsewhere', () => {
  const a = p('a'), b = newBlock('checklist', 'b'), c = p('c')
  const base = [a, b, c]
  it('combines changes to different blocks and additions at the end', () => {
    const mine = [{ ...a, content: 'A' }, b, p('new'), c]
    const theirs = [a, { ...b, properties: { checked: true } }, c, p('added')]
    const merged = mergeBlocks(base, mine, theirs)!
    expect(text(merged)).toEqual(['A', 'b', 'new', 'c', 'added'])
    expect(merged[1].properties.checked).toBe(true)
  })
  it('refuses to guess when both changed the same block or the order differs', () => {
    expect(mergeBlocks(base, [{ ...a, content: 'x' }, b, c], [{ ...a, content: 'y' }, b, c])).toBeNull()
    expect(mergeBlocks(base, [b, c], [{ ...a, content: 'y' }, b, c])).toBeNull()
    expect(mergeBlocks(base, [a, b, c], [b, a, c])).toBeNull()
  })
})
