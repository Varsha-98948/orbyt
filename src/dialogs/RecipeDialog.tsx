import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { copy } from '../lib/copy'
import { ACTION_LABELS, DAYS, DAY_NAMES, DUE_OPTIONS, emptyStep } from '../lib/recipes'
import { RECIPE_TEMPLATES, forModes } from '../lib/templates'
import { hookAddress } from '../lib/router'
import { TOOLS } from '../lib/tools'
import type { ActionId, Mode, RecipeCondition, RecipeDraft, RecipeStep } from '../lib/types'
import { loadConnections, useConnections } from '../state/connections'
import { toast } from '../state/feedback'
import { closeDialog } from '../state/ui'
import { actions, useWorkspace } from '../state/workspace'
import { Button, IconButton } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Checkbox, Field, Segments } from '../ui/Field'
import { Link } from '../ui/Link'
import { ModePicker } from '../ui/Mode'
import { useAction } from '../ui/useAction'
import { PageOptions } from './CreateDialogs'

const blank = (mode: Mode): RecipeDraft => ({
  name: '', description: '', mode, enabled: true, trigger_type: 'manual', trigger_config: {}, conditions: [], actions: [emptyStep('page:create', mode)], failure_policy: 'stop',
})
const FROM_A_CALL = (mode: Mode): Partial<RecipeDraft> => ({ trigger_type: 'webhook', actions: [{ action_id: 'page:create', params: { title: '{{title}}', mode, icon: '📥', initial_content: '{{text}}' } }] })
const WEEKDAY_NAMES = DAYS.map((d) => DAY_NAMES[d])

