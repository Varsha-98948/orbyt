import { CalendarClock, Copy, Ellipsis, Pencil, Play, Plus, Trash2, Webhook } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { copy } from '../lib/copy'
import { formatDateTime, timeAgo } from '../lib/dates'
import { errorMessage } from '../lib/http'
import { hookAddress } from '../lib/router'
import { describeCondition, describeStep, describeTrigger } from '../lib/recipes'
import { RECIPE_TEMPLATES } from '../lib/templates'
import type { Recipe, RecipeRun, RunStatus } from '../lib/types'
import { openRunResult, StepResults } from '../dialogs/RunResult'
import { confirm, toast, toastError } from '../state/feedback'
import { openDialog } from '../state/ui'
import { actions, refresh, useWorkspace } from '../state/workspace'
import { Button, IconButton } from '../ui/Button'
import { EmptyState, ErrorNotice, Handoff, Skeleton } from '../ui/Feedback'
import { Menu, MenuDivider, MenuItem } from '../ui/Menu'
import { ModeTag } from '../ui/Mode'
import { useReveal } from '../ui/motion'
import { NavTabs } from '../ui/NavTabs'
import { useLoad } from '../ui/useLoad'
import { Connections } from './Connections'
import './lists.css'

const STATUS: Record<RunStatus, [string, string]> = {
  success: ['Worked', 'badge-success'], failed: ['Failed', 'badge-danger'], stopped: ['Didn’t run', ''], running: ['Running', 'badge-warning'], queued: ['Waiting', ''],
}
const StatusBadge = ({ status }: { status: RunStatus }) => <span key={status} className={`badge badge-pops ${STATUS[status][1]}`}>{STATUS[status][0]}</span>

export default function AutomationsScreen({ view }: { view: 'recipes' | 'history' | 'connections' }) {
  // Scheduled recipes run on the server, so what is on screen may be behind.
  useEffect(() => void refresh('recipes'), [view])
  return (
    <div className="screen">
      <header className="screen-head">
        <div><h1>Automations</h1><p>Recipes do repeated steps for you, when you ask, on a schedule, or when another website calls.</p></div>
        <div className="actions"><Button icon={<Plus aria-hidden />} onClick={() => openDialog({ type: 'recipe' })}>New recipe</Button></div>
      </header>
      <NavTabs label="Automations" tabs={[{ to: '/automations', label: 'Recipes', current: view === 'recipes' }, { to: '/automations/history', label: 'History', current: view === 'history' }, { to: '/automations/connections', label: 'Connections', current: view === 'connections' }]} />
      {view === 'recipes' ? <Recipes /> : view === 'history' ? <History /> : <Connections />}
    </div>
  )
}

