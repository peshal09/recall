import { useEffect, useState } from 'react'
import { sendDbRequest } from '../../shared/messages'
import type { SearchResult } from '../../shared/types'

export type SearchState = 'idle' | 'searching' | 'done' | 'error'

/** Debounced search-as-you-type against the DB worker. Empty query → idle. */
export function useSearch() {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult[]>([])
  const [state, setState] = useState<SearchState>('idle')
  const [error, setError] = useState('')

  useEffect(() => {
    const q = query.trim()
    if (!q) {
      setResults([])
      setState('idle')
      return
    }
    let cancelled = false
    setState('searching')
    const timer = setTimeout(async () => {
      const res = await sendDbRequest({ type: 'SEARCH', query: q })
      if (cancelled) return
      if (res.ok) {
        setResults(res.result as SearchResult[])
        setState('done')
      } else {
        setError(res.error)
        setState('error')
      }
    }, 180)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query])

  return { query, setQuery, results, state, error }
}
