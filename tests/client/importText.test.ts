import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { htmlToBlocks, readClipboard, textToBlocks, tidyLine } from '../../src/editor/importText'
import { readableMath } from '../../src/editor/math'
import type { Block } from '../../src/lib/types'

const brief = (blocks: Block[]) => blocks.map((b) => [b.type, b.content])
const indents = (blocks: Block[]) => blocks.map((b) => b.properties.indent ?? 0)

describe('Markdown, as ChatGPT’s copy button gives it', () => {
  it('keeps marks the one way Orbyt writes them, and leaves sums and names alone', () => {
    expect(tidyLine('__Mitosis__ is _cell_ division, see `n = 2` and ~~this~~')).toBe('**Mitosis** is *cell* division, see `n = 2` and ~~this~~')
    expect(tidyLine('2 * 3 * 4 = 24, my_file_name, `__init__` stays')).toBe('2 * 3 * 4 = 24, my_file_name, `__init__` stays')
    expect(tidyLine('[Osmosis](https://example.com/o "t") and [[Start here]]')).toBe('[Osmosis](https://example.com/o) and [[Start here]]')
    expect(tidyLine('Costs \\$5 and \\(E = mc^2\\)')).toBe('Costs \\$5 and E = mc²')
  })
  it('keeps headings, nested lists, tasks, quotes, dividers and code', () => {
    const blocks = textToBlocks('# One\n#### Four ####\n\n---\n1. **First**\n   - inner\n- [x] done\n> said\n> more\n\n```py\nprint("*hi*")\n\nx = 1\n```\n---\n')
    expect(brief(blocks)).toEqual([
      ['heading', 'One'], ['heading', 'Four'], ['divider', ''], ['numbered_list', '**First**'], ['bulleted_list', 'inner'], ['checklist', 'done'],
      ['quote', 'said\nmore'], ['code', 'print("*hi*")\n\nx = 1'],
    ])
    expect(indents(blocks)).toEqual([0, 0, 0, 0, 1, 0, 0, 0])
    expect(blocks[1].properties.level).toBe(3)
    expect(blocks[5].properties.checked).toBe(true)
    expect(blocks[7].properties.language).toBe('python')
  })
  it('makes a table of a table', () => {
    expect(brief(textToBlocks('| Phase | Cells |\n|---|:-:|\n| Mitosis | 2 |\n| Meiosis | 4 |\nafter'))).toEqual([
      ['table', 'Phase\tCells\nMitosis\t2\nMeiosis\t4'], ['paragraph', 'after'],
    ])
  })
})

describe('formulas', () => {
  it.each([
    ['6CO_2 + 6H_2O \\rightarrow C_6H_{12}O_6 + 6O_2', '6CO₂ + 6H₂O → C₆H₁₂O₆ + 6O₂'],
    ['\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}', '(-b ± √(b² - 4ac))/2a'],
    ['\\text{speed} = \\frac{d}{t}', 'speed = d/t'],
    ['\\left( x + 1 \\right)^{10}', '(x + 1)¹⁰'],
    ['e^{i\\pi} + 1 = 0', 'e^(iπ) + 1 = 0'],
  ])('%s', (tex, plain) => expect(readableMath(tex)).toBe(plain))
  it('ends, whatever it is given', () => {
    for (const tex of ['\\', '{', '}', '^', '_', '\\frac', '\\sqrt[', '\\text{', '{{{', '\\begin{', 'a_{b^{c']) expect(typeof readableMath(tex)).toBe('string')
  })
})

const data = (parts: Record<string, string>) => ({ getData: (type: string) => parts[type] ?? '' })
describe.runIf(typeof DOMParser === 'function')('rich text, as a selection gives it', () => {
  it('reads structure and ignores buttons', () => {
    const html = `<h3>Cell <b>division</b></h3><p>Two <b>kinds</b>:<br>see <a href="https://example.com/x">notes</a></p>
      <ol><li><p>Mitosis</p><ul><li>two cells</li></ul></li><li>Meiosis</li></ol>
      <pre><div><button>Copy code</button></div><code class="hljs language-js">let a = 1\nlet b\n</code></pre>
      <p>Energy <span class="katex"><span class="katex-mathml"><math><annotation encoding="application/x-tex">E = mc^2</annotation></math></span><span class="katex-html">E=mc2</span></span></p><hr>
      <ul><li><input type="checkbox" checked> read it</li></ul>`
    const blocks = htmlToBlocks(html)
    expect(brief(blocks)).toEqual([
      ['heading', 'Cell division'], ['paragraph', 'Two **kinds**:'], ['paragraph', 'see [notes](https://example.com/x)'], ['numbered_list', 'Mitosis'], ['bulleted_list', 'two cells'],
      ['numbered_list', 'Meiosis'], ['code', 'let a = 1\nlet b'], ['paragraph', 'Energy E = mc²'], ['divider', ''], ['checklist', 'read it'],
    ])
    expect(indents(blocks)).toEqual([0, 0, 0, 0, 1, 0, 0, 0, 0, 0])
    expect(blocks[6].properties.language).toBe('javascript')
    expect(blocks[9].properties.checked).toBe(true)
  })
  it('turns what can be folded into a toggle', () => {
    const blocks = htmlToBlocks('<details><summary>Answer</summary><p>42</p></details><p>next</p>')
    expect(brief(blocks)).toEqual([['toggle', 'Answer'], ['paragraph', '42'], ['paragraph', 'next']])
    expect(indents(blocks)).toEqual([0, 1, 0])
  })
  it('reads a real answer copied from ChatGPT', () => {
    const blocks = htmlToBlocks(readFileSync('tests/client/fixtures/chatgpt-answer.html', 'utf8'))
    expect(blocks[0]).toMatchObject({ type: 'heading', content: 'Photosynthesis' })
    expect(blocks.map((b) => b.type)).toEqual(expect.arrayContaining(['bulleted_list', 'table', 'code']))
    expect(blocks.some((b) => b.type === 'bulleted_list' && b.properties.indent === 1)).toBe(true)
    const code = blocks.find((b) => b.type === 'code')!
    expect(code).toMatchObject({ content: 'sunlight = True\nif sunlight:\n    print("Photosynthesis occurs!")', properties: { language: 'python' } })
    expect(blocks.map((b) => b.content).join('\n')).toMatch(/6CO₂ ?\+ ?6H₂O.*→.*C₆H₁₂O₆ ?\+ ?6O₂/)
    expect(blocks.some((b) => /^python$/i.test(b.content) || /\\|undefined/.test(b.content))).toBe(false)
  })
  it('runs nothing that was in it', () => {
    expect(brief(htmlToBlocks('<p>ok<script>window.bad = 1</script><img src=x onerror="window.bad = 1"></p>'))).toEqual([['paragraph', 'ok']])
    expect((globalThis as { bad?: number }).bad).toBeUndefined()
  })
})
it('prefers plain text when the rich copy has no structure', () => {
  expect(brief(readClipboard(data({ 'text/html': '<div><span>- a</span></div>', 'text/plain': '- a\n- b' })))).toEqual([['bulleted_list', 'a'], ['bulleted_list', 'b']])
})
