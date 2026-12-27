import { describe, expect, it } from 'vitest'
import { shadeCode } from '../../src/editor/highlight'
import { linkTo, parseInline, plainText, toggleMark, type InlineNode, type Mark } from '../../src/editor/inline'
import { addColumn, addRow, readTable, removeColumn, removeRow, setCell, writeTable } from '../../src/editor/table'
import { springFrames } from '../../src/ui/sheet'

const kinds = (nodes: InlineNode[]): unknown[] => nodes.map((n) => (n.children.length ? [n.kind, kinds(n.children)] : n.kind))

describe('marks inside a line', () => {
  it('reads each one, and one inside another', () => {
    expect(kinds(parseInline('a **b** *c* ~~d~~ ==e== `f`'))).toEqual(['text', ['bold', ['text']], 'text', ['italic', ['text']], 'text', ['strike', ['text']], 'text', ['highlight', ['text']], 'text', 'code'])
    expect(kinds(parseInline('**a *b* c**'))).toEqual([['bold', ['text', ['italic', ['text']], 'text']]])
    expect(parseInline('see [notes](https://example.com/a) and [[Start here]] or https://example.com.').map((n) => n.target).filter(Boolean)).toEqual(['https://example.com/a', 'Start here', 'https://example.com'])
  })
  it('leaves sums, comparisons and code alone', () => {
    for (const s of ['2 * 3 * 4', 'a == b and c == d', '5 ** 2 ** 3', '[x](javascript:alert(1))', 'a ~~ b']) expect(kinds(parseInline(s))).toEqual(['text'])
    expect(kinds(parseInline('`**x**`'))).toEqual(['code'])
  })
  it('covers every character once, so what is drawn lines up with what is typed', () => {
    const s = 'x **b *i* ~~s~~** `c` [l](https://a.co/b_(c)) [[P]] ==h== *a** b* https://a.co/x?y=1)'
    let at = 0
    for (const n of parseInline(s)) { expect(n.start).toBe(at); at = n.end }
    expect(at).toBe(s.length)
  })
  it('puts a mark on and takes it off again', () => {
    for (const mark of ['bold', 'italic', 'strike', 'highlight', 'code'] as Mark[]) {
      const on = toggleMark('one two three', 4, 8, mark)
      expect(on.content.slice(on.start, on.end)).toBe('two')
      expect(kinds(parseInline(on.content))[1]).toEqual(mark === 'code' ? 'code' : [mark, ['text']])
      expect(toggleMark(on.content, on.start, on.end, mark).content).toBe('one two three')
    }
    expect(toggleMark('**a**', 0, 5, 'bold').content).toBe('a')
    expect(toggleMark('**a**', 2, 3, 'italic').content).toBe('***a***')
    expect(toggleMark('***a***', 3, 4, 'bold').content).toBe('*a*')
  })
  it('links words, and gives the words alone where looks are not shown', () => {
    expect(linkTo('see notes', 4, 9, 'https://a.co').content).toBe('see [notes](https://a.co)')
    expect(plainText('**a** ==b== [c](https://a.co) [[D]] 2 * 3')).toBe('a b c [[D]] 2 * 3')
  })
})

describe('tables', () => {
  const rows = [['a', 'b'], ['c', 'd']]
  it('reads back what it wrote, and evens out rows', () => {
    expect(readTable(writeTable(rows))).toEqual(rows)
    expect(readTable('a\tb\tc\nd')).toEqual([['a', 'b', 'c'], ['d', '', '']])
    expect(writeTable(setCell(rows, 0, 0, 'x\ty\nz'))).toBe('x y z\tb\nc\td')
  })
  it('adds and removes rows and columns, but never the last', () => {
    expect(addRow(rows, 1)).toEqual([['a', 'b'], ['', ''], ['c', 'd']])
    expect(addColumn(rows, 2)).toEqual([['a', 'b', ''], ['c', 'd', '']])
    expect(removeRow(rows, 0)).toEqual([['c', 'd']])
    expect(removeColumn(rows, 0)).toEqual([['b'], ['d']])
    expect(removeRow([['a']], 0)).toEqual([['a']])
    expect(removeColumn([['a']], 0)).toEqual([['a']])
  })
})

describe('code colours', () => {
  const shades = (code: string, language: string) => shadeCode(code, language).filter(([s]) => s).map(([s, t]) => `${s}:${t.trim()}`)
  it('knows the parts of a line', () => {
    expect(shades('const a = "x" // hi', 'javascript')).toEqual(['keyword:const', 'string:"x"', 'comment:// hi'])
    expect(shades('def f(n): # go\n  return 12', 'python')).toEqual(['keyword:def', 'name:f', 'comment:# go', 'keyword:return', 'number:12'])
    expect(shades('{"a": "b", "c": null}', 'json')).toEqual(['name:"a"', 'string:"b"', 'name:"c"', 'keyword:null'])
  })
  it('never changes the code itself', () => {
    const code = 'a = `x ${b}` /* open\n "not closed\n <b>&amp;</b> 1_000px'
    for (const l of ['javascript', 'typescript', 'python', 'sql', 'html', 'css', 'json', 'bash', 'plain', 'markdown']) expect(shadeCode(code, l).map(([, t]) => t).join('')).toBe(code)
  })
})

it('a sheet springs past its place and comes to rest there', () => {
  const frames = springFrames(600)
  expect(frames[0]).toBe(600)
  expect(frames.at(-1)).toBe(0)
  expect(Math.min(...frames)).toBeLessThan(-5)
  expect(Math.min(...frames)).toBeGreaterThan(-90)
  expect(frames.length / 60).toBeLessThan(1)
})
