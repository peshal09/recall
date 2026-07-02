// Core domain types shared across content script, service worker, offscreen doc,
// DB worker, and the React UI.

/** What a caller provides to index a page. Hashes/domain/wordCount are derived
 *  in the DB worker if not supplied. */
export interface DocumentInput {
  url: string
  title: string
  body: string
  visitedAt?: number // epoch ms; defaults to now in the worker
  wordCount?: number
  source?: 'visit' | 'bookmark' | 'history'
  redactEmails?: boolean // also scrub emails at the worker write choke point
}

/** Optional query refinements parsed from the UI (site:, date range, recency). */
export interface SearchFilters {
  site?: string
  since?: number // epoch ms inclusive
  until?: number // epoch ms inclusive
  sortByRecency?: boolean
}

/** One ranked search hit returned to the UI. */
export interface SearchResult {
  id: number
  url: string
  title: string
  domain: string
  visitedAt: number
  snippet: string
  score: number // bm25(): lower is a better match
  lastScrollFrac: number // for "resume where you left off"
}

export interface ReadingStats {
  total: number
  thisWeek: number
  totalDwellMs: number
  topDomains: Array<{ domain: string; count: number }>
}

export type ForgetScope = 'last15' | 'today' | 'site' | 'page'

export interface UpsertResult {
  status: 'inserted' | 'updated' | 'skipped'
  id: number
}

export interface DbStats {
  docs: number
  bytes: number // total length of stored body text
  usage?: number // actual origin storage used (OPFS), from StorageManager
  quota?: number
}
