import type { BlueprintConfig, Mode } from '../lib/types'

/** A small drawing of a home screen and sidebar. */
export function SetupPreview({ config, mode }: { config: BlueprintConfig; mode: Mode }) {
  const widgets = config.dashboard_layout.widgets.filter((w) => w.enabled)
  const sections = config.sidebar_preferences?.sections.filter((s) => s.visible)
  const rows = (type: string) => (type === 'tasks' ? 4 : type === 'deadlines' ? 2 : 3)
  return (
    <div
      className="setup" data-mode={mode} role="img"
      aria-label={`Home: ${widgets.map((w) => w.title).join(', ') || 'empty'}.${sections ? ` Sidebar: ${sections.map((s) => s.label).join(', ')}.` : ''}`}
    >
      {sections && <ul className="setup-side" aria-hidden>{sections.map((s) => <li key={s.id}>{s.label}</li>)}</ul>}
      <div className="setup-main" aria-hidden>
        {widgets.map((w) => (
          <div key={w.id}>
            <strong>{w.title}</strong>
            {Array.from({ length: rows(w.type) }, (_, i) => <i key={i} style={{ width: `${[88, 64, 76, 52][i]}%` }} />)}
          </div>
        ))}
        {!widgets.length && <p>Nothing shown on home</p>}
      </div>
    </div>
  )
}
