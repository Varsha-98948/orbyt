import { documents } from '../editor/pageDocument'
import { authClient, getAccessToken } from '../lib/auth'
import { configureHttp } from '../lib/http'
import { navigate } from '../lib/router'
import { confirm, createStore, toastError } from './feedback'
import { closePad } from '../study/pad'
import { closeDialog } from './ui'
import { clearWorkspace, loadWorkspace } from './workspace'

export type SessionStatus = 'checking' | 'signed-out' | 'signed-in' | 'unavailable'

export const sessionStore = createStore<{ status: SessionStatus; expired: boolean }>({ status: 'checking', expired: false })

configureHttp({
  getToken: getAccessToken,
  onSessionExpired: () => {
    const s = sessionStore.get()
    // Keep the screen, and any unsaved text, while asking for the password again.
    if (s.status === 'signed-in' && !s.expired) sessionStore.set({ ...s, expired: true })
  },
})

export async function checkSession() {
  sessionStore.set({ status: 'checking', expired: false })
  try {
    if (await getAccessToken()) await enterWorkspace()
    else sessionStore.set({ status: 'signed-out', expired: false })
  } catch {
    sessionStore.set({ status: 'unavailable', expired: false })
  }
}

/** Called once signed in, either for the first time or after a session ended. */
export async function enterWorkspace() {
  const resuming = sessionStore.get().expired
  sessionStore.set({ status: 'signed-in', expired: false })
  if (resuming) await documents.retryAll()
  await loadWorkspace()
}

export async function signOut() {
  await documents.flushAll()
  if (documents.hasUnsaved) {
    const leave = await confirm({
      title: 'Some text isn’t saved yet',
      body: 'Orbyt couldn’t save your latest changes. They stay in this browser and are saved the next time you open the page here.',
      action: 'Sign out anyway',
    })
    if (!leave) return
  }
  const { error } = await authClient.signOut().catch(() => ({ error: true }))
  if (error) return toastError('Couldn’t sign out. Check your connection and try again.')
  leaveWorkspace()
}

/** Removes the user's data from memory. */
export function leaveWorkspace() {
  sessionStore.set({ status: 'signed-out', expired: false })
  closeDialog()
  closePad()
  clearWorkspace()
  navigate('/')
}
