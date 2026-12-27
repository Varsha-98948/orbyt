import { CopyPlus } from 'lucide-react'
import { useEffect, useLayoutEffect } from 'react'
import { wearTone } from '../lib/modes'
import { PageView } from '../editor/PageView'
import { api } from '../lib/api'
import { timeAgo } from '../lib/dates'
import { ApiError } from '../lib/http'
import { keepAfterSignIn } from '../lib/keep'
import { navigate } from '../lib/router'
import { Button } from '../ui/Button'
import { EmptyState, ErrorNotice, Skeleton } from '../ui/Feedback'
import { OrbytMark } from '../ui/Mode'
import { sunlight } from '../ui/sun'
import { useLoad } from '../ui/useLoad'
import './page.css'

/** What a private link opens: one page to read, with or without an account. */
export default function LinkedPageScreen({ token }: { token: string }) {
  const { data, error, reload } = useLoad(async (signal) => {
    try {
      return (await api.sharing.linked(token, signal)).page
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return null
      throw err
    }
  }, [token])
  useLayoutEffect(() => { wearTone('indigo') }, [])
  useEffect(() => { document.title = data ? `${data.title} · Orbyt` : 'Orbyt' }, [data])
  // Kept as soon as a workspace is open, which may be after signing in.
  const keep = () => { keepAfterSignIn(token); navigate('/') }
  return (
    <div className="linked" style={sunlight()}>
      <header className="linked-bar sky">
        <a className="brand" href="/"><OrbytMark /><span>Orbyt</span></a>
        {data && <Button variant="primary" icon={<CopyPlus aria-hidden />} onClick={keep}><span>Save a copy<span className="only-wide"> to my Orbyt</span></span></Button>}
      </header>
      <main className="lit">
        <article className="page">
          {error ? <ErrorNotice message={error} onRetry={reload} /> : data === null ? (
            <EmptyState title="This link doesn’t open anything" level="h1" actions={<a className="btn btn-secondary" href="/">Go to Orbyt</a>}>The person who shared it may have turned the link off, or the address is missing a part.</EmptyState>
          ) : !data ? <Skeleton lines={8} label="Loading page" /> : (
            <>
              <header className="page-head"><span className="page-emoji is-still" aria-hidden>{data.icon}</span><h1 className="page-title">{data.title}</h1><p className="muted">Changed {timeAgo(data.updated_at).replace(/^[JY]/, (c) => c.toLowerCase())}</p></header>
              <PageView blocks={data.blocks} />
            </>
          )}
        </article>
      </main>
    </div>
  )
}
