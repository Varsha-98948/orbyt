import { Suspense, lazy } from 'react'
import { closeDialog, useDialog } from '../state/ui'
import { DeadlineDialog, NewPageDialog, NewTaskDialog } from '../dialogs/CreateDialogs'

const Palette = lazy(() => import('../dialogs/Palette'))
const Assistant = lazy(() => import('../dialogs/Assistant'))
const HistoryDialog = lazy(() => import('../dialogs/HistoryDialog'))
const SidebarDialog = lazy(() => import('../dialogs/SidebarDialog'))
const RecipeDialog = lazy(() => import('../dialogs/RecipeDialog'))
const RunResultDialog = lazy(() => import('../dialogs/RunResult').then((m) => ({ default: m.RunResultDialog })))
const BlueprintDialog = lazy(() => import('../dialogs/BlueprintDialogs').then((m) => ({ default: m.BlueprintDialog })))
const ApplyBlueprintDialog = lazy(() => import('../dialogs/BlueprintDialogs').then((m) => ({ default: m.ApplyBlueprintDialog })))
const ShareBlueprintDialog = lazy(() => import('../dialogs/BlueprintDialogs').then((m) => ({ default: m.ShareBlueprintDialog })))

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
      {dialog.type === 'recipe' && <RecipeDialog {...props} recipeId={dialog.recipeId} template={dialog.template} />}
      {dialog.type === 'blueprint' && <BlueprintDialog {...props} blueprintId={dialog.blueprintId} />}
      {dialog.type === 'apply-blueprint' && <ApplyBlueprintDialog {...props} blueprintId={dialog.blueprintId} preset={dialog.preset} />}
      {dialog.type === 'run-result' && <RunResultDialog {...props} name={dialog.name} result={dialog.result} />}
      {dialog.type === 'share-blueprint' && <ShareBlueprintDialog {...props} blueprintId={dialog.blueprintId} />}
    </Suspense>
  )
}
