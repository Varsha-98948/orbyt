import { afterEach, expect, it, vi } from 'vitest'
import { configureHttp, request } from '../../src/lib/http'

const respond = (status: number, body: object = {}) => new Response(JSON.stringify({ ok: status < 400, ...body }), { status })
afterEach(() => vi.unstubAllGlobals())

it('gets a new token once when the old one has expired', async () => {
  const tokens: string[] = []
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    const t = (init.headers as Record<string, string>).Authorization
    tokens.push(t)
    return t.endsWith('new') ? respond(200, { value: 1 }) : respond(401)
  })
  const expired = vi.fn()
  configureHttp({ getToken: async (force) => (force ? 'new' : 'old'), onSessionExpired: expired })
  expect(await request('/x')).toMatchObject({ value: 1 })
  expect(tokens).toEqual(['Bearer old', 'Bearer new'])
  expect(expired).not.toHaveBeenCalled()
})

it('reports an ended session, and never sends a request without a token', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const expired = vi.fn()
  configureHttp({ getToken: async () => null, onSessionExpired: expired })
  await expect(request('/x')).rejects.toMatchObject({ status: 401 })
  expect(expired).toHaveBeenCalledOnce()
  expect(fetch).not.toHaveBeenCalled()
})

it('tells "offline" and "server error" apart from "signed out"', async () => {
  const expired = vi.fn()
  configureHttp({ getToken: async () => 't', onSessionExpired: expired })
  vi.stubGlobal('fetch', async () => { throw new TypeError('x') })
  await expect(request('/x')).rejects.toMatchObject({ status: 0, temporary: true })
  vi.stubGlobal('fetch', async () => new Response('<html>', { status: 502 }))
  await expect(request('/x')).rejects.toMatchObject({ status: 502, temporary: true })
  configureHttp({ getToken: async () => { throw new Error('auth down') }, onSessionExpired: expired })
  await expect(request('/x')).rejects.toMatchObject({ status: 0 })
  expect(expired).not.toHaveBeenCalled()
})
