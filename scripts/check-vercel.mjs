// Runs before the build on Vercel. vercel.json has to be plain text, so the sign-in address stands in it as well as in
// the settings. If the two differ, browsers block sign-in without saying why, so the build stops here instead.
import { readFileSync } from 'node:fs';

const { headers } = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const policy = headers[0].headers.find((h) => h.key === 'Content-Security-Policy').value;
const allowed = /connect-src 'self' (\S+);/.exec(policy)?.[1];
const address = (process.env.VITE_NEON_AUTH_URL ?? '').trim();

if (!/^https:\/\/./.test(address)) {
  console.error('Set VITE_NEON_AUTH_URL in the Vercel project before deploying. See docs/DEPLOYMENT.md.');
  process.exit(1);
} else if (new URL(address).origin !== allowed) {
  console.error(`VITE_NEON_AUTH_URL is at ${new URL(address).origin}, but vercel.json allows sign-in at ${allowed}. Make them the same.`);
  process.exit(1);
}
