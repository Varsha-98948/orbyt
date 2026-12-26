import { api } from '../lib/api'
import { MODES } from '../lib/types'
import { ErrorNotice, Skeleton } from '../ui/Feedback'
import { ModeTag } from '../ui/Mode'
import { useLoad } from '../ui/useLoad'
import './insights.css'

export default function InsightsScreen() {
  const { data, error, reload } = useLoad(async (signal) => (await api.analytics(signal)).analytics, [])
  return (
    <div className="screen">
      <header className="screen-head"><div><h1>Insights</h1><p>A count of what is in your workspace. Only you can see it.</p></div></header>
      {error ? <ErrorNotice message={error} onRetry={reload} /> : !data ? <Skeleton lines={8} /> : (
        <div className="insights">
          <dl className="figures">
            <Figure label="Pages" value={data.pages.total} note={`${data.pages.activeThisWeek} changed in the last 7 days`} />
            <Figure label="Open tasks" value={data.content.checklists - data.content.completedChecklists} note={`of ${data.content.checklists} in total`} />
            <Figure label="Open deadlines" value={data.deadlines.pending} note={data.deadlines.overdue ? `${data.deadlines.overdue} late` : `${data.deadlines.dueSoon} due in 7 days`} />
            <Figure label="Recipe runs" value={data.automations.totalRuns} note={data.automations.failedRuns ? `${data.automations.failedRuns} failed` : `${data.automations.activeRecipes} recipes on`} />
          </dl>
          <section aria-labelledby="by-mode">
            <h2 id="by-mode">Pages in each mode</h2>
            <table className="bars">
              <thead className="visually-hidden"><tr><th scope="col">Mode</th><th scope="col">Pages</th></tr></thead>
              <tbody>
                {MODES.map((m) => {
                  const n = data.pages.byMode[m]
                  const most = Math.max(1, ...Object.values(data.pages.byMode))
                  return (
                    <tr key={m} title={`${m}: ${n} ${n === 1 ? 'page' : 'pages'}`}>
                      <th scope="row"><ModeTag mode={m} /></th>
                      <td><span className="bar" style={{ width: `calc((100% - 3rem) * ${n / most})`, background: `var(--${m.toLowerCase()})` }} aria-hidden />{n}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </section>
          <section aria-labelledby="finished">
            <h2 id="finished">Finished so far</h2>
            <Meter label="Tasks" done={data.content.completedChecklists} total={data.content.checklists} />
            <Meter label="Deadlines" done={data.deadlines.completed} total={data.deadlines.total} />
            <Meter label="Recipe runs that worked" done={data.automations.totalRuns - data.automations.failedRuns} total={data.automations.totalRuns} />
          </section>
        </div>
      )}
    </div>
  )
}

const Figure = ({ label, value, note }: { label: string; value: number; note: string }) => (
  <div><dt>{label}</dt><dd><strong>{value.toLocaleString()}</strong><small>{note}</small></dd></div>
)

function Meter({ label, done, total }: { label: string; done: number; total: number }) {
  if (!total) return <div className="meter"><span>{label}</span><span className="muted">None yet</span></div>
  return (
    <div className="meter">
      <span id={`meter-${label}`}>{label}</span><span className="muted">{done} of {total}</span>
      <div role="meter" aria-labelledby={`meter-${label}`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-valuetext={`${done} of ${total}`}><i style={{ width: `${(done / total) * 100}%` }} /></div>
    </div>
  )
}
