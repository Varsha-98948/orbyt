/** A table is kept as text: a tab between cells and a new line between rows. That is also what spreadsheets copy. */

export const EMPTY_TABLE = '\t\t\n\t\t\n\t\t'
export const cellText = (text: string) => text.replace(/\s*[\t\r\n]+\s*/g, ' ')

export function readTable(content: string): string[][] {
  const rows = content.split('\n').map((r) => r.split('\t'))
  const width = Math.max(...rows.map((r) => r.length))
  return rows.map((r) => [...r, ...Array.from({ length: width - r.length }, () => '')])
}
export const writeTable = (rows: string[][]) => rows.map((r) => r.map(cellText).join('\t')).join('\n')

export const setCell = (rows: string[][], row: number, column: number, value: string) => rows.map((r, i) => (i === row ? r.map((c, j) => (j === column ? value : c)) : r))
export const addRow = (rows: string[][], at: number) => [...rows.slice(0, at), rows[0].map(() => ''), ...rows.slice(at)]
export const addColumn = (rows: string[][], at: number) => rows.map((r) => [...r.slice(0, at), '', ...r.slice(at)])
export const removeRow = (rows: string[][], at: number) => (rows.length > 1 ? rows.filter((_, i) => i !== at) : rows)
export const removeColumn = (rows: string[][], at: number) => (rows[0].length > 1 ? rows.map((r) => r.filter((_, i) => i !== at)) : rows)
