import { useCallback, useEffect, useState } from 'react'
import { errorMessage } from '../lib/http'

/** Loads something when a screen opens. An answer that arrives after the screen has moved on is ignored. */
export function useLoad<T>(load: (signal: AbortSignal) => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true })
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setState((s) => ({ ...s, loading: true, error: undefined }))
    load(controller.signal).then(
      (data) => { if (!controller.signal.aborted) setState({ data, loading: false }) },
      (err) => { if (!controller.signal.aborted) setState((s) => ({ ...s, error: errorMessage(err), loading: false })) }
    )
    return () => controller.abort()
  }, [...deps, turn]) // eslint-disable-line react-hooks/exhaustive-deps
  const reload = useCallback(() => setTurn((t) => t + 1), [])
  const setData = useCallback((change: (data: T) => T) => setState((s) => (s.data === undefined ? s : { ...s, data: change(s.data) })), [])
  return { ...state, reload, setData }
}
