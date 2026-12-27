# Orbyt for the desktop

A [Tauri 2](https://v2.tauri.app) window around the same interface as the website. The interface is packed into the app, so it opens without a connection; the data stays in the cloud and is read through the website's API.

## Build it

You need Node 24, [Rust](https://rustup.rs) and, on Windows, the Visual Studio C++ build tools.

```sh
npm run desktop:dev       # a window on top of the local development server
npm run desktop:test      # tests of the Rust part
npm run desktop:build     # installers, in src-tauri/target/release/bundle
```

A build has to know two public addresses. Put them in the environment or in `.env.desktop.local`:

```sh
VITE_SITE_URL=https://<site>
VITE_NEON_AUTH_URL=https://<host>.neonauth.<region>.aws.neon.tech/neondb/auth
```

**Smart App Control.** On a Windows computer where it is on, neither `cargo` nor an unsigned installer can run: both are new, unsigned programs. Let GitHub build the app, and try the installer on another computer or a virtual machine.

## Release it

1. Set the new version in `package.json` (then `npm install`, for the lock file) and `src-tauri/Cargo.toml`. `node scripts/check-release.mjs` compares them.
2. Write `docs/releases/v<version>.md`. It becomes the release notes, and is shown on `/download`.
3. Commit, then `git tag v<version>` and `git push origin v<version>`.
4. [The workflow](../.github/workflows/release.yml) checks, tests and builds, and leaves a **draft** release with the installers and their checksums.
5. Install the draft's `.exe` on a real computer. Then press **Publish release** on GitHub.

Only then does `/download` offer it, within about ten minutes. The page asks GitHub's public address for the newest published release and links to the `.exe` in it. Drafts and pre-releases are never offered.

One-time settings, in the repository on GitHub:

| Settings → Secrets and variables → Actions | |
| --- | --- |
| Variable `ORBYT_SITE_URL` | `https://<site>` |
| Variable `VITE_NEON_AUTH_URL` | The Neon Auth address of the production branch |
| Secret `CRON_SECRET` | Only with Vercel. See [deployment](DEPLOYMENT.md) |

And in Neon Auth, once: `neon neon-auth domain add https://tauri.localhost`. Without it, signing in from the app answers "Invalid origin".

## Which systems

| | |
| --- | --- |
| Windows 10 and 11 | Supported |
| macOS, Linux | The workflow builds them when started by hand, but **signing in does not work**: their address is `tauri://localhost`, and Neon Auth only accepts http and https addresses (tried on 27 December 2026) |

The installer is not signed. Windows shows a warning that can be passed with *More info → Run anyway*. With Smart App Control on, there is no such way past it. Signing costs money; publishing through the Microsoft Store is the usual way without a certificate of one's own.

## What the app may do

- Five commands, listed in [main.json](../src-tauri/capabilities/main.json): keep, read and remove unsent changes, and remember who was last signed in. No files, no shell, no network access of its own.
- Its content policy names the website and Neon Auth, and nothing else. [desktop.mjs](../scripts/desktop.mjs) fills it in for each build.
- Links open in the person's own browser. The window itself never leaves Orbyt.
- The unsent changes are in `outbox.db`, in the app's own data folder. The file is not encrypted: whoever can use the Windows account can read it, like drafts in a browser.
