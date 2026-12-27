import { Check, SlidersHorizontal } from 'lucide-react'
import { Board } from '../dashboard/Board'
import { GettingStarted } from '../help/GettingStarted'
import { daysUntil, formatDue } from '../lib/dates'
import { useStore } from '../state/feedback'
import { customizingStore, openDialog } from '../state/ui'
import { dashboardFor, useWorkspace } from '../state/workspace'
import { Button } from '../ui/Button'
import { Today } from '../ui/Today'
import './home.css'

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

export function HomeScreen() {
  const { settings, tasks, deadlines, workspace } = useWorkspace()
  const editing = useStore(customizingStore)
  const mode = settings.active_mode
  const open = tasks.filter((t) => !t.properties.checked && t.page_mode === mode).length
  const due = deadlines.filter((d) => d.status === 'pending' && d.mode === mode)
  const late = due.filter((d) => daysUntil(d.due_date) < 0).length
  const next = due.find((d) => daysUntil(d.due_date) >= 0)

  return (
    <div className="home">
      <header className="today sky">
        <div>
          <h1><Today /></h1>
          <p>
            {open ? plural(open, 'open task') : tasks.some((t) => t.page_mode === mode) ? 'All clear' : 'No open tasks'} in {mode}{late ? `, ${plural(late, 'deadline')} late` : ''}.
            {next && <> Next is <button type="button" onClick={() => openDialog({ type: 'deadline', deadline: next })}>{next.title}</button> ({daysUntil(next.due_date) < 2 ? formatDue(next.due_date).toLowerCase() : formatDue(next.due_date)}).</>}
          </p>
        </div>
        <div className="today-tools">
          {!workspace.onboarded_at && !editing && <GettingStarted />}
          <Button icon={editing ? <Check aria-hidden /> : <SlidersHorizontal aria-hidden />} variant={editing ? 'primary' : 'secondary'} aria-pressed={editing} onClick={() => customizingStore.set((on) => !on)}>{editing ? 'Done' : 'Customise'}</Button>
        </div>
      </header>
      <div className="home-board"><Board key={mode} mode={mode} layout={dashboardFor(settings, mode)} editing={editing} /></div>
    </div>
  )
}
