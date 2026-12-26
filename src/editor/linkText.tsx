import type { ReactNode } from 'react'
import { navigate, pagePath } from '../lib/router'
import type { Page } from '../lib/types'

const LINK = /\[\[([^[\]\n]+)\]\]|https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g

export const findPageByTitle = (pages: Page[], title: string) => {
  const wanted = title.trim().toLowerCase()
  return pages.find((p) => p.title.trim().toLowerCase() === wanted)
}

export interface TextLink { start: number; end: number; page?: Page; url?: string }

export function findLinks(text: string, pages: Page[]): TextLink[] {
  const links: TextLink[] = []
  for (const m of text.matchAll(LINK)) {
    const page = m[1] ? findPageByTitle(pages, m[1]) : undefined
    if (m[1] && !page) continue
    links.push({ start: m.index, end: m.index + m[0].length, page, url: m[1] ? undefined : m[0] })
  }
  return links
}

export function followLink(link: TextLink) {
  if (link.page) navigate(pagePath(link.page.id))
  else if (link.url) window.open(link.url, '_blank', 'noopener,noreferrer')
}

/** The same characters as the text field beneath it, with links that can be clicked. */
export function renderText(text: string, pages: Page[]): ReactNode {
  const links = findLinks(text, pages)
  if (!links.length) return text
  const parts: ReactNode[] = []
  let at = 0
  for (const link of links) {
    parts.push(text.slice(at, link.start))
    parts.push(
      <a
        key={link.start} href={link.page ? pagePath(link.page.id) : link.url} tabIndex={-1} target={link.url ? '_blank' : undefined} rel={link.url ? 'noopener noreferrer' : undefined}
        onClick={(e) => {
          if (!link.page || e.ctrlKey || e.metaKey || e.shiftKey) return
          e.preventDefault()
          followLink(link)
        }}
      >
        {text.slice(link.start, link.end)}
      </a>
    )
    at = link.end
  }
  parts.push(text.slice(at))
  return parts
}
