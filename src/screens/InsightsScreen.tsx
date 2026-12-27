import { api } from '../lib/api'
import { styleOf, toneProps } from '../lib/modes'
import { useWorkspace } from '../state/workspace'
import { ErrorNotice, Handoff, Skeleton } from '../ui/Feedback'
import { Link } from '../ui/Link'
import { ModeGlyph } from '../ui/Mode'
import { useReveal } from '../ui/motion'
import { useLoad } from '../ui/useLoad'
import './insights.css'

export default function InsightsScreen() {
  const { modes } = useWorkspace()
  const { data, error, reload } = useLoad(async (signal) => (await api.analytics(signal)).analytics, [])
  const reveal = useReveal<HTMLDivElement>(!!data)
  return (
    <div className="screen">
      <header className="screen-head"><div><h1>Insights</h1><p>A count of what is in your workspace. Only you can see it.</p></div></header>
      {error ? <ErrorNotice message={error} onRetry={reload} /> : <Handoff ready={!!data} skeleton={<Skeleton lines={8} />}>{data && (
        <div className="insights" ref={reveal}>
          <dl className="figures">
            <Figure label="Pages" to="/pages" value={data.pages.total} note={`${data.pages.activeThisWeek} changed in the last 7 days`} />
            <Figure label="Open tasks" value={data.content.checklists - data.content.completedChecklists} note={`of ${data.content.checklists} in total`} />
            <Figure label="Open deadlines" value={data.deadlines.pending} note={data.deadlines.overdue ? `${data.deadlines.overdue} late` : `${data.deadlines.dueSoon} due in 7 days`} />
            <Figure label="Recipe runs" to="/automations/history" value={data.automations.totalRuns} note={data.automations.failedRuns ? `${data.automations.failedRuns} failed` : `${data.automations.activeRecipes} recipes on`} />
          </dl>
          <section aria-labelledby="by-mode">
            <h2 id="by-mode">Pages in each mode</h2>
            <ul className="shares">
              {modes.map(({ name: m }) => {
                const n = data.pages.byMode[m] ?? 0
                const most = Math.max(1, ...Object.values(data.pages.byMode))
                return <li key={m} {...toneProps(styleOf(modes, m).tone)}><ModeGlyph mode={m} /><span className="truncate">{m}</span><div aria-hidden>{n > 0 && <i style={{ width: `${(n / most) * 100}%` }} />}</div><strong>{n.toLocaleString()}</strong></li>
              })}
            </ul>
          </section>
          <section aria-labelledby="finished">
            <h2 id="finished">Finished so far</h2>
            <div className="finished">
            <Meter label="Tasks" done={data.content.completedChecklists} total={data.content.checklists} />
            <Meter label="Deadlines" done={data.deadlines.completed} total={data.deadlines.total} />
            <Meter label="Recipe runs that worked" done={data.automations.totalRuns - data.automations.failedRuns} total={data.automations.totalRuns} />
            </div>
          </section>
        </div>
      )}</Handoff>}
    </div>
  )
}

const Figure = ({ label, value, note, to }: { label: string; value: number; note: string; to?: string }) => (
  <div><dt>{to ? <Link to={to}>{label}</Link> : label}</dt><dd><strong>{value.toLocaleString()}</strong><small>{note}</small></dd></div>
)

function Meter({ label, done, total }: { label: string; done: number; total: number }) {
  if (!total) return <div className="meter"><span>{label}</span><span className="muted">None yet</span></div>
  return (
    <div className="meter">
      <span id={`meter-${label}`}>{label}</span><span className="muted">{done} of {total}</span>
      <div role="meter" aria-labelledby={`meter-${label}`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-valuetext={`${done} of ${total}`}>{done > 0 && <i style={{ width: `${(done / total) * 100}%` }} />}</div>
    </div>
  )
}
