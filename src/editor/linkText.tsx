import type { ReactNode } from 'react'
import { navigate, pagePath } from '../lib/router'
import type { Page } from '../lib/types'
import { parseInline, type InlineNode } from './inline'

export const findPageByTitle = (pages: Page[], title: string) => {
  const wanted = title.trim().toLowerCase()
  return pages.find((p) => p.title.trim().toLowerCase() === wanted)
}

export interface TextLink { start: number; end: number; page?: Page; url?: string }

export function findLinks(text: string, pages: Page[]): TextLink[] {
  const read = (nodes: InlineNode[]): TextLink[] => nodes.flatMap((n) => {
    if (n.kind === 'page') {
      const page = findPageByTitle(pages, n.target!)
      return page ? [{ start: n.start, end: n.end, page }] : []
    }
    return n.kind === 'link' || n.kind === 'url' ? [{ start: n.start, end: n.end, url: n.target }] : read(n.children)
  })
  return read(parseInline(text))
}

export function followLink(link: TextLink) {
  if (link.page) navigate(pagePath(link.page.id))
  else if (link.url) window.open(link.url, '_blank', 'noopener,noreferrer')
}

const TAG = { bold: 'strong', italic: 'em', strike: 's', highlight: 'mark', code: 'code' } as const

/**
 * A line with its marks shown. With `raw`, every stored character is there and takes exactly the room it takes in
 * the text field beneath, so that the cursor sits where it seems to. Each piece says where it is in the stored text.
 */
export function renderText(text: string, pages: Page[], raw = false): ReactNode {
  const nodes = parseInline(text)
  if (nodes.every((n) => n.kind === 'text')) return text

  const piece = (from: number, to: number, className?: string) => (to > from ? <span key={from} data-at={from} className={className}>{text.slice(from, to)}</span> : null)
  const draw = (n: InlineNode): ReactNode => {
    if (n.kind === 'text') return piece(n.start, n.end)
    if (n.kind === 'page' || n.kind === 'link' || n.kind === 'url') {
      const page = n.kind === 'page' ? findPageByTitle(pages, n.target!) : undefined
      if (n.kind === 'page' && !page) return piece(n.start, n.end)
      const link: TextLink = { start: n.start, end: n.end, page, url: page ? undefined : n.target }
      return [
        raw && piece(n.start, n.from, 'sign'),
        <a
          key={`a${n.start}`} href={page ? pagePath(page.id) : n.target} tabIndex={-1} target={page ? undefined : '_blank'} rel={page ? undefined : 'noopener noreferrer'}
          onClick={(e) => {
            if (!page || e.ctrlKey || e.metaKey || e.shiftKey) return
            e.preventDefault()
            followLink(link)
          }}
        >
          {piece(n.from, n.to)}
        </a>,
        raw && piece(n.to, n.end, 'sign'),
      ]
    }
    const Tag = TAG[n.kind]
    return [raw && piece(n.start, n.from, 'sign'), <Tag key={`m${n.start}`}>{n.children.length ? n.children.map(draw) : piece(n.from, n.to)}</Tag>, raw && piece(n.to, n.end, 'sign')]
  }
  return nodes.map(draw)
}

/** Where in the stored text a point on the drawn text is. Null when only the field itself knows, as in code. */
export function offsetAt(drawn: HTMLElement, x: number, y: number): number | null {
  drawn.style.pointerEvents = 'auto'
  const doc = drawn.ownerDocument as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }
  const spot = doc.caretPositionFromPoint?.(x, y)
  const range = spot ? null : doc.caretRangeFromPoint?.(x, y)
  drawn.style.pointerEvents = ''
  const node = spot?.offsetNode ?? range?.startContainer
  const offset = spot?.offset ?? range?.startOffset ?? 0
  if (node && node === drawn.lastChild) return (drawn.nextElementSibling as HTMLTextAreaElement | null)?.value.length ?? null
  // A line without marks is one piece of text.
  if (node && node.nodeType === Node.TEXT_NODE && node === drawn.firstChild) return offset
  const piece = node?.parentElement?.closest<HTMLElement>('[data-at]')
  return piece && drawn.contains(piece) ? Number(piece.dataset.at) + offset : null
}
