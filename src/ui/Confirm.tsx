import type { ReactNode } from 'react'
import { createStore, useStore } from '../state/feedback'
import { Button } from './Button'
import { Dialog } from './Dialog'

interface Question { title: string; body: ReactNode; yes: string; no?: string; danger?: boolean; answer: (ok: boolean) => void }
const questionStore = createStore<Question | null>(null)

/** Asks before doing something. Works on top of any other dialog. */
export const ask = (question: Omit<Question, 'answer'>) => new Promise<boolean>((resolve) => {
  questionStore.get()?.answer(false)
  questionStore.set({ ...question, answer: (ok) => { questionStore.set(null); resolve(ok) } })
})

export function ConfirmHost() {
  const q = useStore(questionStore)
  if (!q) return null
  return (
    <Dialog
      title={q.title} className="dialog-ask" onClose={() => q.answer(false)} onSubmit={() => q.answer(true)}
      footer={<><Button onClick={() => q.answer(false)}>{q.no ?? 'Not now'}</Button><Button type="submit" variant={q.danger ? 'danger' : 'primary'} data-autofocus>{q.yes}</Button></>}
    >{q.body}</Dialog>
  )
}
