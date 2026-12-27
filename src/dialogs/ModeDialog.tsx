import { useState } from 'react'
import { isHex } from '../lib/color'
import { HOME_MODE, MODE_IDEAS, SYMBOLS, TONES, freshStyle, isDrawn, symbolName, toneName, toneProps } from '../lib/modes'
import type { ModeInfo } from '../lib/types'
import { toast } from '../state/feedback'
import { actions, useWorkspace } from '../state/workspace'
import { Button } from '../ui/Button'
import { ColourField } from '../ui/ColourField'
import { ask } from '../ui/Confirm'
import { Dialog } from '../ui/Dialog'
import { EmojiBoard } from '../ui/EmojiBoard'
import { Field, Segments } from '../ui/Field'
import { HoldButton } from '../ui/HoldButton'
import { ModeCard, Sign } from '../ui/Mode'
import { useAction } from '../ui/useAction'

/** Nothing is added until the person has said yes to it. */
export async function askToAdd(mode: ModeInfo) {
  return ask({
    title: `Add ${mode.name}?`, yes: `Add ${mode.name}`,
    body: <div className="ask-mode"><ModeCard {...mode} /><p>It gets a home screen, pages, deadlines and recipes of its own, kept apart from your other modes. You can change or delete it whenever you like.</p></div>,
  })
}

/** Makes a mode, or changes one. The card at the top is what it will look like. */
export default function ModeDialog({ onClose, mode: name, focus }: { onClose: () => void; mode?: string; focus?: 'delete' }) {
  const { modes, pages, deadlines, recipes } = useWorkspace()
  const existing = modes.find((m) => m.name === name)
  const [draft, setDraft] = useState<ModeInfo>(() => existing ?? { name: '', ...freshStyle(modes) })
  const [styled, setStyled] = useState(false)
  const [kind, setKind] = useState<'emoji' | 'drawn'>(() => (existing && isDrawn(existing.symbol) ? 'drawn' : 'emoji'))
  const { busy, error, setError, run } = useAction()
  const set = (changes: Partial<ModeInfo>) => { setDraft((d) => ({ ...d, ...changes })); if (!('name' in changes)) setStyled(true) }
  const ideas = MODE_IDEAS.filter((i) => !modes.some((m) => m.name.toLowerCase() === i.name.toLowerCase()))
  const locked = existing?.name === HOME_MODE

  const save = async () => {
    if (!draft.name.trim()) return setError('Give the mode a name.')
    if (!existing && !(await askToAdd({ ...draft, name: draft.name.trim() }))) return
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
        {locked ? <p className="muted">Personal keeps its name and is always there. Its colour and sign are up to you.</p> : (
          <Field label="Name"><input value={draft.name} maxLength={24} autoComplete="off" onChange={(e) => set({ name: e.target.value })} data-autofocus={!focus || undefined} /></Field>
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
              <label key={t} {...toneProps(t)} title={toneName(t)}><input type="radio" name="tone" checked={t === draft.tone} aria-label={toneName(t)} onChange={() => set({ tone: t })} /><i aria-hidden /></label>
            ))}
          </div>
          <ColourField label="Or any colour" value={isHex(draft.tone) ? draft.tone : undefined} shown={isHex(draft.tone) ? draft.tone : 'var(--accent)'} onChange={(hex) => set({ tone: hex })} />
        </fieldset>
        <fieldset className="field">
          <legend className="field-label">Sign</legend>
          <Segments label="Kind of sign" value={kind} onChange={setKind} options={[{ value: 'emoji', label: 'Emoji' }, { value: 'drawn', label: 'Drawn' }]} />
          {kind === 'emoji' ? <EmojiBoard value={draft.symbol} onPick={(symbol) => set({ symbol })} /> : <div className="swatches">
            {SYMBOLS.map((s) => (
              <label key={s} title={symbolName(s)}><input type="radio" name="symbol" checked={s === draft.symbol} aria-label={symbolName(s)} onChange={() => set({ symbol: s })} /><span><Sign tone={draft.tone} symbol={s} /></span></label>
            ))}
          </div>}
        </fieldset>
        {error && <p className="form-error" role="alert">{error}</p>}
        {existing && !locked && (
          <div className="mode-delete" ref={(el) => { if (focus) el?.scrollIntoView({ block: 'center' }) }}>
            <p>{inside ? `Deleting ${existing.name} keeps what is in it: ${inside === 1 ? 'one item moves' : `${inside} items move`} to Personal.` : `There is nothing in ${existing.name} yet.`}{existing.shared && ' Friends you shared it with can no longer open its pages.'}{inside > 0 && modes.find((m) => m.name === HOME_MODE)?.shared && ' You share Personal, so its friends will see these pages.'}</p>
            <HoldButton onConfirm={() => void remove()}>Delete mode</HoldButton>
          </div>
        )}
      </div>
    </Dialog>
  )
}
