import { useEffect } from 'react'
import { guardUnsavedText } from './editor/pageDocument'
import { installShortcuts } from './lib/commands'
import { navigate, useRoute } from './lib/router'
import LinkedPageScreen from './screens/LinkedPageScreen'
import { AuthScreen, ExpiredSessionDialog, ResetPasswordScreen } from './screens/AuthScreens'
import { ErrorBoundary } from './shell/ErrorBoundary'
import { Shell } from './shell/Shell'
import { StartError, StartSkeleton } from './shell/StartStates'
import { useStore } from './state/feedback'
import { checkSession, sessionStore } from './state/session'
import { loadWorkspace, useWorkspace } from './state/workspace'
import { ConfirmDialog, Toasts } from './ui/Feedback'

export default function App() {
  useEffect(() => {
    void checkSession()
    const stopGuarding = guardUnsavedText()
    const removeShortcuts = installShortcuts()
    return () => {
      stopGuarding()
      removeShortcuts()
    }
  }, [])
  return (
    <ErrorBoundary>
      <Content />
      <ConfirmDialog />
      <Toasts />
    </ErrorBoundary>
  )
}

function Content() {
  const session = useStore(sessionStore)
  const workspace = useWorkspace()
  const route = useRoute()

  if (route.name === 'reset-password') return <ResetPasswordScreen onDone={() => { navigate('/', { replace: true }); void checkSession() }} />
  if (route.name === 'linked-page') return <LinkedPageScreen token={route.token} />
  if (session.status === 'signed-out') return <AuthScreen />
  if (session.status === 'unavailable') return <StartError message="Orbyt can’t reach the sign-in service. Check your connection, then try again." onRetry={() => void checkSession()} />
  if (session.status === 'checking') return <StartSkeleton />
  return (
    <>
      {workspace.status === 'ready' ? <Shell />
        : workspace.status === 'error' && !session.expired ? <StartError message={workspace.error ?? ''} onRetry={() => void loadWorkspace()} canSignOut />
          : <StartSkeleton />}
      {session.expired && <ExpiredSessionDialog />}
    </>
  )
}
