import type { ReactNode } from 'react'
import type { Block, Page } from '../lib/types'
import { listNumbers } from './blocks'
import { renderText } from './linkText'
import './editor.css'

const NONE: Page[] = []

/** A page to read, looking just as it does in the editor. */
export function PageView({ blocks }: { blocks: (Omit<Block, 'id'> & { id?: string })[] }) {
  const numbers = listNumbers(blocks as Block[])
  const text = (b: Omit<Block, 'id'>): ReactNode => renderText(b.content, NONE)
  return (
    <div className="editor page-view">
      {blocks.map((b, i) => {
        const key = b.id ?? i
        const done = b.properties?.checked === true
        if (b.type === 'heading') {
          const level = b.properties?.level ?? 1
          const Tag = (['h2', 'h3', 'h4'] as const)[level - 1]
          return <Tag key={key} className={`block block-heading-${level}`}>{text(b)}</Tag>
        }
        if (b.type === 'code') return <div key={key} className="block block-code"><pre className="block-text" tabIndex={0}>{b.content}</pre></div>
        if (b.type === 'paragraph') return <p key={key} className="block">{b.content ? text(b) : '\u00a0'}</p>
        return (
          <div key={key} className={`block${done ? ' is-done' : ''}`}>
            {b.type === 'checklist' ? <><i className={`check-mark${done ? ' is-on' : ''}`} aria-hidden /><span className="visually-hidden">{done ? 'Done: ' : 'To do: '}</span></> : <span className="marker" aria-hidden>{b.type === 'numbered_list' ? `${numbers[i]}.` : '•'}</span>}
            <span className="block-text grow-text">{text(b)}</span>
          </div>
        )
      })}
    </div>
  )
}
