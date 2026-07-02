import { useEffect, useMemo, useState } from 'react'
import { sendDbRequest } from '../../shared/messages'
import { parseQuery, type QueryFilters } from '../../shared/parse-query'
import type { SearchResult } from '../../shared/types'

export type SearchState = 'idle' | 'searching' | 'done' | 'error'

/** Debounced search-as-you-type. Parses site:/date filters out of the query and
 *  supports a recency-sort toggle. */
export function useSearch() {
  const [query, setQuery] = useState('')
  const [recency, setRecency] = useState(false)
  const [results, setResults] = useState<SearchResult[]>([])
  const [state, setState] = useState<SearchState>('idle')
  const [error, setError] = useState('')

  const parsed = useMemo(() => parseQuery(query), [query])

  useEffect(() => {
    const text = parsed.text.trim()
    if (!text) {
      setResults([])
      setState('idle')
      return
    }
    let cancelled = false
    setState('searching')
    const filters: QueryFilters & { sortByRecency?: boolean } = {
      ...parsed.filters,
      sortByRecency: recency,
    }
    const timer = setTimeout(async () => {
      const res = await sendDbRequest({ type: 'SEARCH', query: text, filters })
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
  }, [parsed, recency])

  return {
    query,
    setQuery,
    recency,
    setRecency,
    results,
    state,
    error,
    filters: parsed.filters,
  }
}
