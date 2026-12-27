/** Requests to Orbyt's own API: current sign-in token, one retry when it has expired, clear errors. */
import { noteReachable } from '../offline/connection'
import { apiUrl } from './platform'

export class ApiError extends Error {
  /** HTTP status, or 0 when the server could not be reached. */
  readonly status: number
  readonly code: string
  readonly data: Record<string, unknown>

  constructor(status: number, code: string, message: string, data: Record<string, unknown> = {}) {
    super(message)
    this.status = status
    this.code = code
    this.data = data
  }

  /** Whether the same request may work later without changes. */
  get temporary() {
    return this.status === 0 || this.status === 429 || this.status >= 500
  }
}

interface TokenSource {
  /** A valid token, or null when signed out. `force` skips any cached one. */
  getToken: (force: boolean) => Promise<string | null>
  onSessionExpired: () => void
}

let source: TokenSource = { getToken: async () => null, onSessionExpired: () => {} }
let lastToken: string | null = null

export function configureHttp(next: TokenSource) {
  source = next
  lastToken = null
}

export interface RequestOptions {
  method?: string
  body?: unknown
  signal?: AbortSignal
  /** Lets the request finish while the tab is closing. */
  keepalive?: boolean
  /** Marks a change that may be sent more than once but must happen once. */
  operation?: { id: string; again?: boolean; user: string }
  /** For what can be read without signing in. */
  anonymous?: boolean
}

/** Small changes finish even if the page is left right after them. Browsers cap the total at 64 KB. */
const KEEPALIVE_LIMIT = 4096

async function send(path: string, token: string | null, { method = 'GET', body, signal, keepalive, operation }: RequestOptions) {
  const json = body === undefined ? undefined : JSON.stringify(body)
  try {
    const res = await fetch(apiUrl(path), {
      method,
      signal,
      keepalive: keepalive || (json !== undefined && json.length < KEEPALIVE_LIMIT),
      headers: {
        ...(operation ? { 'X-Operation-Id': operation.id, ...(operation.again ? { 'X-Operation-Again': '1' } : {}) } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: json,
    })
    noteReachable(true)
    return res
  } catch (err) {
    if (signal?.aborted) throw err
    noteReachable(false)
    throw new ApiError(0, 'offline', 'Orbyt can’t be reached. Check your connection.')
  }
}

async function token(force: boolean) {
  try {
    lastToken = await source.getToken(force)
    return lastToken
  } catch {
    noteReachable(false)
    throw new ApiError(0, 'offline', 'Orbyt can’t be reached. Check your connection.')
  }
}

/** Whose token it is. Only read to compare; the server checks the signature. */
function subject(token: string): string | null {
  try {
    return (JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: string }).sub ?? null
  } catch {
    return null
  }
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (options.anonymous) return read<T>(await send(path, null, options))
  // A closing tab has no time to look up a token first.
  const current = options.keepalive && lastToken ? lastToken : await token(false)
  // Someone else may have signed in from another tab. What this person made must not end up in that account.
  const whose = current && options.operation?.user ? subject(current) : null
  if (whose && whose !== options.operation!.user) {
    source.onSessionExpired()
    throw new ApiError(401, 'other_account', 'Another account is signed in now. Sign in again to continue.')
  }
  let res = current ? await send(path, current, options) : null
  if (!res || res.status === 401) {
    const fresh = await token(true)
    res = fresh ? await send(path, fresh, options) : res
  }
  if (!res || res.status === 401) {
    source.onSessionExpired()
    throw new ApiError(401, 'session_expired', 'Your session has ended. Sign in again to continue.')
  }
  return read<T>(res)
}

async function read<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => null)) as (Record<string, unknown> & { ok?: boolean; code?: string; error?: string }) | null
  if (!res.ok || !data || data.ok === false) {
    throw new ApiError(res.ok ? 502 : res.status, data?.code ?? 'unexpected', data?.error ?? 'Something went wrong. Please try again.', data ?? {})
  }
  return data as T
}

export const errorMessage = (err: unknown) => (err instanceof ApiError ? err.message : 'Something went wrong. Please try again.')
