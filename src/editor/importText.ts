import type { Block } from '../lib/types'
import { newBlock, parseLine } from './blocks'
import { plainText } from './inline'
import { readableMath } from './math'
import { writeTable } from './table'

/** Turns text from elsewhere, such as an answer from ChatGPT, into blocks. Marks inside a line are kept in Orbyt’s own signs. */

const LANGUAGE: Record<string, string> = { ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript', py: 'python', sh: 'bash', shell: 'bash', zsh: 'bash', console: 'bash', md: 'markdown' }
const KNOWN = new Set(['plain', 'typescript', 'javascript', 'python', 'sql', 'html', 'css', 'json', 'markdown', 'bash'])
const languageOf = (name = '') => {
  const key = name.trim().toLowerCase()
  return KNOWN.has(key) ? key : (LANGUAGE[key] ?? 'plain')
}

/** Writes the marks in a line the one way Orbyt stores them. Signs with a space inside them, as in 2 * 3 * 4, mean nothing and stay. */
export function tidyLine(line: string): string {
  /** Kept as they are, out of reach of everything below. */
  const kept: string[] = []
  const keep = (text: string) => `\uE000${kept.push(text) - 1}\uE000`
  return line
    .replace(/(`+)(.+?)\1/g, (_, __, text: string) => keep(`\`${text.trim()}\``))
    .replace(/\\\((.+?)\\\)|\\\[(.+?)\\\]|\$\$(.+?)\$\$/g, (_, a: string, b: string, c: string) => keep(readableMath(a ?? b ?? c)))
    .replace(/!\[([^\]]*)\]\([^)\s]+(?:\s+"[^"]*")?\)/g, '$1')
    .replace(/(?<!\[)\[([^[\]]+)\]\((https?:\/\/[^)\s]+)(?:\s+"[^"]*")?\)/g, (_, text: string, url: string) => (text === url ? url : `[${text}](${url})`))
    .replace(/(?<![\w_])__(?=\S)(.+?)(?<=\S)__(?![\w_])/g, '**$1**')
    .replace(/(?<![\w_])_(?=[^\s_])([^_]*[^\s_])_(?![\w_])/g, '*$1*')
    .replace(/\\[([]\s?|\s?\\[)\]]/g, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!|~>])/g, '$1')
    .replace(/\uE000(\d+)\uE000/g, (_, i: string) => kept[Number(i)])
}

export function tableBlocks(rows: string[][]): Block[] {
  const filled = rows.filter((r) => r.some(Boolean))
  return filled.length ? [newBlock('table', writeTable(filled))] : []
}

const isRow = (line: string) => /^\s*\|.*\|\s*$/.test(line)
const isRule = (line: string) => /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(line)
const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => tidyLine(c.trim()))

const deeper = (b: Block, indent: number): Block => (indent > 0 ? { ...b, properties: { ...b.properties, indent: Math.min(6, indent) } } : b)
const isItem = (b: Block) => b.type === 'bulleted_list' || b.type === 'numbered_list' || b.type === 'checklist'

