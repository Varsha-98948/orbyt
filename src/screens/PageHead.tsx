import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Menu } from '../ui/Menu'

/** The icon and title at the top of a page, for its owner and for people who may edit it. */
interface HeadProps {
  page: { id: string; title: string; icon: string; created_at: string }
  onChange: (changes: { title?: string; icon?: string }) => Promise<boolean>
}

const ICONS: [string, string][] = [
  ['📄', 'Document'], ['🪐', 'Planet'], ['🛠️', 'Tools'], ['🎯', 'Target'], ['📚', 'Books'], ['💡', 'Idea'], ['⚡', 'Energy'], ['📝', 'Note'], ['🚀', 'Rocket'], ['🧪', 'Experiment'], ['🔖', 'Bookmark'], ['🗂️', 'Folder'],
]

export function IconPicker({ page, onChange }: HeadProps) {
  return (
    <Menu label="Page icon" trigger={(props) => <button type="button" className="page-emoji" aria-label={`Change icon, now ${ICONS.find(([i]) => i === page.icon)?.[1] ?? page.icon}`} {...props}>{page.icon}</button>}>
      <div className="icon-grid" role="none">
        {ICONS.map(([icon, name]) => (
          <button key={icon} type="button" role="menuitemradio" tabIndex={-1} aria-checked={icon === page.icon} aria-label={name} title={name} onClick={() => void onChange({ icon })}>{icon}</button>
        ))}
      </div>
    </Menu>
  )
}

export function TitleField({ page, onChange, onLeave }: HeadProps & { onLeave: () => void }) {
  const [value, setValue] = useState(page.title)
  const editing = useRef(false)
  const latest = useRef({ value, page, onChange })
  useLayoutEffect(() => { latest.current = { value, page, onChange } })
  const field = useRef<HTMLTextAreaElement>(null)

  useEffect(() => { if (!editing.current) setValue(page.title) }, [page.title])
  useLayoutEffect(() => {
    // A page that was just created is ready to be named.
    if (page.title === 'Untitled' && Date.now() - new Date(page.created_at).getTime() < 5000) field.current?.select()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const commit = () => {
    const { value: typed, page: now } = latest.current
    editing.current = false
    const title = typed.trim() || now.title
    setValue(title)
    if (title !== now.title) void onChange({ title }).then((ok) => { if (!ok) setValue(now.title) })
  }
  // Leaving the screen does not blur the field first.
  useEffect(() => () => {
    const { value: typed, page: now, onChange: save } = latest.current
    if (editing.current && typed.trim() && typed.trim() !== now.title) void save({ title: typed.trim() })
  }, [])
  return (
    <h1 className="page-title grow">
      <span className="grow-text" aria-hidden>{value}{'\u200b'}</span>
      <textarea
        ref={field} rows={1} aria-label="Page title" value={value} maxLength={200} spellCheck
        onChange={(e) => { editing.current = true; setValue(e.target.value.replace(/\n/g, ' ')) }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter' || (e.key === 'ArrowDown' && e.currentTarget.selectionStart === value.length)) {
            e.preventDefault()
            // Saves the title even when there is no text to move to yet, because the page is still loading.
            e.currentTarget.blur()
            onLeave()
          }
          if (e.key === 'Escape') { editing.current = false; setValue(page.title) }
        }}
      />
    </h1>
  )
}
