/** Where the desktop app is published. Only a published release counts: GitHub leaves drafts and pre-releases out of "latest". */
const REPO = 'Varsha-98948/orbyt';
const KEEP_MS = 10 * 60_000;
const TRY_AGAIN_MS = 60_000;

/**
 * @typedef {{ version: string, publishedAt: string, notes: string, page: string, windows: { url: string, name: string, size: number, sha256: string | null } }} DesktopRelease
 */

/** @returns {DesktopRelease | null} null when there is nothing to download for Windows */
export function readRelease(release, repo = REPO) {
  const version = /^v?(\d+\.\d+\.\d+)$/.exec(release?.tag_name ?? '')?.[1];
  if (!version || release.draft || release.prerelease) return null;
  const home = `https://github.com/${repo}/releases/`;
  const file = (release.assets ?? []).find((a) => a.state === 'uploaded' && /\.exe$/i.test(a.name) && String(a.browser_download_url).startsWith(`${home}download/`));
  if (!file) return null;
  return {
    version,
    publishedAt: release.published_at,
    notes: String(release.body ?? '').slice(0, 5000),
    page: `${home}tag/${encodeURIComponent(release.tag_name)}`,
    windows: { url: file.browser_download_url, name: file.name, size: file.size, sha256: /^sha256:([0-9a-f]{64})$/.exec(file.digest ?? '')?.[1] ?? null },
  };
}

/**
 * Looks up the newest desktop release. Uses GitHub's public address, so it needs no token.
 * @param {{ repo?: string, fetch?: typeof globalThis.fetch, now?: () => number, onProblem?: (err: unknown) => void }} [options]
 */
export function createReleases({ repo = REPO, fetch = globalThis.fetch, now = Date.now, onProblem = () => {} } = {}) {
  /** @type {{ release: DesktopRelease | null, known: boolean, until: number } | null} */
  let kept = null;
  /** @type {Promise<void> | null} */
  let asking = null;

  async function ask() {
    try {
      const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'orbyt-website' }, signal: AbortSignal.timeout(5000),
      });
      // 404 means that nothing has been published.
      if (!res.ok && res.status !== 404) throw new Error(`GitHub answered ${res.status}`);
      kept = { release: res.ok ? readRelease(await res.json(), repo) : null, known: true, until: now() + KEEP_MS };
    } catch (err) {
      onProblem(err);
      kept = { release: kept?.release ?? null, known: kept?.known ?? false, until: now() + TRY_AGAIN_MS };
    }
  }

  return async function latest() {
    if (!kept || kept.until <= now()) await (asking ??= ask().finally(() => (asking = null)));
    return { release: kept?.release ?? null, known: kept?.known ?? false };
  };
}