export function textToBlocks(text: string): Block[] {
  const blocks: Block[] = []
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  /** How far the list items around this line are pushed in. What is pushed in further belongs to them. */
  let outer: number[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!line.trim()) continue
    const space = /^\s*/.exec(line)![0].replace(/\t/g, '    ').length
    outer = outer.filter((w) => w < space)
    const level = outer.length
    const fence = /^\s*(```+|~~~+)\s*([\w+#-]*)/.exec(line)
    if (fence) {
      const code: string[] = []
      const indent = /^\s*/.exec(line)![0].length
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) code.push(lines[i].slice(Math.min(indent, /^\s*/.exec(lines[i])![0].length)))
      blocks.push(deeper(newBlock('code', code.join('\n'), { language: languageOf(fence[2]) }), level))
    } else if (isRow(line) && isRule(lines[i + 1] ?? '')) {
      const rows = [cells(line)]
      for (i += 2; i < lines.length && isRow(lines[i]); i++) rows.push(cells(lines[i]))
      i--
      blocks.push(...tableBlocks(rows).map((b) => deeper(b, level)))
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      // One at the very start or end separates nothing.
      if (blocks.length && lines.slice(i + 1).some((l) => l.trim())) blocks.push(newBlock('divider'))
    } else if (/^\s*>/.test(line)) {
      const said: string[] = []
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) said.push(tidyLine(lines[i].trim().replace(/^(?:>\s?)+/, '')))
      i--
      const words = said.join('\n').trim()
      if (words) blocks.push(deeper(newBlock('quote', words), level))
    } else {
      const bare = line.trim().replace(/^#{4,6}\s/, '### ').replace(/^(#{1,3}\s.*?)\s+#+$/, '$1')
      // A formula on lines of its own.
      if (/^(\\\[|\$\$)$/.test(bare)) {
        const end = lines.findIndex((l, j) => j > i && /^\s*(\\\]|\$\$)\s*$/.test(l))
        if (end > 0) {
          const formula = readableMath(lines.slice(i + 1, end).join(' '))
          if (formula) blocks.push(deeper(newBlock('paragraph', formula), level))
          i = end
        }
        continue
      }
      const block = parseLine(bare)
      if (isItem(block)) outer.push(space)
      blocks.push(deeper({ ...block, content: block.type === 'heading' ? plainText(tidyLine(block.content)) : tidyLine(block.content) }, level))
    }
  }
  return blocks
}

const SIGN: Record<string, string> = { STRONG: '**', B: '**', EM: '*', I: '*', DEL: '~~', S: '~~', MARK: '==', CODE: '`' }
const BLOCKS = 'address,article,aside,blockquote,dd,details,summary,div,dl,dt,figure,footer,h1,h2,h3,h4,h5,h6,header,hr,li,main,nav,ol,p,pre,section,table,ul'
/** Pasted code editors and single phrases are better served by their plain text. */
export const worthReading = (html: string) => /<(h[1-6]|li|pre|table|blockquote|details)[\s>]/i.test(html)

export function htmlToBlocks(html: string): Block[] {
  const { body } = new DOMParser().parseFromString(html, 'text/html')
  const blocks: Block[] = []

  const words = (node: Node): string => {
    if (node.nodeType === 3) return node.textContent ?? ''
    if (!(node instanceof Element) && node.nodeType !== 1) return ''
    const el = node as Element
    if (el.matches('script, style, button, svg, input, [hidden]')) return ''
    // Formulas carry their source beside what is drawn.
    if (el.matches('.katex, .katex-display, math')) {
      const tex = el.querySelector('annotation[encoding="application/x-tex"]')?.textContent
      return tex ? readableMath(tex) : (el.textContent ?? '')
    }
    if (el.tagName === 'BR') return '\n'
    if (el.tagName === 'IMG') return el.getAttribute('alt') ?? ''
    const inside = [...el.childNodes].map(words).join('')
    const href = el.tagName === 'A' ? (el.getAttribute('href') ?? '') : ''
    if (/^https?:\/\/[^\s()]+$/.test(href) && inside.trim() && !href.includes(inside.trim())) return `[${plainText(inside.trim()).replace(/[[\]\n]/g, ' ')}](${href})`
    const sign = SIGN[el.tagName]
    // Signs hug the words, so spaces go outside them.
    return sign && inside.trim() && !/\n/.test(inside.trim()) && !el.parentElement?.closest(el.tagName) ? inside.replace(/^(\s*)([\s\S]*?)(\s*)$/, `$1${sign}$2${sign}$3`) : inside
  }
  const tidy = (text: string) => text.replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').trim()
  const add = (type: Block['type'], text: string, level: number, properties?: Block['properties']) => {
    if (type === 'quote') { if (tidy(text)) blocks.push(deeper(newBlock(type, tidy(text)), level)); return }
    for (const line of tidy(text).split('\n')) if (line) blocks.push(deeper(newBlock(type, line, properties), level))
  }

  const visit = (parent: Element, type: Block['type'], level: number) => {
    let loose = ''
    const settle = () => { add(type, loose, level); loose = '' }
    for (const node of parent.childNodes) {
      if (node.nodeType !== 1) { loose += node.nodeType === 3 ? (node.textContent ?? '').replace(/\n/g, ' ') : ''; continue }
      const el = node as Element
      if (!el.matches(BLOCKS) && !el.querySelector(BLOCKS)) { loose += words(el); continue }
      settle()
      const heading = /^H([1-6])$/.exec(el.tagName)
      if (heading) add('heading', plainText(words(el).replace(/\n/g, ' ')), level, { level: Math.min(3, Number(heading[1])) as 1 | 2 | 3 })
      else if (el.tagName === 'PRE') {
        const code = el.querySelector('code') ?? el
        const text = (code.textContent ?? '').replace(/\n+$/, '')
        const name = code.getAttribute('data-code-language') ?? /language-([\w+#-]+)/.exec(code.className)?.[1]
        // The name of the language is often written above the code as well.
        const above = blocks[blocks.length - 1]
        if (name && above?.type === 'paragraph' && above.content.toLowerCase() === name.toLowerCase()) blocks.pop()
        if (text) blocks.push(deeper(newBlock('code', text, { language: languageOf(name) }), level))
      } else if (el.tagName === 'TABLE') blocks.push(...tableBlocks([...el.querySelectorAll('tr')].map((tr) => [...tr.children].map((td) => tidy(words(td)).replace(/\n/g, ' ')))).map((b) => deeper(b, level)))
      else if (el.tagName === 'HR') { if (blocks.length) blocks.push(newBlock('divider')) }
      else if (el.tagName === 'BLOCKQUOTE') visit(el, 'quote', level)
      else if (el.tagName === 'DETAILS') {
        const summary = el.querySelector(':scope > summary')
        blocks.push(deeper(newBlock('toggle', tidy(summary ? words(summary) : 'Details').replace(/\n/g, ' '), { open: true }), level))
        summary?.remove()
        visit(el, 'paragraph', level + 1)
      } else if (el.tagName === 'LI') {
        const box = [...el.querySelectorAll('input[type=checkbox]')].find((b) => b.closest('li') === el)
        const from = blocks.length
        const item = box ? 'checklist' : el.parentElement?.tagName === 'OL' ? 'numbered_list' : 'bulleted_list'
        visit(el, item, level)
        // Further paragraphs of the same item belong to it, and are not items themselves.
        for (let i = from + 1; i < blocks.length; i++) if (blocks[i].type === item && (blocks[i].properties.indent ?? 0) === level) blocks[i] = deeper({ ...blocks[i], type: 'paragraph', properties: {} }, level + 1)
        if (box?.hasAttribute('checked') && blocks[from]?.type === 'checklist') blocks[from].properties = { ...blocks[from].properties, checked: true }
      } else {
        const list = el.matches('ul, ol')
        visit(el, list ? 'paragraph' : type, list && el.parentElement?.closest('li') ? level + 1 : level)
      }
    }
    settle()
  }
  visit(body, 'paragraph', 0)
  while (blocks[blocks.length - 1]?.type === 'divider') blocks.pop()
  return blocks
}

/** What was copied or dropped, read from its richest useful form. */
export function readClipboard(data: Pick<DataTransfer, 'getData'>): Block[] {
  const html = data.getData('text/html')
  const rich = html && worthReading(html) && !data.getData('vscode-editor-data') ? htmlToBlocks(html) : []
  return rich.length ? rich : textToBlocks(data.getData('text/plain'))
}