function Recipes() {
  const { recipes } = useWorkspace()
  const reveal = useReveal<HTMLUListElement>()
  return (
    <>
      {recipes.length > 0 ? <ul className="recipes" ref={reveal}>{recipes.map((r) => <RecipeRow key={r.id} recipe={r} />)}</ul>
        : <EmptyState title="No recipes yet">Start from one of these, or build your own.</EmptyState>}
      <section className="templates" aria-labelledby="templates-title">
        <h2 id="templates-title">{recipes.length ? 'Start from an example' : 'Examples'}</h2>
        <ul className="row-list">
          {RECIPE_TEMPLATES.map((t, i) => (
            <li key={t.name} className="template">
              <div><strong>{t.name}</strong><p>{t.description}</p></div>
              <Button size="small" aria-label={`Use ${t.name}`} onClick={() => openDialog({ type: 'recipe', template: i })}>Use</Button>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}

function RecipeRow({ recipe: r }: { recipe: Recipe }) {
  const { pages, deadlines, workspace } = useWorkspace()
  const [busy, setBusy] = useState<'run' | 'other' | null>(null)
  const attempt = async (kind: 'run' | 'other', work: () => Promise<void>) => {
    setBusy(kind)
    try {
      await work()
    } catch (err) {
      toastError(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }
  const toggle = () => attempt('other', async () => {
    const { recipe } = await api.recipes.update(r.id, { enabled: !r.enabled })
    actions.upsertRecipe(recipe)
  })
  const remove = async () => {
    if (!(await confirm({ title: `Delete “${r.name}”?`, body: 'The recipe and its history will be removed. Pages and deadlines it made stay.', action: 'Delete recipe', danger: true }))) return
    await attempt('other', async () => {
      await api.recipes.remove(r.id)
      actions.removeRecipe(r.id)
      toast(`Deleted “${r.name}”`)
    })
  }
  const conditions = r.conditions.map(describeCondition).filter(Boolean)
  return (
    <li className={`recipe${r.enabled ? '' : ' is-off'}`}>
      <div className="recipe-head">
        <input type="checkbox" role="switch" className="switch" checked={r.enabled} disabled={busy !== null} aria-label={`${r.name} is on`} title={r.enabled ? 'On' : 'Off'} onChange={() => void toggle()} />
        <div className="recipe-name"><h2>{r.name}</h2>{r.description && <p>{r.description}</p>}</div>
        <Button size="small" icon={<Play aria-hidden />} busy={busy === 'run'} disabled={!r.enabled} aria-label={`Run ${r.name} now`} onClick={() => void attempt('run', async () => openRunResult(r.name, await actions.runRecipe(r)))}>Run now</Button>
        <Menu label={`Actions for ${r.name}`} align="end" trigger={(props) => <IconButton size="small" label={`Actions for ${r.name}`} title="Actions" icon={<Ellipsis />} {...props} />}>
          <MenuItem icon={<Pencil aria-hidden />} onSelect={() => openDialog({ type: 'recipe', recipeId: r.id })}>Edit</MenuItem>
          {r.hook_token && <MenuItem icon={<Webhook aria-hidden />} onSelect={() => void copy(hookAddress(r.hook_token!), 'Address copied')}>Copy its address</MenuItem>}
          <MenuItem icon={<Copy aria-hidden />} onSelect={() => void attempt('other', async () => { actions.upsertRecipe((await api.recipes.duplicate(r.id)).recipe); toast('Copied. The copy is off until you turn it on.') })}>Duplicate</MenuItem>
          <MenuDivider />
          <MenuItem icon={<Trash2 aria-hidden />} danger onSelect={() => void remove()}>Delete</MenuItem>
        </Menu>
      </div>
      <ol className="recipe-steps">{r.actions.map((s, i) => <li key={i}>{describeStep(s, pages, deadlines)}</li>)}</ol>
      <div className="recipe-facts">
        <ModeTag mode={r.mode} />
        <span>{r.trigger_type === 'scheduled' ? <CalendarClock aria-hidden /> : r.trigger_type === 'webhook' && <Webhook aria-hidden />}{describeTrigger(r)}</span>
        {conditions.map((c) => <span key={c}>{c}</span>)}
        {r.next_run_at && <span>Next: {formatDateTime(r.next_run_at, workspace.timezone)}</span>}
        {r.last_run_status && r.last_run_started_at && <span><StatusBadge status={r.last_run_status} /> {timeAgo(r.last_run_started_at)}</span>}
      </div>
    </li>
  )
}

function History() {
  const { workspace } = useWorkspace()
  const { data, error, reload } = useLoad(async (signal) => (await api.recipes.runs(signal)).runs, [])
  if (error) return <ErrorNotice message={error} onRetry={reload} />
  return (
    <Handoff ready={!!data} skeleton={<Skeleton lines={6} />}>
      {data?.length ? <ul className="row-list">{data.map((run) => <Run key={run.id} run={run} timezone={workspace.timezone} />)}</ul>
        : <EmptyState title="Nothing has run yet">Each time a recipe runs, what it did is listed here.</EmptyState>}
    </Handoff>
  )
}

const Run = ({ run, timezone }: { run: RecipeRun; timezone: string | null }) => (
  <li>
    <details className="run">
      <summary>
        <StatusBadge status={run.status} />
        <strong className="truncate">{run.recipe_name ?? 'Deleted recipe'}</strong>
        <span className="muted">{run.trigger_type === 'scheduled' ? 'Scheduled' : run.trigger_type === 'webhook' ? 'Called by a website' : 'Run by you'}</span>
        <time dateTime={run.started_at}>{formatDateTime(run.started_at, timezone)}</time>
      </summary>
      <div className="run-body">
        {run.error_message && <p className={run.status === 'failed' ? 'field-error' : 'muted'}>{run.error_message}</p>}
        {run.retry_at && <p className="muted">Trying again at {formatDateTime(run.retry_at, timezone)}.</p>}
        {run.step_results.length > 0 && <StepResults steps={run.step_results} />}
        {run.attempt > 1 && <p className="muted">Took {run.attempt} attempts.</p>}
      </div>
    </details>
  </li>
)
