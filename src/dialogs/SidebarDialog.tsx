import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react'
import { useRef, useState } from 'react'
import type { SidebarSection } from '../lib/types'
import { actions, useWorkspace } from '../state/workspace'
import { Button, IconButton } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { moved, useDragLift } from '../ui/motion'

const ABOUT: Record<string, string> = {
  nav_home: 'Home', nav_pages: 'All pages', pages_tree: 'Page tree', quick_pinned: 'Pinned pages', nav_automations: 'Automations',
  nav_analytics: 'Insights', nav_settings: 'Settings',
}

export default function SidebarDialog({ onClose }: { onClose: () => void }) {
  const { settings } = useWorkspace()
  const [sections, setSections] = useState<SidebarSection[]>(settings.sidebar_preferences.sections)
  const [busy, setBusy] = useState(false)
  const change = (id: string, changes: Partial<SidebarSection>) => setSections((all) => all.map((s) => (s.id === id ? { ...s, ...changes } : s)))
  const move = (index: number, by: -1 | 1) => setSections((all) => {
    const next = [...all]
    ;[next[index], next[index + by]] = [next[index + by], next[index]]
    return next
  })
  const list = useRef<HTMLUListElement>(null)
  const lift = useDragLift(list, (from, to) => setSections((all) => moved(all, from, to)))
  const save = async () => {
    setBusy(true)
    await actions.saveSidebar(sections.map((s) => ({ ...s, label: s.label.trim() || ABOUT[s.id] })))
    onClose()
  }
  return (
    <Dialog
      title="What’s in the bar" description="Choose what is shown, in which order and under what name. It is the same in every mode." onClose={onClose} onSubmit={() => void save()}
      footer={
        <>
          <Button variant="ghost" className="push" onClick={() => { onClose(); void actions.resetInterface('sidebar') }}>Reset</Button>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy}>Save</Button>
        </>
      }
    >
      <ul className="sort-list" ref={list}>
        {sections.map((s, i) => (
          <li key={s.id} data-key={s.id}>
            <span className="grip" aria-hidden title="Drag to move" onPointerDown={lift}><GripVertical /></span>
            <input
              type="checkbox" className="check" checked={s.visible} disabled={s.locked} aria-label={`Show ${ABOUT[s.id]}`} title={s.locked ? 'Always shown' : undefined}
              onChange={(e) => change(s.id, { visible: e.target.checked })}
            />
            <input className="input" value={s.label} maxLength={40} aria-label={`Name for ${ABOUT[s.id]}`} placeholder={ABOUT[s.id]} onChange={(e) => change(s.id, { label: e.target.value })} />
            <IconButton label={`Move ${s.label} up`} icon={<ArrowUp />} disabled={i === 0} onClick={() => move(i, -1)} />
            <IconButton label={`Move ${s.label} down`} icon={<ArrowDown />} disabled={i === sections.length - 1} onClick={() => move(i, 1)} />
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
