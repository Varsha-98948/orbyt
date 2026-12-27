import type { Block } from '../lib/types'
import { depth, listNumbers } from './blocks'
import { plainText } from './inline'
import './editor.css'

/** Read-only page content. */
export function BlockPreview({ blocks }: { blocks: (Omit<Block, 'id'> & { id?: string })[] }) {
  const numbers = listNumbers(blocks as Block[])
  if (!blocks.some((b) => b.content.trim())) return <p className="muted">This version is empty.</p>
  return (
    <div className="preview">
      {blocks.map((b, i) => {
        const key = b.id ?? i
        const done = b.properties?.checked === true
        const style = { paddingLeft: `${depth(b as Block) * 1.25}rem` }
        const text = plainText(b.content)
        switch (b.type) {
          case 'heading':
            return <p key={key} style={style} className={`preview-heading level-${b.properties?.level ?? 1}`}>{text}</p>
          case 'divider':
            return <hr key={key} />
          case 'table':
          case 'code':
            return <pre key={key}>{b.content}</pre>
          case 'checklist':
            return <p key={key} style={style} className={done ? 'muted' : ''}>{done ? '☑' : '☐'} {text}</p>
          case 'bulleted_list':
            return <p key={key} style={style}>• {text}</p>
          case 'numbered_list':
            return <p key={key} style={style}>{numbers[i]}. {text}</p>
          case 'toggle':
            return <p key={key} style={style}>▸ {text}</p>
          case 'callout':
            return <p key={key} style={style}>{b.properties?.icon ?? '💡'} {text}</p>
          default:
            return <p key={key} style={style}>{text || '\u00a0'}</p>
        }
      })}
    </div>
  )
}
