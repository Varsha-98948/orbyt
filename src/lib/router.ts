import { siteUrl } from './platform'
import { createStore, useStore } from '../state/feedback'

export type Route =
  | { name: 'home' }
  | { name: 'pages'; view: 'list' | 'map' | 'trash' }
  | { name: 'page'; id: string }
  | { name: 'shared' }
  | { name: 'automations'; view: 'recipes' | 'history' | 'connections' }
  | { name: 'insights' }
  | { name: 'settings' }
  | { name: 'download' }
  | { name: 'reset-password' }
  | { name: 'linked-page'; token: string }
  | { name: 'not-found' }

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function parseRoute(pathname: string): Route {
  const [first = '', second, extra] = pathname.split('/').filter(Boolean)
  if (extra) return { name: 'not-found' }
  if (!first) return { name: 'home' }
  if (first === 'pages') {
    if (!second) return { name: 'pages', view: 'list' }
    if (second === 'map' || second === 'trash') return { name: 'pages', view: second }
    return UUID.test(second) ? { name: 'page', id: second } : { name: 'not-found' }
  }
  if (first === 'automations' && (!second || second === 'history' || second === 'connections')) return { name: 'automations', view: second === 'history' || second === 'connections' ? second : 'recipes' }
  if (first === 's' && second) return { name: 'linked-page', token: second }
  if (!second && (first === 'shared' || first === 'insights' || first === 'settings' || first === 'download' || first === 'reset-password')) return { name: first }
  return { name: 'not-found' }
}

const pathStore = createStore(window.location.pathname)
window.addEventListener('popstate', () => pathStore.set(window.location.pathname))

export function navigate(path: string, { replace = false } = {}) {
  if (path === window.location.pathname && !window.location.search) return
  window.history[replace ? 'replaceState' : 'pushState'](null, '', path)
  pathStore.set(window.location.pathname)
}

export const pagePath = (id: string) => `/pages/${id}`
export const linkFor = (token: string) => `${siteUrl}/s/${token}`
/** Where other websites start a recipe. */
export const hookAddress = (token: string) => `${siteUrl}/api/hooks/${token}`
export const currentRoute = () => parseRoute(pathStore.get())
export const usePath = () => useStore(pathStore)
export const useRoute = (): Route => parseRoute(usePath())
