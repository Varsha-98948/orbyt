import { useMemo, useState } from 'react'
import { api } from '../lib/api'
import { navigate, pagePath } from '../lib/router'
import { styleOf, toneProps } from '../lib/modes'
import type { ModeInfo, PageGraph } from '../lib/types'
import { EmptyState, ErrorNotice, Skeleton } from '../ui/Feedback'
import { Link } from '../ui/Link'
import { ModeTag } from '../ui/Mode'
import { useLoad } from '../ui/useLoad'
import { useStoredRenames, useWorkspace } from '../state/workspace'

const WIDTH = 1000
const shortTitle = (t: string) => (t.length > 24 ? `${t.slice(0, 23)}…` : t)
const nameWidth = (t: string) => shortTitle(t).length * 6.8

/** Linked pages pull together, all pages push apart, and each mode has its own place around the middle. */
function layout({ nodes, links }: PageGraph, modes: ModeInfo[]) {
  const height = Math.max(480, Math.min(1400, 260 + nodes.length * 14))
  const used = modes.filter((m) => nodes.some((n) => n.mode === m.name))
  const place = new Map(used.map((m, i) => {
    const a = ((i + 0.5) / used.length) * Math.PI * 2 - Math.PI / 2
    return [m.name, used.length < 2 ? [0.5, 0.5] : [0.5 + 0.24 * Math.cos(a), 0.5 + 0.24 * Math.sin(a)]] as const
  }))
  const points = nodes.map((n, i) => {
    const [cx, cy] = place.get(n.mode) ?? [0.5, 0.5]
    // The golden angle spreads neighbours without randomness, so the map looks the same every time.
    const a = i * 2.39996
    const r = 18 * Math.sqrt(i + 1)
    return { ...n, x: cx * WIDTH + r * Math.cos(a), y: cy * height + r * Math.sin(a), hx: cx * WIDTH, hy: cy * height }
  })
  const index = new Map(points.map((p, i) => [p.id, i]))
  const edges = links.flatMap((l) => {
    const a = index.get(l.source), b = index.get(l.target)
    return a === undefined || b === undefined ? [] : [[a, b] as const]
  })
  const rounds = nodes.length > 250 ? 60 : 180
  for (let step = 0; step < rounds; step++) {
    const heat = 1 - step / rounds
    const move = points.map((p) => [(p.hx - p.x) * 0.012, (p.hy - p.y) * 0.012])
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        const dx = points[i].x - points[j].x || 0.1, dy = points[i].y - points[j].y || 0.1
        const d2 = Math.max(dx * dx + dy * dy, 60)
        if (d2 > 90_000) continue
        const f = 2600 / d2 / Math.sqrt(d2)
        move[i][0] += dx * f; move[i][1] += dy * f; move[j][0] -= dx * f; move[j][1] -= dy * f
      }
    }
    for (const [a, b] of edges) {
      const dx = points[b].x - points[a].x, dy = points[b].y - points[a].y
      const f = (Math.hypot(dx, dy) - 110) * 0.0006
      move[a][0] += dx * f; move[a][1] += dy * f; move[b][0] -= dx * f; move[b][1] -= dy * f
    }
    points.forEach((p, i) => {
      const size = Math.hypot(move[i][0], move[i][1]) || 1
      const limit = Math.min(size, 24 * heat + 1) / size
      p.x = Math.max(70, Math.min(WIDTH - 70, p.x + move[i][0] * limit))
      p.y = Math.max(30, Math.min(height - 40, p.y + move[i][1] * limit))
    })
  }
  // Names sit under the dots; move pages apart where two names would overlap.
  for (let step = 0; step < 40; step++) {
    let moved = false
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        const [a, b] = points[i].y <= points[j].y ? [points[i], points[j]] : [points[j], points[i]]
        const gap = 40 - (b.y - a.y)
        if (gap <= 0 || Math.abs(a.x - b.x) > (nameWidth(a.title) + nameWidth(b.title)) / 2 + 8) continue
        a.y -= gap / 2 + 0.5
        b.y += gap / 2 + 0.5
        moved = true
      }
    }
    if (!moved) break
  }
  const left = Math.min(...points.map((p) => p.x - Math.max(24, nameWidth(p.title) / 2))) - 16
  const right = Math.max(...points.map((p) => p.x + Math.max(24, nameWidth(p.title) / 2))) + 16
  const top = Math.min(...points.map((p) => p.y)) - 32
  const bottom = Math.max(...points.map((p) => p.y)) + 52
  return { points, edges, box: { x: left, y: top, width: right - left, height: bottom - top } }
}

export function PageMap() {
  const { data, error, reload } = useLoad((signal) => api.pages.graph(signal), [useStoredRenames()])
  const { modes } = useWorkspace()
  const [focus, setFocus] = useState<number | null>(null)
  const map = useMemo(() => (data ? layout(data, modes) : null), [data, modes])
  if (error) return <ErrorNotice message={error} onRetry={reload} />
  if (!map || !data) return <Skeleton lines={8} />
  if (!data.nodes.length) return <EmptyState title="Nothing to map yet">Pages appear here as you create them, with lines between the ones that link to each other.</EmptyState>
  const near = new Set(focus === null ? [] : [focus, ...map.edges.flatMap(([a, b]) => (a === focus ? [b] : b === focus ? [a] : []))])
  const { x, y, width, height } = map.box
  return (
    <>
      <div className="map-legend">
        {modes.map((m) => <ModeTag key={m.name} mode={m.name} />)}
        <span className="muted">{data.links.length ? 'A line means one page links to the other.' : 'Type [[ on a page to link it to another. Links show up here as lines.'}</span>
      </div>
      <div className="map">
        <svg viewBox={`${x} ${y} ${width} ${height}`} style={{ maxWidth: width * 1.4, minWidth: width * 0.55 }} role="group" aria-label="Map of your pages" onMouseLeave={() => setFocus(null)}>
          {map.edges.map(([a, b], i) => (
            <line key={i} x1={map.points[a].x} y1={map.points[a].y} x2={map.points[b].x} y2={map.points[b].y} className={focus !== null && (a === focus || b === focus) ? 'is-near' : focus !== null ? 'is-far' : ''} />
          ))}
          {map.points.map((p, i) => (
            <a
              key={p.id} href={pagePath(p.id)} aria-label={`${p.title}, ${p.mode}`} className={focus !== null && !near.has(i) ? 'is-far' : ''} {...toneProps(styleOf(modes, p.mode).tone)}
              onMouseEnter={() => setFocus(i)} onFocus={() => setFocus(i)} onBlur={() => setFocus(null)}
              onClick={(e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); navigate(pagePath(p.id)) }}
            >
              <title>{p.title}</title>
              <circle cx={p.x} cy={p.y} r="22" fill="transparent" />
              <circle cx={p.x} cy={p.y} r={Math.min(12, 5 + Math.sqrt(p.blockCount))} fill="var(--p)" />
              <text x={p.x} y={p.y + 30} textAnchor="middle">{shortTitle(p.title)}</text>
            </a>
          ))}
        </svg>
      </div>
      <details className="map-list">
        <summary>Show as a list</summary>
        <ul>
          {map.points.map((p, i) => {
            const to = map.edges.flatMap(([a, b]) => (a === i ? [map.points[b]] : []))
            return <li key={p.id}><Link to={pagePath(p.id)}>{p.title}</Link>{to.length > 0 && <span className="muted"> links to {to.map((t) => t.title).join(', ')}</span>}</li>
          })}
        </ul>
      </details>
    </>
  )
}
