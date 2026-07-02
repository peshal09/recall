// The ONLY place SQLite is touched. Runs as a dedicated module worker spawned by
// the offscreen document. Uses @sqlite.org/sqlite-wasm with the OPFS SAHPool VFS
// (durable, no COOP/COEP headers needed). Never import or run this in the SW.

import sqlite3InitModule from '@sqlite.org/sqlite-wasm'
import { SCHEMA } from './schema'
import { countWords, domainOf, normalizeUrl, sha256Hex } from '../shared/url'
import type { DbRequest, DbResponse, WorkerRequest } from '../shared/messages'
import type {
  DbStats,
  DocumentInput,
  SearchFilters,
  SearchResult,
  UpsertResult,
} from '../shared/types'

// oo1 DB handle — typed loosely to avoid pulling the full sqlite-wasm types.
type OoDb = {
  exec(arg: string | { sql: string; bind?: unknown }): unknown
  selectObject(sql: string, bind?: unknown): Record<string, unknown> | undefined
  selectObjects(sql: string, bind?: unknown): Array<Record<string, unknown>>
  selectValue(sql: string, bind?: unknown): unknown
}

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null
  postMessage(msg: unknown): void
}

let db: OoDb
let initPromise: Promise<void> | null = null

async function ensureReady(): Promise<void> {
  if (!initPromise) initPromise = init()
  await initPromise
}

async function init(): Promise<void> {
  const init = sqlite3InitModule as (cfg?: unknown) => Promise<unknown>
  const sqlite3 = await init({
    print: (...a: unknown[]) => console.log('[sqlite]', ...a),
    printErr: (...a: unknown[]) => console.error('[sqlite]', ...a),
  })
  // Durable OPFS-backed storage via the Storage Access Handle Pool VFS.
  const poolUtil = await (sqlite3 as any).installOpfsSAHPoolVfs({
    name: 'recall-opfs',
    initialCapacity: 8,
  })
  db = new poolUtil.OpfsSAHPoolDb('/recall.sqlite3') as OoDb
  db.exec(SCHEMA)
  console.log('[recall] DB ready (OPFS SAHPool)')
}

async function upsert(doc: DocumentInput): Promise<UpsertResult> {
  const body = doc.body ?? ''
  const [urlHash, contentHash] = await Promise.all([
    sha256Hex(normalizeUrl(doc.url)),
    sha256Hex(body),
  ])
  const domain = domainOf(doc.url)
  const title = doc.title ?? ''
  const visitedAt = doc.visitedAt ?? Date.now()
  const wordCount = doc.wordCount ?? countWords(body)

  const existing = db.selectObject(
    'SELECT id, content_hash FROM documents WHERE url_hash = $h',
    { $h: urlHash },
  )

  if (existing) {
    const id = Number(existing.id)
    if (existing.content_hash === contentHash) {
      // Same content — just record the revisit.
      db.exec({
        sql: 'UPDATE documents SET visited_at=$v, revisit_count=revisit_count+1 WHERE id=$id',
        bind: { $v: visitedAt, $id: id },
      })
      return { status: 'skipped', id }
    }
    // Content changed — re-index.
    db.exec({
      sql: `UPDATE documents
              SET title=$t, domain=$d, visited_at=$v, content_hash=$c,
                  word_count=$w, body=$b, revisit_count=revisit_count+1
            WHERE id=$id`,
      bind: {
        $t: title, $d: domain, $v: visitedAt, $c: contentHash,
        $w: wordCount, $b: body, $id: id,
      },
    })
    return { status: 'updated', id }
  }

  db.exec({
    sql: `INSERT INTO documents
            (url, url_hash, title, domain, visited_at, content_hash, word_count, body, source)
          VALUES ($url,$uh,$t,$d,$v,$c,$w,$b,$s)`,
    bind: {
      $url: doc.url, $uh: urlHash, $t: title, $d: domain, $v: visitedAt,
      $c: contentHash, $w: wordCount, $b: body, $s: doc.source ?? 'visit',
    },
  })
  const id = Number(db.selectValue('SELECT last_insert_rowid()'))
  return { status: 'inserted', id }
}

function search(query: string, filters: SearchFilters = {}): SearchResult[] {
  const where = ['doc_fts MATCH $q']
  const bind: Record<string, unknown> = { $q: query }
  if (filters.site) {
    where.push('d.domain = $site')
    bind.$site = filters.site
  }
  if (filters.since) {
    where.push('d.visited_at >= $since')
    bind.$since = filters.since
  }
  if (filters.until) {
    where.push('d.visited_at <= $until')
    bind.$until = filters.until
  }
  // Title weighted 5×, body 1× (plan §3). bm25() is ascending = best first.
  const order = filters.sortByRecency
    ? 'd.visited_at DESC'
    : 'bm25(doc_fts, 5.0, 1.0)'

  const rows = db.selectObjects(
    `SELECT d.id, d.url, d.title, d.domain, d.visited_at AS visitedAt,
            snippet(doc_fts, 1, '⟦', '⟧', '…', 12) AS snippet,
            bm25(doc_fts, 5.0, 1.0) AS score
       FROM doc_fts
       JOIN documents d ON d.id = doc_fts.rowid
      WHERE ${where.join(' AND ')}
      ORDER BY ${order}
      LIMIT 50`,
    bind,
  )

  return rows.map((r) => ({
    id: Number(r.id),
    url: String(r.url),
    title: String(r.title ?? ''),
    domain: String(r.domain ?? ''),
    visitedAt: Number(r.visitedAt),
    snippet: String(r.snippet ?? ''),
    score: Number(r.score),
  }))
}

function stats(): DbStats {
  const docs = Number(db.selectValue('SELECT COUNT(*) FROM documents') ?? 0)
  const bytes = Number(
    db.selectValue('SELECT COALESCE(SUM(LENGTH(body)),0) FROM documents') ?? 0,
  )
  return { docs, bytes }
}

function prune(olderThanMs: number): { cutoff: number } {
  const cutoff = Date.now() - olderThanMs
  db.exec({
    sql: 'DELETE FROM documents WHERE visited_at < $c',
    bind: { $c: cutoff },
  })
  return { cutoff }
}

function wipe(): { ok: true } {
  // Triggers cascade the deletes into doc_fts, keeping the index consistent.
  db.exec('DELETE FROM documents;')
  return { ok: true }
}

async function handle(request: DbRequest): Promise<DbResponse> {
  await ensureReady()
  switch (request.type) {
    case 'PING':
      return { ok: true, result: 'pong' }
    case 'UPSERT_DOCUMENT':
      return { ok: true, result: await upsert(request.doc) }
    case 'SEARCH':
      return { ok: true, result: search(request.query, request.filters) }
    case 'STATS':
      return { ok: true, result: stats() }
    case 'PRUNE':
      return { ok: true, result: prune(request.olderThanMs) }
    case 'WIPE':
      return { ok: true, result: wipe() }
    default:
      return { ok: false, error: `Unknown request: ${(request as { type: string }).type}` }
  }
}

ctx.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const { id, request } = e.data
  handle(request)
    .then((response) => ctx.postMessage({ id, response }))
    .catch((err) =>
      ctx.postMessage({
        id,
        response: { ok: false, error: err instanceof Error ? err.message : String(err) },
      }),
    )
}
