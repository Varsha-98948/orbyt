import { Suspense, lazy } from 'react'
import { closeDialog, useDialog } from '../state/ui'
import { DeadlineDialog, NewPageDialog, NewTaskDialog } from '../dialogs/CreateDialogs'

const Palette = lazy(() => import('../dialogs/Palette'))
const Assistant = lazy(() => import('../dialogs/Assistant'))
const HistoryDialog = lazy(() => import('../dialogs/HistoryDialog'))
const SidebarDialog = lazy(() => import('../dialogs/SidebarDialog'))
const ModeDialog = lazy(() => import('../dialogs/ModeDialog'))
const LookDialog = lazy(() => import('../dialogs/LookDialog'))
const ShareDialog = lazy(() => import('../dialogs/ShareDialog'))
const RecipeDialog = lazy(() => import('../dialogs/RecipeDialog'))
const RunResultDialog = lazy(() => import('../dialogs/RunResult').then((m) => ({ default: m.RunResultDialog })))

/** Shows the one open dialog. */
export function DialogHost() {
  const dialog = useDialog()
  if (!dialog) return null
  const props = { onClose: closeDialog }
  return (
    <Suspense fallback={null}>
      {dialog.type === 'palette' && <Palette {...props} initialQuery={dialog.query} />}
      {dialog.type === 'assistant' && <Assistant {...props} prompt={dialog.prompt} listen={dialog.listen} />}
      {dialog.type === 'new-page' && <NewPageDialog {...props} parentId={dialog.parentId} />}
      {dialog.type === 'new-task' && <NewTaskDialog {...props} pageId={dialog.pageId} />}
      {dialog.type === 'deadline' && <DeadlineDialog {...props} deadline={dialog.deadline} />}
      {dialog.type === 'history' && <HistoryDialog {...props} pageId={dialog.pageId} />}
      {dialog.type === 'sidebar' && <SidebarDialog {...props} />}
      {dialog.type === 'mode' && <ModeDialog {...props} mode={dialog.mode} />}
      {dialog.type === 'look' && <LookDialog {...props} />}
      {dialog.type === 'share' && <ShareDialog {...props} pageId={dialog.pageId} />}
      {dialog.type === 'recipe' && <RecipeDialog {...props} recipeId={dialog.recipeId} template={dialog.template} />}
      {dialog.type === 'run-result' && <RunResultDialog {...props} name={dialog.name} result={dialog.result} />}
    </Suspense>
  )
}
