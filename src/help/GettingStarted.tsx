import { Check, Rocket } from 'lucide-react'
import { errorMessage } from '../lib/http'
import { useDone } from '../state/firstSteps'
import { toastError } from '../state/feedback'
import { openDialog, tourStore } from '../state/ui'
import { actions, useWorkspace } from '../state/workspace'
import { Button } from '../ui/Button'
import { Popover } from '../ui/Menu'

/** What a new workspace comes with. */
const STARTERS = ['Start here', 'Weekly plan']

function useSteps() {
  const { pages, modes } = useWorkspace()
  const done = useDone()
  return [
    { name: 'Take the one-minute tour', done: done.includes('tour'), run: () => tourStore.set(0) },
    { name: 'Add a mode', done: modes.length > 1, run: () => openDialog({ type: 'mode' }) },
    { name: 'Write a page', done: pages.some((p) => !STARTERS.includes(p.title)), run: () => openDialog({ type: 'new-page' }) },
    { name: 'Make Orbyt look like you', done: done.includes('look'), run: () => openDialog({ type: 'look' }) },
    { name: 'Share something with a friend', done: pages.some((p) => p.shared || p.linked) || modes.some((m) => m.shared), run: () => (pages.length ? openDialog({ type: 'share', pageId: pages[0].id }) : openDialog({ type: 'new-page' })) },
  ]
}

/** Ticks itself off as things get done, wherever they are done. */
export function Steps({ onGo }: { onGo?: () => void }) {
  const steps = useSteps()
  const next = steps.find((s) => !s.done)
  return (
    <ol className="steps">
      {steps.map((s) => (
        <li key={s.name}><button type="button" className={s === next ? 'is-next' : ''} disabled={s.done} onClick={() => { onGo?.(); s.run() }}><span className="step-dot" aria-hidden>{s.done && <Check />}</span>{s.name}{s.done && <span className="visually-hidden">, done</span>}</button></li>
      ))}
    </ol>
  )
}

/** A small button for new people, gone as soon as they say so. */
export function GettingStarted() {
  const steps = useSteps()
  const count = steps.filter((s) => s.done).length
  const hide = () => void actions.updateWorkspace({ onboarded: true }).catch((err) => toastError(errorMessage(err)))
  return (
    <Popover label="Getting started" align="end" className="started" trigger={(props) => <Button icon={<Rocket aria-hidden />} {...props}>Getting started <span className="started-count">{count}/{steps.length}</span></Button>}>
      {(close) => (
        <>
          <h2>Getting started</h2>
          <Steps onGo={() => close(false)} />
          <div className="row"><Button size="small" variant="ghost" onClick={() => openDialog({ type: 'help' })}>All of Help</Button><Button size="small" className="push" onClick={() => { close(false); hide() }}>{count === steps.length ? 'All done, hide this' : 'Hide this'}</Button></div>
        </>
      )}
    </Popover>
  )
}
