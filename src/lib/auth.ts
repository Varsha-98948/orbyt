import { createAuthClient } from '@neondatabase/auth'
import { BetterAuthReactAdapter } from '@neondatabase/auth/react/adapters'

const authUrl =
  import.meta.env.VITE_NEON_AUTH_URL ||
  'https://ep-delicate-surf-azv2r6hc.neonauth.c-3.ap-southeast-1.aws.neon.tech/neondb/auth'

export const authClient = createAuthClient(authUrl, {
  adapter: BetterAuthReactAdapter(),
})
