import { Code, Heading1, Heading2, Heading3, List, ListChecks, ListOrdered, Pilcrow, type LucideIcon } from 'lucide-react'
import type { Block, BlockType } from '../lib/types'

export interface BlockKind {
  key: string
  type: BlockType
  level?: 1 | 2 | 3
  label: string
  hint: string
  icon: LucideIcon
}

export const BLOCK_KINDS: BlockKind[] = [
  { key: 'paragraph', type: 'paragraph', label: 'Text', hint: '', icon: Pilcrow },
  { key: 'heading-1', type: 'heading', level: 1, label: 'Heading 1', hint: '#', icon: Heading1 },
  { key: 'heading-2', type: 'heading', level: 2, label: 'Heading 2', hint: '##', icon: Heading2 },
  { key: 'heading-3', type: 'heading', level: 3, label: 'Heading 3', hint: '###', icon: Heading3 },
  { key: 'checklist', type: 'checklist', label: 'Checklist', hint: '[]', icon: ListChecks },
  { key: 'bulleted_list', type: 'bulleted_list', label: 'Bulleted list', hint: '-', icon: List },
  { key: 'numbered_list', type: 'numbered_list', label: 'Numbered list', hint: '1.', icon: ListOrdered },
  { key: 'code', type: 'code', label: 'Code', hint: '```', icon: Code },
]

export const kindOf = (b: Block) => BLOCK_KINDS.find((k) => k.type === b.type && (k.type !== 'heading' || k.level === (b.properties.level ?? 1))) ?? BLOCK_KINDS[0]

export const LANGUAGES: [string, string][] = [
  ['plain', 'Plain text'], ['typescript', 'TypeScript'], ['javascript', 'JavaScript'], ['python', 'Python'], ['sql', 'SQL'],
  ['html', 'HTML'], ['css', 'CSS'], ['json', 'JSON'], ['markdown', 'Markdown'], ['bash', 'Shell'],
]
