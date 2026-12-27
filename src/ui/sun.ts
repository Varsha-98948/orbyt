import type { CSSProperties } from 'react'

/** Where the light comes over the edge: left in the morning, right in the evening, and low at night. */
export function sunlight(now = new Date()): CSSProperties {
  const hours = now.getHours() + now.getMinutes() / 60
  const up = hours >= 5 && hours < 20
  const x = up ? 16 + ((hours - 5) / 15) * 68 : hours >= 20 ? 88 : 12
  return { '--sun-x': `${x.toFixed(1)}%`, '--sun-on': up ? 1 : 0.6 } as CSSProperties
}
