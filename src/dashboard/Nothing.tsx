import type { ReactNode } from 'react'
import type { Mode, Widget } from '../lib/types'

export interface BodyProps {
  widget: Widget
  mode: Mode
  /** Changes what this tile remembers. */
  save: (settings: Partial<Widget['settings']>) => void
}
export const Nothing = ({ children }: { children: ReactNode }) => <div className="widget-empty">{children}</div>
