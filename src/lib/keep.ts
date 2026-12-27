import { api } from './api'
import { errorMessage } from './http'
import { toast, toastError } from '../state/feedback'
import { actions, workspaceStore } from '../state/workspace'
import type { Block } from './types'

/** Saves a page someone shared as a page of your own. */
export async function keepCopy(page: { title: string; icon: string; blocks: Omit<Block, 'id'>[] }) {
  await actions.createPage({
    title: page.title, icon: page.icon, mode: workspaceStore.get().settings.active_mode,
    initialBlocks: page.blocks.map(({ type, content, properties }) => ({ type, content, properties })),
  })
  toast(`“${page.title}” is now one of your pages`)
}

const KEY = 'orbyt:keep'
/** Remembers what was asked for before signing in. */
export const keepAfterSignIn = (token: string) => {
  try { sessionStorage.setItem(KEY, token) } catch { /* It can be asked for again after signing in. */ }
}
export async function keepWhatWasAsked() {
  let token: string | null = null
  try {
    token = sessionStorage.getItem(KEY)
    sessionStorage.removeItem(KEY)
  } catch { /* Nothing was remembered. */ }
  if (!token) return
  try {
    await keepCopy((await api.sharing.linked(token)).page)
  } catch (err) {
    toastError(errorMessage(err))
  }
}
