import { api } from '../lib/api'
import { errorMessage } from '../lib/http'
import type { Holidays } from '../lib/types'
import { createStore, useStore } from './feedback'

/** Holidays by country (or the time zone it follows from) and year. Kept while the app is open. */
type State = Record<string, { data?: Holidays; problem?: string; loading: boolean }>
const store = createStore<State>({})
export const clearHolidays = () => store.set({})

const keyOf = (from: string, year: number) => `${from}:${year}`

/** @param from A country code, or a time zone. */
export async function loadHolidays(from: string, year: number) {
  const key = keyOf(from, year)
  const now = store.get()[key]
  if (now?.loading || now?.data) return
  store.set((s) => ({ ...s, [key]: { loading: true } }))
  try {
    const data = await api.holidays(year, /^[A-Z]{2}$/.test(from) ? from : undefined)
    store.set((s) => ({ ...s, [key]: { data, loading: false } }))
  } catch (err) {
    store.set((s) => ({ ...s, [key]: { problem: errorMessage(err), loading: false } }))
  }
}

export const useHolidays = (from: string, year: number) => useStore(store)[keyOf(from, year)]
