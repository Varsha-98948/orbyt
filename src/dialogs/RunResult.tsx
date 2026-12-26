import { ACTION_LABELS } from '../lib/recipes'
import { pagePath } from '../lib/router'
import { TOOLS, openTool } from '../lib/tools'
import type { StepResult } from '../lib/types'
import { openDialog, type RunOutcome } from '../state/ui'
import { toast } from '../state/feedback'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Link } from '../ui/Link'

/** Reports a run: briefly when it simply worked, step by step when there is something to see or do. */
export function openRunResult(name: string, result: RunOutcome) {
  const blocked = result.stepResults.filter((s) => s.result?.clientDispatch === 'open_external_tool' && !openTool(s.result.toolId ?? ''))
  const pages = result.stepResults.filter((s) => s.actionId === 'page:create')
  if (result.success && !blocked.length && !pages.length) return toast(`“${name}” finished`)
  openDialog({ type: 'run-result', name, result })
}

export function RunResultDialog({ onClose, name, result }: { onClose: () => void; name: string; result: RunOutcome }) {
  return (
    <Dialog
      lightDismiss title={result.success ? `“${name}” finished` : result.stopped ? `“${name}” didn’t run` : `“${name}” had a problem`}
      description={result.message} onClose={onClose} footer={<Button variant="primary" onClick={onClose} data-autofocus>Done</Button>}
    >
      <StepResults steps={result.stepResults} onFollow={onClose} />
    </Dialog>
  )
}

export function StepResults({ steps, onFollow }: { steps: StepResult[]; onFollow?: () => void }) {
  return (
    <ol className="steps">
      {steps.map((s) => {
        const tool = TOOLS.find((t) => t.id === s.result?.toolId)
        return (
          <li key={s.stepIndex} data-status={s.status}>
            <span className="step-dot" aria-hidden />
            <div>
              <span className="visually-hidden">{s.status === 'success' ? 'Done: ' : s.status === 'failed' ? 'Failed: ' : 'Skipped: '}</span>
              {s.error ?? s.result?.message ?? s.message ?? ACTION_LABELS[s.actionId]}
            </div>
            {s.status === 'success' && s.result?.pageId && <Link to={pagePath(s.result.pageId)} onClick={onFollow}>Open page</Link>}
            {tool && <a href={tool.url} target="_blank" rel="noopener noreferrer">{tool.label}</a>}
          </li>
        )
      })}
    </ol>
  )
}
