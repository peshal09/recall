import type {
  DbStats,
  DocumentInput,
  SearchFilters,
  SearchResult,
  UpsertResult,
} from './types'

// ---------------------------------------------------------------------------
// The single request contract that flows: UI → service worker → offscreen →
// DB worker (and the response back). All SQL lives behind these messages; no
// context ever touches the database directly except the DB worker itself.
// ---------------------------------------------------------------------------

export type DbRequest =
  | { type: 'PING' }
  | { type: 'UPSERT_DOCUMENT'; doc: DocumentInput }
  | { type: 'SEARCH'; query: string; filters?: SearchFilters }
  | { type: 'PRUNE'; olderThanMs: number }
  | { type: 'STATS' }
  | { type: 'WIPE' }

export type DbResult =
  | { type: 'PING'; value: 'pong' }
  | { type: 'UPSERT_DOCUMENT'; value: UpsertResult }
  | { type: 'SEARCH'; value: SearchResult[] }
  | { type: 'PRUNE'; value: { cutoff: number } }
  | { type: 'STATS'; value: DbStats }
  | { type: 'WIPE'; value: { ok: true } }

export type DbResponse =
  | { ok: true; result: unknown }
  | { ok: false; error: string }

/** Message routing target. The service worker and offscreen doc both listen on
 *  chrome.runtime; this discriminator keeps them from stealing each other's
 *  messages. */
export type Target = 'sw' | 'offscreen'

export interface RuntimeMessage {
  target: Target
  request: DbRequest
}

/** offscreen ↔ dedicated worker envelope (correlated by id). */
export interface WorkerRequest {
  id: number
  request: DbRequest
}
export interface WorkerResponse {
  id: number
  response: DbResponse
}

/** UI helper: fire a DB request at the service worker and await the response. */
export async function sendDbRequest(request: DbRequest): Promise<DbResponse> {
  const message: RuntimeMessage = { target: 'sw', request }
  return (await chrome.runtime.sendMessage(message)) as DbResponse
}
