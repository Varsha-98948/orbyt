import { describe, expect, it } from 'vitest'
import { htmlToBlocks, plainLine, readClipboard, textToBlocks } from '../../src/editor/importText'
import type { Block } from '../../src/lib/types'

const brief = (blocks: Block[]) => blocks.map((b) => [b.type, b.content])

describe('Markdown, as ChatGPT’s copy button gives it', () => {
  it('takes marks off a line and leaves sums and names alone', () => {
    expect(plainLine('**Mitosis** is *cell* division, see `n = 2` and ~~this~~')).toBe('Mitosis is cell division, see n = 2 and this')
    expect(plainLine('2 * 3 * 4 = 24, my_file_name, __init__ stays inside `__init__`')).toBe('2 * 3 * 4 = 24, my_file_name, init stays inside __init__')
    expect(plainLine('[Osmosis](https://example.com/o "t") and [[Start here]]')).toBe('Osmosis (https://example.com/o) and [[Start here]]')
    expect(plainLine('Costs \\$5 and \\(E = mc^2\\)')).toBe('Costs \\$5 and E = mc^2')
  })
  it('keeps headings, nested lists, tasks, quotes and code', () => {
    const blocks = textToBlocks('# One\n#### Four ####\n\n---\n1. **First**\n   - inner\n- [x] done\n> said\n\n```py\nprint("*hi*")\n\nx = 1\n```\n')
    expect(brief(blocks)).toEqual([
      ['heading', 'One'], ['heading', 'Four'], ['numbered_list', 'First'], ['bulleted_list', 'inner'], ['checklist', 'done'], ['paragraph', 'said'], ['code', 'print("*hi*")\n\nx = 1'],
    ])
    expect(blocks[1].properties.level).toBe(3)
    expect(blocks[4].properties.checked).toBe(true)
    expect(blocks[6].properties.language).toBe('python')
  })
  it('lines up a small table and spells out a wide one', () => {
    expect(brief(textToBlocks('| Phase | Cells |\n|---|:-:|\n| Mitosis | 2 |\n| Meiosis | 4 |\nafter'))).toEqual([
      ['code', 'Phase    Cells\n───────  ─────\nMitosis  2\nMeiosis  4'], ['paragraph', 'after'],
    ])
    const long = 'a rather long explanation that would never fit beside another one'
    expect(brief(textToBlocks(`| Term | Meaning | Example |\n| --- | --- | --- |\n| Osmosis | ${long} | water |`))).toEqual([['bulleted_list', `Osmosis: Meaning: ${long}; Example: water`]])
  })
})

const data = (parts: Record<string, string>) => ({ getData: (type: string) => parts[type] ?? '' })
describe.runIf(typeof DOMParser === 'function')('rich text, as a selection gives it', () => {
  it('reads structure and ignores buttons', () => {
    const html = `<h3>Cell <b>division</b></h3><p>Two kinds:<br>see <a href="https://example.com/x">notes</a></p>
      <ol><li><p>Mitosis</p><ul><li>two cells</li></ul></li><li>Meiosis</li></ol>
      <pre><div><button>Copy code</button></div><code class="hljs language-js">let a = 1\nlet b\n</code></pre>
      <p>Energy <span class="katex"><span class="katex-mathml"><math><annotation encoding="application/x-tex">E = mc^2</annotation></math></span><span class="katex-html">E=mc2</span></span></p><hr>
      <ul><li><input type="checkbox" checked> read it</li></ul>`
    const blocks = htmlToBlocks(html)
    expect(brief(blocks)).toEqual([
      ['heading', 'Cell division'], ['paragraph', 'Two kinds:'], ['paragraph', 'see notes (https://example.com/x)'], ['numbered_list', 'Mitosis'], ['bulleted_list', 'two cells'],
      ['numbered_list', 'Meiosis'], ['code', 'let a = 1\nlet b'], ['paragraph', 'Energy E = mc^2'], ['checklist', 'read it'],
    ])
    expect(blocks[6].properties.language).toBe('javascript')
    expect(blocks[8].properties.checked).toBe(true)
  })
  it('runs nothing that was in it', () => {
    expect(brief(htmlToBlocks('<p>ok<script>window.bad = 1</script><img src=x onerror="window.bad = 1"></p>'))).toEqual([['paragraph', 'ok']])
    expect((globalThis as { bad?: number }).bad).toBeUndefined()
  })
})
it('prefers plain text when the rich copy has no structure', () => {
  expect(brief(readClipboard(data({ 'text/html': '<div><span>- a</span></div>', 'text/plain': '- a\n- b' })))).toEqual([['bulleted_list', 'a'], ['bulleted_list', 'b']])
})
