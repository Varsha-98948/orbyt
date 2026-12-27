import { describe, expect, it } from 'vitest';
import { createReleases, readRelease } from '../../server/services/releases.js';

const REPO = 'someone/orbyt';
const asset = (name, extra = {}) => ({ name, state: 'uploaded', size: 5_000_000, digest: `sha256:${'a'.repeat(64)}`, browser_download_url: `https://github.com/${REPO}/releases/download/v1.2.0/${name}`, ...extra });
const release = (extra = {}) => ({ tag_name: 'v1.2.0', draft: false, prerelease: false, published_at: '2027-01-05T10:00:00Z', body: '- Faster', assets: [asset('SHA256SUMS.txt'), asset('Orbyt_1.2.0_x64-setup.exe')], ...extra });

describe('the desktop release', () => {
  it('offers the Windows installer of a published release', () => {
    expect(readRelease(release(), REPO)).toEqual({
      version: '1.2.0', publishedAt: '2027-01-05T10:00:00Z', notes: '- Faster', page: `https://github.com/${REPO}/releases/tag/v1.2.0`,
      windows: { url: `https://github.com/${REPO}/releases/download/v1.2.0/Orbyt_1.2.0_x64-setup.exe`, name: 'Orbyt_1.2.0_x64-setup.exe', size: 5_000_000, sha256: 'a'.repeat(64) },
    });
  });

  it('offers nothing for a draft, a pre-release, a half-finished upload or a file from elsewhere', () => {
    const setup = 'Orbyt_1.2.0_x64-setup.exe';
    for (const changes of [
      { draft: true }, { prerelease: true }, { tag_name: 'nightly' }, { assets: [] }, { assets: [asset('Orbyt.dmg')] },
      { assets: [asset(setup, { state: 'starter' })] }, { assets: [asset(setup, { browser_download_url: `https://evil.example/${setup}` })] },
    ]) expect(readRelease(release(changes), REPO)).toBeNull();
  });

  it('tells "nothing published" from "could not ask", and keeps the last answer', async () => {
    let answer = () => new Response('{}', { status: 404 });
    let time = 0;
    let asked = 0;
    const latest = createReleases({ repo: REPO, now: () => time, fetch: async () => { asked++; return answer(); } });
    expect(await latest()).toEqual({ release: null, known: true });
    await Promise.all([latest(), latest()]);
    expect(asked).toBe(1);
    answer = () => Response.json(release());
    time += 11 * 60_000;
    expect((await latest()).release?.version).toBe('1.2.0');
    answer = () => { throw new Error('offline'); };
    time += 11 * 60_000;
    expect((await latest()).release?.version).toBe('1.2.0');
    expect(await createReleases({ repo: REPO, fetch: async () => new Response('', { status: 403 }) })()).toEqual({ release: null, known: false });
  });
});
