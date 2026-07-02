import type {
  DbStats,
  DocumentInput,
  ForgetScope,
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
  | { type: 'UPDATE_ENGAGEMENT'; url: string; dwellMs: number; scrollFrac: number }
  | { type: 'PRUNE'; olderThanMs: number }
  | { type: 'STATS' }
  | { type: 'READING_STATS' }
  | { type: 'EXPORT' }
  | { type: 'FORGET'; scope: ForgetScope; value?: string }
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

/** DB request routed to the service worker (from UI) or offscreen doc. */
export interface DbRoutedMessage {
  target: Target
  kind?: 'DB'
  request: DbRequest
}

/** A page to index, sent by the content script to the service worker. The SW
 *  applies the incognito gate, then forwards it as an UPSERT_DOCUMENT. */
export interface IndexPageMessage {
  target: 'sw'
  kind: 'INDEX_PAGE'
  page: DocumentInput
}

/** Content script → SW badge status update (e.g. a sensitive page was skipped). */
export interface StatusMessage {
  target: 'sw'
  kind: 'STATUS'
  state: 'skipped-sensitive'
  reason?: string
}

export type RuntimeMessage = DbRoutedMessage | IndexPageMessage | StatusMessage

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
  const message: DbRoutedMessage = { target: 'sw', kind: 'DB', request }
  return (await chrome.runtime.sendMessage(message)) as DbResponse
}

/** Content-script helper: submit an extracted page for indexing. */
export async function sendIndexPage(page: DocumentInput): Promise<DbResponse> {
  const message: IndexPageMessage = { target: 'sw', kind: 'INDEX_PAGE', page }
  return (await chrome.runtime.sendMessage(message)) as DbResponse
}

/** Content-script helper: report accumulated dwell time + scroll depth. */
export async function sendEngagement(
  url: string,
  dwellMs: number,
  scrollFrac: number,
): Promise<void> {
  await sendDbRequest({ type: 'UPDATE_ENGAGEMENT', url, dwellMs, scrollFrac })
}

/** Content-script helper: tell the SW to reflect a status on the toolbar badge. */
export async function sendStatus(
  state: StatusMessage['state'],
  reason?: string,
): Promise<void> {
  await chrome.runtime.sendMessage({ target: 'sw', kind: 'STATUS', state, reason })
}
