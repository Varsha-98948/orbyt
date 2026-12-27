import type { CSSProperties, ReactNode } from 'react'
import type { Block, Page } from '../lib/types'
import { depth, endOf, listNumbers } from './blocks'
import { CodeText } from './CodeText'
import { renderText } from './linkText'
import { readTable } from './table'
import './editor.css'

const NONE: Page[] = []

/** A page to read, looking just as it does in the editor. */
export function PageView({ blocks: given }: { blocks: (Omit<Block, 'id'> & { id?: string })[] }) {
  const blocks = given as Block[]
  const numbers = listNumbers(blocks)

  const draw = (from: number, to: number): ReactNode[] => {
    const out: ReactNode[] = []
    for (let i = from; i < to; i++) {
      const b = blocks[i]
      const key = b.id ?? i
      const style = { '--depth': depth(b) } as CSSProperties
      const text = renderText(b.content, NONE)
      const done = b.properties?.checked === true
      if (b.type === 'toggle') {
        const end = Math.min(to, endOf(blocks, i))
        out.push(
          <details key={key} open={b.properties.open !== false}>
            <summary className="block block-toggle" style={style}><span className="fold" aria-hidden><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg></span><span className="block-text">{b.content ? text : 'Toggle'}</span></summary>
            {draw(i + 1, end)}
          </details>
        )
        i = end - 1
      } else if (b.type === 'heading') {
        const level = b.properties?.level ?? 1
        const Tag = (['h2', 'h3', 'h4'] as const)[level - 1]
        out.push(<Tag key={key} style={style} className={`block block-heading-${level}`}>{text}</Tag>)
      } else if (b.type === 'code') out.push(<div key={key} style={style} className="block block-code"><pre className="block-text" tabIndex={0}><CodeText code={b.content} language={b.properties.language} /></pre></div>)
      else if (b.type === 'divider') out.push(<div key={key} style={style} className="block block-divider"><hr /></div>)
      else if (b.type === 'quote') out.push(<blockquote key={key} style={style} className="block block-quote"><span className="block-text">{text}</span></blockquote>)
      else if (b.type === 'callout') out.push(<div key={key} style={style} role="note" className="block block-callout"><span className="callout-sign" aria-hidden>{b.properties.icon ?? '💡'}</span><span className="block-text">{text}</span></div>)
      else if (b.type === 'table') {
        const [head, ...body] = readTable(b.content)
        const header = b.properties.header !== false
        out.push(
          <div key={key} style={style} className="block block-table">
            <div className="table-wrap"><div className="table-scroll" tabIndex={0} role="group" aria-label="Table">
              <table className={header ? 'has-header' : ''}>
                {header && <thead><tr>{head.map((c, j) => <th key={j} scope="col">{renderText(c, NONE)}</th>)}</tr></thead>}
                <tbody>{(header ? body : [head, ...body]).map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{renderText(c, NONE)}</td>)}</tr>)}</tbody>
              </table>
            </div></div>
          </div>
        )
      } else if (b.type === 'paragraph') out.push(<p key={key} style={style} className="block">{b.content ? text : '\u00a0'}</p>)
      else out.push(
        <div key={key} style={style} className={`block${done ? ' is-done' : ''}`}>
          {b.type === 'checklist' ? <><i className={`check-mark${done ? ' is-on' : ''}`} aria-hidden /><span className="visually-hidden">{done ? 'Done: ' : 'To do: '}</span></> : <span className="marker" aria-hidden>{b.type === 'numbered_list' ? `${numbers[i]}.` : '•'}</span>}
          <span className="block-text grow-text">{text}</span>
        </div>
      )
    }
    return out
  }
  return <div className="editor page-view">{draw(0, blocks.length)}</div>
}
