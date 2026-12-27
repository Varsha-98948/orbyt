import { describe, expect, it } from 'vitest'
import { applyMarker, insertBlocks, joinBackward, listNumbers, mergeBlocks, moveBlock, newBlock, removeBlock, splitBlock } from '../../src/editor/blocks'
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
