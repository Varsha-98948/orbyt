import { useCallback, useRef, useState } from 'react'
import { errorMessage } from '../lib/http'

/** Runs one request at a time and keeps its error, for forms. Resolves to false when it failed. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const running = useRef(false)
  const run = useCallback(async (work: () => Promise<unknown>) => {
    if (running.current) return false
    running.current = true
    setBusy(true)
    setError(null)
    try {
      await work()
      return true
    } catch (err) {
      setError(errorMessage(err))
      return false
    } finally {
      running.current = false
      setBusy(false)
    }
  }, [])
  return { busy, error, setError, run }
}