export default function RecipeDialog({ onClose, recipeId, template, trigger }: { onClose: () => void; recipeId?: string; template?: number; trigger?: 'webhook' }) {
  const { recipes, settings, workspace, modes } = useWorkspace()
  const existing = recipes.find((r) => r.id === recipeId)
  const [draft, setDraft] = useState<RecipeDraft>(() => {
    const from = existing ?? (template === undefined ? { ...blank(settings.active_mode), ...(trigger && FROM_A_CALL(settings.active_mode)) } : forModes(RECIPE_TEMPLATES[template], modes.map((m) => m.name), settings.active_mode))
    const { name, description, mode, enabled, trigger_type, trigger_config, conditions, actions: steps, failure_policy } = from
    return { name, description, mode, enabled, trigger_type, trigger_config, conditions: conditions.filter((c) => c.field !== 'always'), actions: steps, failure_policy }
  })
  const { busy, error, setError, run } = useAction()
  const set = (changes: Partial<RecipeDraft>) => setDraft((d) => ({ ...d, ...changes }))
  const scheduled = draft.trigger_type === 'scheduled'
  const called = draft.trigger_type === 'webhook'
  /** Nobody is there to see a website open. */
  const alone = scheduled || called
  const days = draft.trigger_config.days ?? []

  const setStep = (i: number, step: RecipeStep) => set({ actions: draft.actions.map((s, j) => (j === i ? step : s)) })
  const moveStep = (i: number, by: -1 | 1) => {
    const next = [...draft.actions]
    ;[next[i], next[i + by]] = [next[i + by], next[i]]
    set({ actions: next })
  }
  const save = async () => {
    if (!draft.name.trim()) return setError('Give the recipe a name.')
    const done = await run(async () => {
      const { recipe } = existing ? await api.recipes.update(existing.id, draft) : await api.recipes.create(draft)
      actions.upsertRecipe(recipe)
      toast(existing ? 'Recipe saved' : 'Recipe created')
    })
    if (done) onClose()
  }

  return (
    <Dialog
      wide title={existing ? 'Edit recipe' : 'New recipe'} description="A recipe does a series of steps for you, when you run it, on a schedule, or when another website calls it." onClose={onClose} onSubmit={() => void save()}
      footer={
        <>
          {error && <p className="form-error push" role="alert">{error}</p>}
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy}>{existing ? 'Save' : 'Create recipe'}</Button>
        </>
      }
    >
      <div className="form">
        <div className="form-row">
          <Field label="Name"><input value={draft.name} maxLength={100} onChange={(e) => set({ name: e.target.value })} autoComplete="off" data-autofocus /></Field>
          <Field label="Description"><input value={draft.description} maxLength={500} onChange={(e) => set({ description: e.target.value })} placeholder="Optional" autoComplete="off" /></Field>
        </div>
        <ModePicker value={draft.mode} onChange={(mode) => set({ mode })} />

        <h3 className="form-heading">When</h3>
        <Segments
          label="When it runs" value={draft.trigger_type}
          onChange={(trigger_type) => set({
            trigger_type,
            trigger_config: trigger_type === 'scheduled' && !days.length ? { schedule_time: '09:00', days: DAYS.slice(0, 5) } : draft.trigger_config,
          })}
          options={[{ value: 'manual', label: 'I run it' }, { value: 'scheduled', label: 'On a schedule' }, { value: 'webhook', label: 'A website calls' }]}
        />
        {scheduled && (
          <div className="schedule">
            <Field label="Time" hint={`${workspace.timezone ?? 'UTC'} time`}>
              <input type="time" required value={draft.trigger_config.schedule_time ?? ''} onChange={(e) => set({ trigger_config: { ...draft.trigger_config, schedule_time: e.target.value } })} />
            </Field>
            <fieldset className="field">
              <legend className="field-label">Days</legend>
              <div className="days">
                {DAYS.map((d) => (
                  <label key={d}>
                    <input
                      type="checkbox" checked={days.includes(d)} aria-label={DAY_NAMES[d]}
                      onChange={(e) => set({ trigger_config: { ...draft.trigger_config, days: DAYS.filter((x) => (x === d ? e.target.checked : days.includes(x))) } })}
                    />
                    <span aria-hidden>{d}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
        )}

        {called && <Hook id={existing?.id} />}

        <h3 className="form-heading">Steps</h3>
        <ol className="step-editors">
          {draft.actions.map((step, i) => (
            <li key={i}>
              <div className="step-head">
                <span className="step-number" aria-hidden>{i + 1}</span>
                <select
                  className="input" aria-label={`Step ${i + 1}: what to do`} value={step.action_id}
                  onChange={(e) => setStep(i, emptyStep(e.target.value as ActionId, draft.mode))}
                >
                  {(Object.keys(ACTION_LABELS) as ActionId[]).map((id) => (
                    <option key={id} value={id} disabled={alone && id === 'tool:open'}>{ACTION_LABELS[id]}{alone && id === 'tool:open' ? ' (only when you run it)' : ''}</option>
                  ))}
                </select>
                <IconButton label={`Move step ${i + 1} up`} icon={<ArrowUp />} disabled={i === 0} onClick={() => moveStep(i, -1)} />
                <IconButton label={`Move step ${i + 1} down`} icon={<ArrowDown />} disabled={i === draft.actions.length - 1} onClick={() => moveStep(i, 1)} />
                <IconButton label={`Remove step ${i + 1}`} icon={<Trash2 />} disabled={draft.actions.length === 1} onClick={() => set({ actions: draft.actions.filter((_, j) => j !== i) })} />
              </div>
              <StepFields step={step} mode={draft.mode} onChange={(params) => setStep(i, { ...step, params: { ...step.params, ...params } })} />
              {alone && step.action_id === 'tool:open' && <p className="field-error">Opening a website needs your browser, so it only works when you run the recipe. Choose another step.</p>}
            </li>
          ))}
        </ol>
        <div><Button size="small" icon={<Plus aria-hidden />} disabled={draft.actions.length >= 10} onClick={() => set({ actions: [...draft.actions, emptyStep('page:create', draft.mode)] })}>Add step</Button></div>
        <Checkbox
          label="Carry on if a step fails" hint="Otherwise the recipe stops at the first problem."
          checked={draft.failure_policy === 'continue'} onChange={(e) => set({ failure_policy: e.target.checked ? 'continue' : 'stop' })}
        />

        <h3 className="form-heading">Only if</h3>
        <Conditions value={draft.conditions} onChange={(conditions) => set({ conditions })} />
      </div>
    </Dialog>
  )
}

function StepFields({ step, mode, onChange }: { step: RecipeStep; mode: Mode; onChange: (params: RecipeStep['params']) => void }) {
  const { pages, deadlines, modes } = useWorkspace()
  const p = step.params
  const text = (name: string) => ({ value: String(p[name] ?? ''), onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => onChange({ [name]: e.target.value }) })
  const modeSelect = (name: string, label = 'Mode') => (
    <Field label={label}><select {...text(name)}>{modes.map((m) => <option key={m.name}>{m.name}</option>)}</select></Field>
  )
  const pageSelect = (
    <Field label="Page"><select required {...text('page_id')}><option value="" disabled>Choose a page</option><PageOptions pages={pages} first={mode} /></select></Field>
  )
  switch (step.action_id) {
    case 'page:create':
      return (
        <div className="step-fields">
          <Field label="Title" hint="{{date}} and {{weekday}} become the day it runs."><input required maxLength={200} {...text('title')} /></Field>
          {modeSelect('mode')}
          <div className="span"><Field label="First lines"><textarea maxLength={5000} rows={2} placeholder="Optional" {...text('initial_content')} /></Field></div>
        </div>
      )
    case 'page:append':
      return (
        <div className="step-fields">
          {pageSelect}
          <div className="span"><Field label="Text" hint="It goes at the end of the page. {{date}} becomes the day it runs."><textarea required maxLength={5000} rows={2} {...text('content')} /></Field></div>
        </div>
      )
    case 'web:send':
      return <SendFields site={text('connection_id')} message={text('message')} />
    case 'task:add-checklist-item':
      return <div className="step-fields"><Field label="Task"><input required maxLength={500} {...text('content')} /></Field>{pageSelect}</div>
    case 'task:create-deadline': {
      const due = String(p.due_date ?? 'today')
      return (
        <div className="step-fields">
          <Field label="Title"><input required maxLength={200} {...text('title')} /></Field>
          <Field label="Due">
            <select {...text('due_date')}>
              {!DUE_OPTIONS.some(([v]) => v === due) && <option value={due}>{due}</option>}
              {DUE_OPTIONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select>
          </Field>
          {modeSelect('mode')}
        </div>
      )
    }
    case 'task:toggle-status':
      return (
        <div className="step-fields">
          <Field label="Deadline"><select required {...text('deadline_id')}><option value="" disabled>Choose a deadline</option>{deadlines.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}</select></Field>
          <Field label="Mark as"><select {...text('status')}><option value="completed">Done</option><option value="pending">Open</option></select></Field>
        </div>
      )
    case 'page:pin':
      return (
        <div className="step-fields">
          {pageSelect}
          <Field label="Do this"><select value={p.pinned === false ? 'unpin' : 'pin'} onChange={(e) => onChange({ pinned: e.target.value === 'pin' })}><option value="pin">Pin it</option><option value="unpin">Unpin it</option></select></Field>
        </div>
      )
    case 'mode:switch':
      return <div className="step-fields">{modeSelect('target_mode', 'Switch to')}</div>
    case 'tool:open':
      return <div className="step-fields"><Field label="Website"><select {...text('tool_id')}>{TOOLS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></Field></div>
  }
}

type Bound = { value: string; onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => void }
function SendFields({ site, message }: { site: Bound; message: Bound }) {
  const data = useConnections()
  useEffect(() => { if (!data) void loadConnections().catch(() => {}) }, [data])
  if (data && !data.connections.length) {
    return <p className="muted step-note">No website is connected yet. <Link className="sweep" to="/automations/connections" onClick={closeDialog}>Connect one</Link>, then come back to this recipe.</p>
  }
  return (
    <div className="step-fields">
      <Field label="Website"><select required {...site}><option value="" disabled>Choose a website</option>{data?.connections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <div className="span"><Field label="Message" hint="{{date}} and {{weekday}} become the day it runs."><textarea required maxLength={2000} rows={2} {...message} /></Field></div>
    </div>
  )
}

/** The address other websites call, and what they can send. */
function Hook({ id }: { id?: string }) {
  const { recipes } = useWorkspace()
  const recipe = recipes.find((r) => r.id === id)
  const { busy, error, run } = useAction()
  const address = recipe?.hook_token ? hookAddress(recipe.hook_token) : null
  return (
    <div className="hook">
      {address ? (
        <>
          <div className="share-url"><input className="input" readOnly aria-label="Address to call" value={address} onFocus={(e) => e.target.select()} /><Button icon={<Copy aria-hidden />} onClick={() => void copy(address, 'Address copied')}>Copy</Button></div>
          <p className="muted">Anyone who has this address can start the recipe. <button type="button" className="text-button" disabled={busy} onClick={() => void run(async () => { const { hook_token } = await api.recipes.newHook(recipe!.id); actions.upsertRecipe({ ...recipe!, hook_token }); toast('New address. The old one no longer works.') })}>Replace it</button> if it gets out.</p>
        </>
      ) : <p className="muted">You get a secret address when you save. Paste it into a form, a phone shortcut, Zapier or anything else that can send a POST request.</p>}
      <p className="muted">Use what arrives by its name in double braces. A site that sends <code>{'{"title": "Milk"}'}</code> fills in <code>{'{{title}}'}</code>. Plain text is <code>{'{{text}}'}</code>.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
  )
}

const CONDITIONS: [RecipeCondition['field'], string][] = [['day_of_week', 'The day is'], ['pending_deadlines', 'Open deadlines, at least'], ['page_count', 'Pages in the mode, at least']]
const newCondition = (field: RecipeCondition['field']): RecipeCondition => (field === 'day_of_week' ? { field, operator: 'equals', value: 'Monday' } : { field, operator: 'gte', value: 1 })

function Conditions({ value, onChange }: { value: RecipeCondition[]; onChange: (v: RecipeCondition[]) => void }) {
  const { modes } = useWorkspace()
  const set = (i: number, c: RecipeCondition) => onChange(value.map((x, j) => (j === i ? c : x)))
  return (
    <div className="conditions">
      {value.length === 0 && <p className="muted">It always runs. Add a condition to hold it back on some days.</p>}
      {value.map((c, i) => (
        <div key={i} className="condition">
          <select className="input" aria-label={`Condition ${i + 1}`} value={c.field} onChange={(e) => set(i, newCondition(e.target.value as RecipeCondition['field']))}>
            {CONDITIONS.map(([f, label]) => <option key={f} value={f}>{f === c.field && c.operator === 'gt' ? label.replace('at least', 'more than') : label}</option>)}
            {c.field === 'mode' && <option value="mode">The recipe’s mode is</option>}
          </select>
          {c.field === 'day_of_week' || c.field === 'mode' ? (
            <select className="input" aria-label="Value" value={String(c.value)} onChange={(e) => set(i, { ...c, value: e.target.value })}>
              {(c.field === 'mode' ? modes.map((m) => m.name) : WEEKDAY_NAMES).map((d) => <option key={d}>{d}</option>)}
            </select>
          ) : (
            <input className="input" type="number" min={0} max={100000} required aria-label="Number" value={c.value ?? 0} onChange={(e) => set(i, { ...c, value: e.target.valueAsNumber })} />
          )}
          <IconButton label={`Remove condition ${i + 1}`} icon={<Trash2 />} onClick={() => onChange(value.filter((_, j) => j !== i))} />
        </div>
      ))}
      <div><Button size="small" icon={<Plus aria-hidden />} disabled={value.length >= 5} onClick={() => onChange([...value, newCondition('day_of_week')])}>Add condition</Button></div>
    </div>
  )
}
