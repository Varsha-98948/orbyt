import {
  ChevronRight, Code, Heading1, Heading2, Heading3, Lightbulb, List, ListChecks, ListOrdered, Minus, Pilcrow, Table, TextQuote, type LucideIcon,
} from 'lucide-react'
import type { Block, BlockType } from '../lib/types'

export interface BlockKind {
  key: string
  type: BlockType
  level?: 1 | 2 | 3
  label: string
  /** What to type for it. */
  hint: string
  /** Other words people look for it by. */
  also?: string
  icon: LucideIcon
}

export const BLOCK_KINDS: BlockKind[] = [
  { key: 'paragraph', type: 'paragraph', label: 'Text', hint: '', also: 'paragraph plain', icon: Pilcrow },
  { key: 'heading-1', type: 'heading', level: 1, label: 'Heading 1', hint: '#', also: 'title h1', icon: Heading1 },
  { key: 'heading-2', type: 'heading', level: 2, label: 'Heading 2', hint: '##', also: 'h2', icon: Heading2 },
  { key: 'heading-3', type: 'heading', level: 3, label: 'Heading 3', hint: '###', also: 'h3', icon: Heading3 },
  { key: 'toggle', type: 'toggle', label: 'Toggle list', hint: '>', also: 'collapse fold hide dropdown', icon: ChevronRight },
  { key: 'checklist', type: 'checklist', label: 'Checklist', hint: '[]', also: 'todo task', icon: ListChecks },
  { key: 'bulleted_list', type: 'bulleted_list', label: 'Bulleted list', hint: '-', also: 'points', icon: List },
  { key: 'numbered_list', type: 'numbered_list', label: 'Numbered list', hint: '1.', also: 'steps ordered', icon: ListOrdered },
  { key: 'quote', type: 'quote', label: 'Quote', hint: '"', also: 'citation', icon: TextQuote },
  { key: 'callout', type: 'callout', label: 'Callout', hint: '!!', also: 'note tip warning box', icon: Lightbulb },
  { key: 'code', type: 'code', label: 'Code', hint: '```', also: 'snippet program', icon: Code },
  { key: 'table', type: 'table', label: 'Table', hint: '', also: 'grid columns rows', icon: Table },
  { key: 'divider', type: 'divider', label: 'Divider', hint: '---', also: 'line rule separator', icon: Minus },
]

/** The ones offered at the end of a page. */
export const QUICK_KINDS = ['toggle', 'checklist', 'heading-2', 'bulleted_list', 'callout', 'table', 'code'].map((key) => BLOCK_KINDS.find((k) => k.key === key)!)

export const kindOf = (b: Block) => BLOCK_KINDS.find((k) => k.type === b.type && (k.type !== 'heading' || k.level === (b.properties.level ?? 1))) ?? BLOCK_KINDS[0]
export const isField = (b: Block) => b.type !== 'divider' && b.type !== 'table'


export const LANGUAGES: [string, string][] = [
  ['plain', 'Plain text'], ['typescript', 'TypeScript'], ['javascript', 'JavaScript'], ['python', 'Python'], ['sql', 'SQL'],
  ['html', 'HTML'], ['css', 'CSS'], ['json', 'JSON'], ['markdown', 'Markdown'], ['bash', 'Shell'],
]
