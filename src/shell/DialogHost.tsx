import { Suspense, lazy } from 'react'
import WaitingDialog from '../offline/WaitingList'
import { closeDialog, useDialog } from '../state/ui'
import { DeadlineDialog, NewPageDialog, NewTaskDialog } from '../dialogs/CreateDialogs'

const Palette = lazy(() => import('../dialogs/Palette'))
const Assistant = lazy(() => import('../dialogs/Assistant'))
const HistoryDialog = lazy(() => import('../dialogs/HistoryDialog'))
const SidebarDialog = lazy(() => import('../dialogs/SidebarDialog'))
const ModeDialog = lazy(() => import('../dialogs/ModeDialog'))
const LookDialog = lazy(() => import('../dialogs/LookDialog'))
const HelpDialog = lazy(() => import('../help/HelpDialog'))
const ShareDialog = lazy(() => import('../dialogs/ShareDialog'))
const RenameDialog = lazy(() => import('../dialogs/RenameDialog'))
const RecipeDialog = lazy(() => import('../dialogs/RecipeDialog'))
const ConnectionDialog = lazy(() => import('../dialogs/ConnectionDialog'))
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
      {dialog.type === 'deadline' && <DeadlineDialog {...props} deadline={dialog.deadline} date={dialog.date} />}
      {dialog.type === 'history' && <HistoryDialog {...props} pageId={dialog.pageId} />}
      {dialog.type === 'sidebar' && <SidebarDialog {...props} />}
      {dialog.type === 'mode' && <ModeDialog {...props} mode={dialog.mode} focus={dialog.focus} />}
      {dialog.type === 'look' && <LookDialog {...props} part={dialog.part} />}
      {dialog.type === 'help' && <HelpDialog {...props} />}
      {dialog.type === 'waiting' && <WaitingDialog {...props} />}
      {dialog.type === 'share' && <ShareDialog {...props} thing={{ pageId: dialog.pageId }} />}
      {dialog.type === 'share-mode' && <ShareDialog {...props} thing={{ mode: dialog.mode }} />}
      {dialog.type === 'rename' && <RenameDialog {...props} pageId={dialog.pageId} />}
      {dialog.type === 'recipe' && <RecipeDialog {...props} recipeId={dialog.recipeId} template={dialog.template} trigger={dialog.trigger} />}
      {dialog.type === 'connection' && <ConnectionDialog {...props} kind={dialog.kind} connection={dialog.connection} />}
      {dialog.type === 'run-result' && <RunResultDialog {...props} name={dialog.name} result={dialog.result} />}
    </Suspense>
  )
}
