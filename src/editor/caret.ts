import { offsetAt } from './linkText'

/** The place of some characters on the screen, read from the drawn text over a field. */
export function boxOf(drawn: HTMLElement, start: number, end: number): DOMRect | null {
  const range = document.createRange()
  const walk = document.createTreeWalker(drawn, NodeFilter.SHOW_TEXT)
  let at = 0
  let begun = false
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const length = node.textContent!.length
    if (!begun && start <= at + length) { range.setStart(node, start - at); begun = true }
    if (begun && end <= at + length) { range.setEnd(node, end - at); return range.getBoundingClientRect() }
    at += length
  }
  return null
}

/** Whether nothing of the field is above (or below) the line the cursor is on, so that an arrow should leave it. */
export function atEdge(field: HTMLTextAreaElement, by: 1 | -1): boolean {
  const drawn = field.previousElementSibling as HTMLElement | null
  const edge = by < 0 ? 0 : field.value.length
  const at = field.selectionStart
  if (at === edge) return true
  const here = drawn && boxOf(drawn, at, at)
  const last = drawn && boxOf(drawn, edge, edge)
  return Boolean(here && last && Math.abs(here.top - last.top) < here.height / 2)
}

/** How far across the screen the cursor is. */
export const xOf = (field: HTMLTextAreaElement) => boxOf(field.previousElementSibling as HTMLElement, field.selectionStart, field.selectionStart)?.left ?? null

/** The place in another field that is right under (or above) there, so that the arrows keep their column. */
export function columnIn(field: HTMLTextAreaElement | null, x: number | null, by: 1 | -1): number | null {
  const drawn = field?.previousElementSibling as HTMLElement | null | undefined
  if (!drawn || x === null) return null
  const box = drawn.getBoundingClientRect()
  const line = parseFloat(getComputedStyle(drawn).lineHeight) || 24
  return offsetAt(drawn, x, by < 0 ? box.bottom - line / 2 : box.top + line / 2)
}
