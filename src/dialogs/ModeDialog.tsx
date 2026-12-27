import { useState } from 'react'
import { HOME_MODE, MODE_IDEAS, SYMBOLS, TONES, freshStyle, symbolName, toneName } from '../lib/modes'
import type { ModeInfo } from '../lib/types'
import { toast } from '../state/feedback'
import { actions, useWorkspace } from '../state/workspace'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Field } from '../ui/Field'
import { HoldButton } from '../ui/HoldButton'
import { ModeCard, Sign } from '../ui/Mode'
import { useAction } from '../ui/useAction'

/** Makes a mode, or changes one. The card at the top is what it will look like. */
export default function ModeDialog({ onClose, mode: name }: { onClose: () => void; mode?: string }) {
  const { modes, pages, deadlines, recipes } = useWorkspace()
  const existing = modes.find((m) => m.name === name)
  const [draft, setDraft] = useState<ModeInfo>(() => existing ?? { name: '', ...freshStyle(modes) })
  const [styled, setStyled] = useState(false)
  const { busy, error, setError, run } = useAction()
  const set = (changes: Partial<ModeInfo>) => { setDraft((d) => ({ ...d, ...changes })); if (!('name' in changes)) setStyled(true) }
  const ideas = MODE_IDEAS.filter((i) => !modes.some((m) => m.name.toLowerCase() === i.name.toLowerCase()))
  const locked = existing?.name === HOME_MODE

  const save = async () => {
    if (!draft.name.trim()) return setError('Give the mode a name.')
    const done = await run(() => (existing ? actions.updateMode(existing.name, draft) : actions.createMode(draft)))
    if (!done) return
    if (!existing) toast(`${draft.name.trim()} is ready`)
    onClose()
  }
  const remove = async () => {
    if (existing && (await run(() => actions.deleteMode(existing.name)))) onClose()
  }
  const inside = existing ? pages.filter((p) => p.mode === existing.name).length + deadlines.filter((d) => d.mode === existing.name).length + recipes.filter((r) => r.mode === existing.name).length : 0

  return (
    <Dialog
      title={existing ? `Edit ${existing.name}` : 'New mode'} onClose={onClose} onSubmit={() => void save()}
      footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" busy={busy}>{existing ? 'Save' : 'Create mode'}</Button></>}
    >
      <div className="form">
        <ModeCard {...draft} name={draft.name.trim() || 'Your mode'} />
        {locked ? <p className="muted">Personal keeps its name and is always there. Its colour and symbol are up to you.</p> : (
          <Field label="Name"><input value={draft.name} maxLength={24} autoComplete="off" onChange={(e) => set({ name: e.target.value })} data-autofocus /></Field>
        )}
        {!existing && ideas.length > 0 && (
          <div className="chips" role="group" aria-label="Ideas">
            {ideas.map((i) => <button key={i.name} type="button" className="chip" onClick={() => setDraft((d) => (styled ? { ...d, name: i.name } : { name: i.name, tone: i.tone, symbol: i.symbol }))}><Sign tone={i.tone} symbol={i.symbol} />{i.name}</button>)}
          </div>
        )}
        <fieldset className="field">
          <legend className="field-label">Colour</legend>
          <div className="swatches">
            {TONES.map((t) => (
              <label key={t} data-tone={t} title={toneName(t)}><input type="radio" name="tone" checked={t === draft.tone} aria-label={toneName(t)} onChange={() => set({ tone: t })} /><i aria-hidden /></label>
            ))}
          </div>
        </fieldset>
        <fieldset className="field">
          <legend className="field-label">Symbol</legend>
          <div className="swatches">
            {SYMBOLS.map((s) => (
              <label key={s} title={symbolName(s)}><input type="radio" name="symbol" checked={s === draft.symbol} aria-label={symbolName(s)} onChange={() => set({ symbol: s })} /><span><Sign tone={draft.tone} symbol={s} /></span></label>
            ))}
          </div>
        </fieldset>
        {error && <p className="form-error" role="alert">{error}</p>}
        {existing && !locked && (
          <div className="mode-delete">
            <p>{inside ? `Deleting ${existing.name} keeps what is in it: ${inside === 1 ? 'one item moves' : `${inside} items move`} to Personal.` : `There is nothing in ${existing.name} yet.`}</p>
            <HoldButton onConfirm={() => void remove()}>Delete mode</HoldButton>
          </div>
        )}
      </div>
    </Dialog>
  )
}
