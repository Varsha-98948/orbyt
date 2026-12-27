import { BetweenHorizontalStart, BetweenVerticalStart, FoldHorizontal, FoldVertical, PanelTop } from 'lucide-react'
import { useRef, useState } from 'react'
import type { Block } from '../lib/types'
import { IconButton } from '../ui/Button'
import { atEdge } from './caret'
import { renderText } from './linkText'
import { addColumn, addRow, cellText, readTable, removeColumn, removeRow, setCell, writeTable } from './table'

/** `write` gets the cell that was typed in, so that a run of letters is undone in one go. */
export function TableBlock({ block, write, setHeader, leave }: {
  block: Block
  write: (content: string, typingIn?: string) => void
  setHeader: (header: boolean) => void
  leave: (by: 1 | -1) => void
}) {
  const rows = readTable(block.content)
  const header = block.properties.header !== false
  const root = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ row: number; column: number } | null>(null)
  const row = Math.min(at?.row ?? rows.length - 1, rows.length - 1)
  const column = Math.min(at?.column ?? rows[0].length - 1, rows[0].length - 1)

  const go = (r: number, c: number) => requestAnimationFrame(() => {
    const cell = root.current?.querySelector<HTMLTextAreaElement>(`textarea[data-cell="${r}:${c}"]`)
    cell?.focus()
    cell?.setSelectionRange(cell.value.length, cell.value.length)
  })
  const change = (next: string[][], r = row, c = column) => {
    write(writeTable(next))
    go(Math.min(r, next.length - 1), Math.min(c, next[0].length - 1))
  }
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>, r: number, c: number) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter') {
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) leave(1)
      else if (r === rows.length - 1) change(addRow(rows, rows.length), rows.length, c)
      else go(r + 1, c)
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const field = e.currentTarget
      const by = e.key === 'ArrowUp' ? -1 : 1
      if (field.selectionStart !== field.selectionEnd || e.shiftKey || !atEdge(field, by)) return
      e.preventDefault()
      if (rows[r + by]) go(r + by, c)
      else leave(by)
    }
  }
  const tool = (label: string, icon: React.ReactNode, onClick: () => void, disabled = false) => (
    // Keeps the cursor in its cell.
    <IconButton size="small" label={label} icon={icon} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={onClick} />
  )
  return (
    <div className="table-wrap" ref={root} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setAt(null) }}>
      <div className="table-scroll">
        <table className={header ? 'has-header' : ''}>
          <tbody>
            {rows.map((cells, r) => (
              <tr key={r}>
                {cells.map((value, c) => {
                  const Cell = header && r === 0 ? 'th' : 'td'
                  const active = at?.row === r && at.column === c
                  return (
                    <Cell key={c} scope={Cell === 'th' ? 'col' : undefined}>
                      <div className="grow">
                        <div className="grow-text" aria-hidden>{renderText(value, [], active)}{'\u200b'}</div>
                        <textarea
                          rows={1} data-cell={`${r}:${c}`} value={value} aria-label={`${header && r > 0 && rows[0][c].trim() ? `${rows[0][c]}, row` : 'Row'} ${r + 1}, column ${c + 1}`}
                          onFocus={() => setAt({ row: r, column: c })}
                          onChange={(e) => write(writeTable(setCell(rows, r, c, cellText(e.target.value))), `${block.id}:${r}:${c}`)}
                          onKeyDown={(e) => onKeyDown(e, r, c)}
                          onPaste={(e) => {
                            // A copied piece of a spreadsheet fills cells from here on.
                            const text = e.clipboardData.getData('text/plain').replace(/\r/g, '').replace(/\n$/, '')
                            if (!text.includes('\t')) return
                            e.preventDefault()
                            let next = rows
                            const piece = text.split('\n').map((l) => l.split('\t'))
                            while (next.length < r + piece.length) next = addRow(next, next.length)
                            while (next[0].length < c + Math.max(...piece.map((p) => p.length))) next = addColumn(next, next[0].length)
                            piece.forEach((line, i) => line.forEach((v, j) => { next = setCell(next, r + i, c + j, v) }))
                            change(next, r, c)
                          }}
                        />
                      </div>
                    </Cell>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="table-tools" role="toolbar" aria-label="Table">
        {tool('Add a row', <BetweenVerticalStart />, () => change(addRow(rows, row + 1), row + 1))}
        {tool('Add a column', <BetweenHorizontalStart />, () => change(addColumn(rows, column + 1), row, column + 1))}
        {tool('Remove this row', <FoldVertical />, () => change(removeRow(rows, row)), rows.length < 2)}
        {tool('Remove this column', <FoldHorizontal />, () => change(removeColumn(rows, column)), rows[0].length < 2)}
        <IconButton size="small" label="Header row" icon={<PanelTop />} aria-pressed={header} onMouseDown={(e) => e.preventDefault()} onClick={() => setHeader(!header)} />
      </div>
    </div>
  )
}
