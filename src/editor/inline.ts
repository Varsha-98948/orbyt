/**
 * Marks inside a line: **bold**, *italic*, ~~struck~~, ==highlighted==, `code`, [words](link), [[Page]] and bare links.
 * They are stored as the characters that make them, so a page is always plain text underneath.
 */

export type Mark = 'bold' | 'italic' | 'strike' | 'highlight' | 'code'
export const SIGNS: Record<Mark, string> = { bold: '**', italic: '*', strike: '~~', highlight: '==', code: '`' }

export interface InlineNode {
  kind: Mark | 'link' | 'page' | 'url' | 'text'
  /** Where it sits in the stored text, with and without its signs. */
  start: number
  end: number
  from: number
  to: number
  /** The address of a link, or the title of a page. */
  target?: string
  children: InlineNode[]
}

const TOKEN = new RegExp(
  [
    /`(?<code>[^`\n]+)`/,
    /\*\*(?=\S)(?<bold>.{1,2000}?)(?<=\S)\*\*(?!\*)/,
    /~~(?=\S)(?<strike>.{1,2000}?)(?<=\S)~~/,
    /(?<![\w=])==(?=\S)(?<highlight>.{1,2000}?)(?<=\S)==(?![\w=])/,
    /(?<![\w*])\*(?=[^\s*])(?<italic>.{0,2000}?[^\s*])\*(?![\w*])/,
    /\[\[(?<page>[^[\]\n]+)\]\]/,
    /\[(?<label>[^[\]\n]+)\]\((?<href>https?:\/\/[^\s()]+(?:\([^\s()]*\)[^\s()]*)*)\)/,
    /(?<url>https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]*~=`])/,
  ].map((r) => r.source).join('|'),
  'g'
)

export function parseInline(text: string, base = 0): InlineNode[] {
  const out: InlineNode[] = []
  let at = 0
  const plain = (to: number) => { if (to > at) out.push({ kind: 'text', start: base + at, end: base + to, from: base + at, to: base + to, children: [] }) }
  for (const m of text.matchAll(TOKEN)) {
    const g = m.groups!
    const start = m.index
    const end = start + m[0].length
    plain(start)
    at = end
    const node = (kind: InlineNode['kind'], open: number, close: number, nested: boolean, target?: string) => {
      const from = base + start + open
      const to = base + end - close
      out.push({ kind, start: base + start, end: base + end, from, to, target, children: nested ? parseInline(text.slice(start + open, end - close), from) : [] })
    }
    if (g.code) node('code', 1, 1, false)
    else if (g.page) node('page', 0, 0, false, g.page)
    else if (g.url) node('url', 0, 0, false, g.url)
    else if (g.label) node('link', 1, m[0].length - 1 - g.label.length, false, g.href)
    else for (const kind of ['bold', 'strike', 'highlight', 'italic'] as const) if (g[kind]) node(kind, SIGNS[kind].length, SIGNS[kind].length, true)
  }
  plain(text.length)
  return out
}

/** The words alone, for lists, search results and anywhere else that shows text without its looks. */
export function plainText(text: string): string {
  if (!/[*~=`\]]/.test(text)) return text
  const read = (nodes: InlineNode[]): string => nodes.map((n) => (n.children.length ? read(n.children) : text.slice(n.from, n.to))).join('')
  return read(parseInline(text))
}

export interface Selected { content: string; start: number; end: number }

/** Puts a mark round the selected words, or takes it off again. */
export function toggleMark(content: string, start: number, end: number, mark: Mark): Selected {
  const sign = SIGNS[mark]
  const n = sign.length
  while (start < end && /\s/.test(content[start])) start++
  while (end > start && /\s/.test(content[end - 1])) end--
  const words = content.slice(start, end)
  // One star is italic, two are bold and three are both, so the number of them decides.
  const has = (inside: number, outside: number) => (mark === 'italic' ? inside % 2 === 1 || outside % 2 === 1 : mark === 'bold' ? inside >= 2 || outside >= 2 : false)
  const run = (s: string, back: boolean) => (back ? /\*+$/ : /^\*+/).exec(s)?.[0].length ?? 0
  const star = sign[0] === '*'
  const inside = words.length > 2 * n && (star ? has(Math.min(run(words, false), run(words, true)), 0) : words.startsWith(sign) && words.endsWith(sign))
  if (inside) return { content: content.slice(0, start) + words.slice(n, -n) + content.slice(end), start, end: end - 2 * n }
  const before = content.slice(0, start)
  const after = content.slice(end)
  const outside = star ? has(0, Math.min(run(before, true), run(after, false))) : before.endsWith(sign) && after.startsWith(sign)
  if (outside) return { content: before.slice(0, -n) + words + after.slice(n), start: start - n, end: end - n }
  return { content: before + sign + words + sign + after, start: start + n, end: end + n }
}

export function linkTo(content: string, start: number, end: number, url: string): Selected {
  const words = content.slice(start, end).replace(/[[\]\n]/g, ' ')
  const next = `[${words}](${url})`
  return { content: content.slice(0, start) + next + content.slice(end), start: start + next.length, end: start + next.length }
}
