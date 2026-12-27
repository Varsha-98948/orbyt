import { Download, ExternalLink } from 'lucide-react'
import { useEffect, useLayoutEffect } from 'react'
import { api } from '../lib/api'
import { wearTone } from '../lib/modes'
import { appVersion, isDesktop } from '../lib/platform'
import { EmptyState, ErrorNotice, Skeleton } from '../ui/Feedback'
import { Link } from '../ui/Link'
import { OrbytMark } from '../ui/Mode'
import { sunlight } from '../ui/sun'
import { useLoad } from '../ui/useLoad'
import './page.css'
import './download.css'

const megabytes = (bytes: number) => `${(bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0)} MB`

/** The desktop app, with a button only while there is a published installer behind it. */
export default function DownloadScreen() {
  const { data, error, reload } = useLoad((signal) => api.download(signal), [])
  useLayoutEffect(() => { wearTone('indigo') }, [])
  useEffect(() => { document.title = 'Orbyt for Windows' }, [])
  const release = data?.release
  return (
    <div className="linked" style={sunlight()}>
      <header className="linked-bar sky">
        <Link className="brand" to="/"><OrbytMark /><span>Orbyt</span></Link>
        <Link className="btn btn-secondary" to="/">{isDesktop ? 'Back to Orbyt' : 'Use it in your browser'}</Link>
      </header>
      <main className="lit">
        <article className="download">
          <h1>Orbyt for Windows</h1>
          <p className="download-lead">The same workspace in a window of its own. It opens straight from your taskbar, and without a connection you can still write: your changes are kept on the computer and sent when you’re back online.</p>
          {isDesktop && <p className="muted">You’re using version {appVersion}.</p>}

          {error ? <ErrorNotice message={error} onRetry={reload} /> : !data ? <Skeleton lines={2} label="Looking for the newest version" /> : release ? (
            <div className="download-get">
              <a className="btn btn-primary" href={release.windows.url}><Download aria-hidden />Download for Windows</a>
              <p className="muted">Version {release.version}, {new Date(release.publishedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}, {megabytes(release.windows.size)}. For Windows 10 and 11.</p>
            </div>
          ) : (
            <EmptyState title={data.known ? 'Desktop app coming soon' : 'The download can’t be checked right now'} actions={!isDesktop && <Link className="btn btn-primary" to="/">Use Orbyt in your browser</Link>}>
              {data.known ? 'There’s no installer to download yet. Everything works in your browser until then.' : 'GitHub, where the installer is kept, isn’t answering. Try again in a minute.'}
            </EmptyState>
          )}

          {release && (
            <>
              <section>
                <h2>Install it</h2>
                <ol>
                  <li>Open <b>{release.windows.name}</b> from your downloads.</li>
                  <li>Windows may say that it protected your PC, because the installer isn’t signed with a paid certificate. Choose <b>More info</b>, then <b>Run anyway</b>.</li>
                  <li>If there’s no <b>Run anyway</b>, Smart App Control is on, and it doesn’t allow unsigned apps. Leave it on, and use Orbyt in your browser.</li>
                  <li>Follow the steps, open Orbyt and sign in with your usual account.</li>
                </ol>
                {release.windows.sha256 && (
                  <details><summary>Check that the file is genuine</summary>
                    <p>In PowerShell, run <code>Get-FileHash</code> on the file. It must show:</p>
                    <code className="download-hash">{release.windows.sha256}</code>
                  </details>
                )}
              </section>
              <section>
                <h2>What’s new in {release.version}</h2>
                <Notes text={release.notes} />
                <p><a href={release.page} target="_blank" rel="noopener noreferrer">All files on GitHub<ExternalLink aria-hidden /></a></p>
              </section>
            </>
          )}
        </article>
      </main>
    </div>
  )
}

/** Release notes as plain lines and lists. Whatever else is in them stays text. */
function Notes({ text }: { text: string }) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (!lines.length) return <p className="muted">No notes for this version.</p>
  const groups: { list: boolean; lines: string[] }[] = []
  for (const line of lines) {
    const list = /^[-*] /.test(line)
    const clean = line.replace(/^([-*]|#+) /, '').replace(/\*\*|`/g, '')
    if (list && groups.at(-1)?.list) groups.at(-1)!.lines.push(clean)
    else groups.push({ list, lines: [clean] })
  }
  return <>{groups.map((g, i) => (g.list ? <ul key={i}>{g.lines.map((l, j) => <li key={j}>{l}</li>)}</ul> : <p key={i}>{g.lines[0]}</p>))}</>
}
