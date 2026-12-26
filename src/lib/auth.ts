import { createAuthClient } from '@neondatabase/auth'
import { BetterAuthReactAdapter } from '@neondatabase/auth/react/adapters'

const authUrl =
  import.meta.env.VITE_NEON_AUTH_URL

if (!authUrl) {
  throw new Error('VITE_NEON_AUTH_URL must be set when building Orbyt.')
}

export const authClient = createAuthClient(authUrl, {
  adapter: BetterAuthReactAdapter(),
})

/** Raised when the sign-in service cannot be reached, as opposed to saying "signed out". */
export class AuthUnavailableError extends Error {}

/**
 * The current signed token, or null when signed out. The client caches it until shortly before it
 * expires, so calling this for every request is cheap. `force` asks the server again.
 */
export async function getAccessToken(force = false): Promise<string | null> {
  let result
  try {
    result = await authClient.getSession(force ? { fetchOptions: { headers: { 'X-Force-Fetch': 'true' } } } : undefined)
  } catch (err) {
    if ((err as AuthProblem).status === 401) return null
    throw new AuthUnavailableError()
  }
  if (result.error && result.error.status !== 401) throw new AuthUnavailableError()
  return result.data?.session?.token ?? null
}

export interface AuthProblem { code?: string; message?: string; status?: number }

/**
 * Plain wording for the errors people actually meet. The client library replaces most of the
 * server's codes with its own and passes the rest on only as a message, so all three are read.
 */
export function authErrorMessage(error: AuthProblem | null | undefined, { invalid = 'That email and password don’t match.' } = {}): string {
  const status = error?.status
  if (!status) return 'Orbyt can’t be reached. Check your connection.'
  const message = error.message?.toLowerCase() ?? ''
  if (message.includes('otp expired')) return 'That code has expired. Send a new one.'
  if (message.includes('invalid otp')) return 'That code isn’t right.'
  if (message.includes('too many attempts')) return 'Too many attempts. Send a new code.'
  if (message.includes('already exists')) return 'An account with this email already exists. Sign in instead.'
  switch (error.code) {
    case 'invalid_credentials':
      return invalid
    case 'user_already_exists':
    case 'email_exists':
      return 'An account with this email already exists. Sign in instead.'
    case 'weak_password':
      return 'Use a password of 8 to 128 characters.'
    case 'bad_jwt':
      return 'This link has expired or was already used. Request a new one.'
    case 'session_expired':
    case 'session_not_found':
      return 'Your session has ended. Sign in again to continue.'
    case 'email_address_invalid':
      return 'Enter a valid email address.'
    case 'email_not_confirmed':
      return 'Confirm your email address first.'
  }
  if (status === 429) return 'Too many attempts. Wait a minute and try again.'
  return 'That didn’t work. Please try again.'
}
