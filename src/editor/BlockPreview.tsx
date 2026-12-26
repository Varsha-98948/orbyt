import type { Block } from '../lib/types'
import { listNumbers } from './blocks'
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
        switch (b.type) {
          case 'heading':
            return <p key={key} className={`preview-heading level-${b.properties?.level ?? 1}`}>{b.content}</p>
          case 'code':
            return <pre key={key}>{b.content}</pre>
          case 'checklist':
            return <p key={key} className={done ? 'muted' : ''}>{done ? '☑' : '☐'} {b.content}</p>
          case 'bulleted_list':
            return <p key={key}>• {b.content}</p>
          case 'numbered_list':
            return <p key={key}>{numbers[i]}. {b.content}</p>
          default:
            return <p key={key}>{b.content || '\u00a0'}</p>
        }
      })}
    </div>
  )
}
