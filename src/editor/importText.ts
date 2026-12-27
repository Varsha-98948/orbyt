import type { Block } from '../lib/types'
import { newBlock, parseLine } from './blocks'

/**
 * Turns text from elsewhere, such as an answer from ChatGPT, into blocks. Blocks hold plain text, so
 * marks inside a line are taken off and what they stood for is kept in words where it matters.
 */

const LANGUAGE: Record<string, string> = { ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript', py: 'python', sh: 'bash', shell: 'bash', zsh: 'bash', console: 'bash', md: 'markdown' }
const KNOWN = new Set(['plain', 'typescript', 'javascript', 'python', 'sql', 'html', 'css', 'json', 'markdown', 'bash'])
const languageOf = (name = '') => {
  const key = name.trim().toLowerCase()
  return KNOWN.has(key) ? key : (LANGUAGE[key] ?? 'plain')
}

/** Takes Markdown marks off a line. Marks with a space inside them, as in 2 * 3 * 4, are left alone. */
export function plainLine(line: string): string {
  const code: string[] = []
  return line
    .replace(/(`+)(.+?)\1/g, (_, __, text: string) => `\uE000${code.push(text.trim()) - 1}\uE000`)
    .replace(/!\[([^\]]*)\]\([^)\s]+(?:\s+"[^"]*")?\)/g, '$1')
    .replace(/(?<!\[)\[([^[\]]+)\]\((https?:\/\/[^)\s]+)(?:\s+"[^"]*")?\)/g, (_, text: string, url: string) => (text === url ? url : `${text} (${url})`))
    .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, '$2')
    .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, '$1')
    .replace(/(?<![\w*])\*(?=[^\s*])([^*]*[^\s*])\*(?![\w*])/g, '$1')
    .replace(/(?<![\w_])_(?=[^\s_])([^_]*[^\s_])_(?![\w_])/g, '$1')
    .replace(/\\[([]\s?|\s?\\[)\]]/g, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!|~>])/g, '$1')
    .replace(/\uE000(\d+)\uE000/g, (_, i: string) => code[Number(i)])
}

/** A small table stays a table. A wide one becomes a list, with each value next to its heading. */
export function tableBlocks(rows: string[][]): Block[] {
  const filled = rows.filter((r) => r.some(Boolean))
  if (!filled.length) return []
  const columns = Math.max(...filled.map((r) => r.length))
  const widths = Array.from({ length: columns }, (_, c) => Math.max(...filled.map((r) => (r[c] ?? '').length)))
  if (widths.reduce((a, b) => a + b + 2, 0) <= 64) {
    const line = (r: string[]) => widths.map((w, c) => (r[c] ?? '').padEnd(w)).join('  ').trimEnd()
    return [newBlock('code', [line(filled[0]), widths.map((w) => '─'.repeat(w)).join('  '), ...filled.slice(1).map(line)].join('\n'), { language: 'plain' })]
  }
  const [head, ...body] = filled
  return body.map((r) => newBlock('bulleted_list', `${r[0]}: ${r.slice(1).map((v, i) => (v ? `${head[i + 1] ? `${head[i + 1]}: ` : ''}${v}` : '')).filter(Boolean).join('; ')}`))
}

const isRow = (line: string) => /^\s*\|.*\|\s*$/.test(line)
const isRule = (line: string) => /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(line)
const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => plainLine(c.trim()))

export function textToBlocks(text: string): Block[] {
  const blocks: Block[] = []
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const fence = /^\s*(```+|~~~+)\s*([\w+#-]*)/.exec(line)
    if (fence) {
      const code: string[] = []
      const indent = /^\s*/.exec(line)![0].length
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) code.push(lines[i].slice(Math.min(indent, /^\s*/.exec(lines[i])![0].length)))
      blocks.push(newBlock('code', code.join('\n'), { language: languageOf(fence[2]) }))
    } else if (isRow(line) && isRule(lines[i + 1] ?? '')) {
      const rows = [cells(line)]
      for (i += 2; i < lines.length && isRow(lines[i]); i++) rows.push(cells(lines[i]))
      i--
      blocks.push(...tableBlocks(rows))
    } else if (line.trim() && !/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      const bare = line.trim().replace(/^(?:>\s?)+/, '').replace(/^#{4,6}\s/, '### ').replace(/^(#{1,3}\s.*?)\s+#+$/, '$1')
      if (!bare || /^\\[[\]]$/.test(bare)) continue
      const block = parseLine(bare)
      blocks.push({ ...block, content: plainLine(block.content) })
    }
  }
  return blocks
}

const BLOCKS = 'address,article,aside,blockquote,dd,details,div,dl,dt,figure,footer,h1,h2,h3,h4,h5,h6,header,hr,li,main,nav,ol,p,pre,section,table,ul'
/** Pasted code editors and single phrases are better served by their plain text. */
export const worthReading = (html: string) => /<(h[1-6]|li|pre|table|blockquote)[\s>]/i.test(html)

export function htmlToBlocks(html: string): Block[] {
  const { body } = new DOMParser().parseFromString(html, 'text/html')
  const blocks: Block[] = []

  const words = (node: Node): string => {
    if (node.nodeType === 3) return node.textContent ?? ''
    if (!(node instanceof Element) && node.nodeType !== 1) return ''
    const el = node as Element
    if (el.matches('script, style, button, svg, input, [hidden]')) return ''
    // Formulas carry their source beside what is drawn.
    if (el.matches('.katex, .katex-display, math')) return el.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim() ?? el.textContent ?? ''
    if (el.tagName === 'BR') return '\n'
    if (el.tagName === 'IMG') return el.getAttribute('alt') ?? ''
    const inside = [...el.childNodes].map(words).join('')
    const href = el.tagName === 'A' ? (el.getAttribute('href') ?? '') : ''
    return /^https?:/.test(href) && inside.trim() && !href.includes(inside.trim()) ? `${inside.trimEnd()} (${href})` : inside
  }
  const tidy = (text: string) => text.replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').trim()
  const add = (type: Block['type'], text: string, properties?: Block['properties']) => {
    for (const line of tidy(text).split('\n')) if (line) blocks.push(newBlock(type, line, properties))
  }

  const visit = (parent: Element, type: Block['type'] = 'paragraph') => {
    let loose = ''
    const settle = () => { add(type, loose); loose = '' }
    for (const node of parent.childNodes) {
      if (node.nodeType !== 1) { loose += node.nodeType === 3 ? (node.textContent ?? '').replace(/\n/g, ' ') : ''; continue }
      const el = node as Element
      if (!el.matches(BLOCKS) && !el.querySelector(BLOCKS)) { loose += words(el); continue }
      settle()
      const heading = /^H([1-6])$/.exec(el.tagName)
      if (heading) add('heading', words(el).replace(/\n/g, ' '), { level: Math.min(3, Number(heading[1])) as 1 | 2 | 3 })
      else if (el.tagName === 'PRE') {
        const code = el.querySelector('code') ?? el
        const text = (code.textContent ?? '').replace(/\n+$/, '')
        if (text) blocks.push(newBlock('code', text, { language: languageOf(/language-([\w+#-]+)/.exec(code.className)?.[1]) }))
      } else if (el.tagName === 'TABLE') blocks.push(...tableBlocks([...el.querySelectorAll('tr')].map((tr) => [...tr.children].map((td) => tidy(words(td)).replace(/\n/g, ' ')))))
      else if (el.tagName === 'LI') {
        const box = [...el.querySelectorAll('input[type=checkbox]')].find((b) => b.closest('li') === el)
        const from = blocks.length
        visit(el, box ? 'checklist' : el.parentElement?.tagName === 'OL' ? 'numbered_list' : 'bulleted_list')
        if (box?.hasAttribute('checked') && blocks[from]?.type === 'checklist') blocks[from].properties = { checked: true }
      } else if (el.tagName !== 'HR') visit(el, el.matches('ul, ol') ? 'paragraph' : type)
    }
    settle()
  }
  visit(body)
  return blocks
}

/** What was copied or dropped, read from its richest useful form. */
export function readClipboard(data: Pick<DataTransfer, 'getData'>): Block[] {
  const html = data.getData('text/html')
  const rich = html && worthReading(html) && !data.getData('vscode-editor-data') ? htmlToBlocks(html) : []
  return rich.length ? rich : textToBlocks(data.getData('text/plain'))
}
