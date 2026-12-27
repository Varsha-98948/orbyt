import { useEffect, useMemo, useRef, useState } from 'react'

/* Every emoji there is, with the words people look for them by. The list comes from Emojibase (MIT). */
interface Emoji { sign: string; name: string; words: string }
interface Group { name: string; all: Emoji[] }
let loaded: Group[] | null = null
const load = async () => (loaded ??= (await import('./emoji.json')).default.map((g) => ({
  name: g.name,
  all: g.all.split('\n').map((line) => { const [sign, name, also = ''] = line.split('\t'); return { sign, name, words: `${name} ${also}`.toLowerCase() } }),
})))
const TABS: Record<string, string> = { Faces: '😀', People: '👋', 'Animals and nature': '🐻', 'Food and drink': '🍎', 'Travel and places': '✈️', Activities: '⚽', Things: '💡', Symbols: '❤️', Flags: '🏁' }

const RECENT_KEY = 'orbyt:emoji'
const recent = (): string[] => {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]')
    return Array.isArray(kept) ? kept.filter((s) => typeof s === 'string').slice(0, 16) : []
  } catch {
    return []
  }
}
const remember = (sign: string) => {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([sign, ...recent().filter((s) => s !== sign)].slice(0, 16)))
  } catch {
    // Only the shortcut is lost.
  }
}

/** The emoji board: search, jump to a kind, or browse. Arrow keys move inside it. */
export function EmojiBoard({ value, onPick, autoFocus }: { value?: string; onPick: (sign: string) => void; autoFocus?: boolean }) {
  const [groups, setGroups] = useState<Group[] | null>(loaded)
  const [query, setQuery] = useState('')
  const [used] = useState(recent)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => { let live = true; void load().then((g) => { if (live) setGroups(g) }); return () => { live = false } }, [])

  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const search = words.join(' ')
  const shown = useMemo(() => {
    if (!groups) return []
    if (!search) {
      const every = groups.flatMap((g) => g.all)
      const mine = used.map((s) => every.find((e) => e.sign === s)).filter((e) => e !== undefined)
      return mine.length ? [{ name: 'Used lately', all: mine }, ...groups] : groups
    }
    const terms = search.split(' ')
    // Names that start with what was typed come first.
    const found = groups.flatMap((g) => g.all).filter((e) => terms.every((t) => e.words.includes(t))).sort((a, b) => Number(b.name.startsWith(terms[0])) - Number(a.name.startsWith(terms[0])))
    return found.length ? [{ name: 'Found', all: found.slice(0, 120) }] : []
  }, [groups, search, used])

  const pick = (sign: string) => { remember(sign); onPick(sign) }
  const move = (e: React.KeyboardEvent) => {
    const keys = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp']
    if (!keys.includes(e.key)) return
    const all = [...list.current!.querySelectorAll<HTMLButtonElement>('button')]
    const at = all.indexOf(document.activeElement as HTMLButtonElement)
    if (at < 0) {
      if (e.key !== 'ArrowDown') return
      e.preventDefault()
      return all[0]?.focus()
    }
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'ArrowRight') return all[at + 1]?.focus()
    if (e.key === 'ArrowLeft') return all[at - 1]?.focus()
    const from = all[at].getBoundingClientRect()
    const by = e.key === 'ArrowDown' ? 1 : -1
    for (let i = at + by; all[i]; i += by) {
      const box = all[i].getBoundingClientRect()
      if (box.top !== from.top && Math.abs(box.left - from.left) < box.width / 2) return all[i].focus()
    }
    if (by < 0) (list.current!.parentElement!.querySelector('input') as HTMLInputElement).focus()
  }

  return (
    <div className="emoji-board" onKeyDown={move}>
      <input
        className="input" type="search" aria-label="Search emoji" placeholder="Search emoji" value={query} onChange={(e) => setQuery(e.target.value)} data-autofocus={autoFocus || undefined}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); const first = shown[0]?.all[0]; if (search && first) pick(first.sign) } }}
      />
      {!search && (
        <div className="emoji-kinds" role="group" aria-label="Jump to">
          {Object.entries(TABS).map(([name, sign]) => (
            <button
              key={name} type="button" aria-label={name} title={name}
              onClick={() => { const to = list.current?.querySelector<HTMLElement>(`[data-kind="${name}"]`); if (to) list.current!.scrollTo({ top: to.offsetTop, behavior: 'smooth' }) }}
            >{sign}</button>
          ))}
        </div>
      )}
      <div className="emoji-list" ref={list} role="group" aria-label="Emoji" tabIndex={-1}>
        {shown.map((g) => (
          <section key={g.name} data-kind={g.name}>
            <h3>{g.name}</h3>
            <div className="emoji-grid">
              {g.all.map((e, i) => <button key={e.sign} type="button" tabIndex={i === 0 ? 0 : -1} aria-label={e.name} title={e.name} aria-pressed={e.sign === value} onClick={() => pick(e.sign)}>{e.sign}</button>)}
            </div>
          </section>
        ))}
        {groups && !shown.length && <p className="muted">Nothing called “{query.trim()}”.</p>}
      </div>
    </div>
  )
}
