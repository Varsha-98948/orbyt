import { Bold, Check, Code, Highlighter, Italic, Link2, MessageCircleQuestion, Strikethrough } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { IconButton } from '../ui/Button'
import { placeNear } from '../ui/Menu'
import { boxOf } from './caret'
import type { Mark } from './inline'

const BUTTONS: [Mark, string, string, typeof Bold][] = [
  ['bold', 'Bold', 'Ctrl+B', Bold], ['italic', 'Italic', 'Ctrl+I', Italic], ['strike', 'Strike through', 'Ctrl+Shift+S', Strikethrough],
  ['highlight', 'Highlight', 'Ctrl+Shift+H', Highlighter], ['code', 'Code', 'Ctrl+E', Code],
]

/** What can be done with the selected words, right above them. */
export function SelectionBar({ field, start, end, linking, setLinking, mark, link, ask }: {
  field: HTMLTextAreaElement
  start: number
  end: number
  linking: boolean
  setLinking: (on: boolean) => void
  mark: (mark: Mark) => void
  link: (url: string) => void
  ask: () => void
}) {
  const bar = useRef<HTMLDivElement>(null)
  const [url, setUrl] = useState('')
  useLayoutEffect(() => {
    const place = () => {
      const drawn = field.previousElementSibling as HTMLElement | null
      const box = drawn && boxOf(drawn, start, end)
      if (!box || !bar.current) return
      if (!bar.current.matches(':popover-open')) bar.current.showPopover?.()
      // Above the words, unless they are at the very top.
      const { offsetHeight: height, offsetWidth: width } = bar.current
      placeNear(bar.current, box)
      const top = box.top - height - 8
      if (top > 8) {
        const x = Math.max(8, Math.min(box.left + box.width / 2 - width / 2, window.innerWidth - width - 8))
        Object.assign(bar.current.style, { top: `${top}px`, left: `${x}px`, transformOrigin: `${box.left + box.width / 2 - x}px 100%` })
      }
    }
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => { window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place) }
  }, [field, start, end, linking])

  const valid = /^https?:\/\/[^\s()]+$/i.test(/^https?:/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`) && url.includes('.')
  return (
    <div ref={bar} popover="manual" role="toolbar" aria-label="Selected text" className="menu selection-bar" onMouseDown={(e) => { if (!(e.target as Element).closest('input')) e.preventDefault() }}>
      {linking ? (
        <form
          onSubmit={(e) => { e.preventDefault(); if (valid) link(/^https?:/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`) }}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setLinking(false); field.focus() } }}
        >
          <input className="input input-compact" autoFocus aria-label="Link address" placeholder="Paste a link" value={url} onChange={(e) => setUrl(e.target.value)} />
          <IconButton type="submit" size="small" label="Add link" icon={<Check />} disabled={!valid} />
        </form>
      ) : (
        <>
          {BUTTONS.map(([kind, label, keys, Icon]) => <IconButton key={kind} size="small" label={label} title={`${label} (${keys})`} icon={<Icon />} onClick={() => mark(kind)} />)}
          <IconButton size="small" label="Link" title="Link (Ctrl+Shift+K)" icon={<Link2 />} onClick={() => setLinking(true)} />
          <span className="bar-line" aria-hidden />
          <IconButton size="small" label="Ask ChatGPT about this" icon={<MessageCircleQuestion />} onClick={ask} />
        </>
      )}
    </div>
  )
}
