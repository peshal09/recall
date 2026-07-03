// VFS-agnostic DB operations. Operate on any sqlite-wasm oo1 DB handle — the
// worker wires these to the OPFS SAHPool DB; tests wire them to an in-memory DB.
// This is the ONLY module (besides the worker that imports it) that emits SQL.

import { SCHEMA } from './schema'
import { countWords, domainOf, normalizeUrl, sha256Hex } from '../shared/url'
import { toFtsQuery } from '../shared/query'
import { redact } from '../shared/redact'
import type {
  DbStats,
  DocumentInput,
  ForgetScope,
  ReadingStats,
  SearchFilters,
  SearchResult,
  UpsertResult,
} from '../shared/types'

/** Minimal shape of the sqlite-wasm oo1 DB we depend on. */
export type OoDb = {
  exec(arg: string | { sql: string; bind?: unknown }): unknown
  selectObject(sql: string, bind?: unknown): Record<string, unknown> | undefined
  selectObjects(sql: string, bind?: unknown): Array<Record<string, unknown>>
  selectValue(sql: string, bind?: unknown): unknown
}

export function createSchema(db: OoDb): void {
  db.exec(SCHEMA)
}

export async function upsertDocument(
  db: OoDb,
  doc: DocumentInput,
): Promise<UpsertResult> {
  // Defense-in-depth: scrub card/SSN/long-digit patterns before anything is
  // stored, even on allowed pages (emails too when the user opts in). Hash the
  // redacted body so dedup stays stable.
  const body = redact(doc.body ?? '', { email: doc.redactEmails === true })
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
    // Same content, or an empty-body upsert (e.g. bookmark/history backfill) that
    // must not clobber real page text already indexed — just record the revisit.
    if (existing.content_hash === contentHash || body === '') {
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

// Engagement ranking weights (plan §5). Tuned against the eval set in M6.
const W_DWELL = 0.25 // per log-minute of active reading time
const W_REVISIT = 0.18 // per log-revisit
const W_RECENCY = 0.20 // freshness nudge
const RECENCY_HALFLIFE_DAYS = 30

export function search(
  db: OoDb,
  query: string,
  filters: SearchFilters = {},
  now = Date.now(),
): SearchResult[] {
  const ftsQuery = toFtsQuery(query)
  if (!ftsQuery) return []

  const where = ['doc_fts MATCH $q']
  const bind: Record<string, unknown> = { $q: ftsQuery }
  if (filters.site) {
    // Match the exact domain or any subdomain of it.
    where.push('(d.domain = $site OR d.domain LIKE $siteLike)')
    bind.$site = filters.site
    bind.$siteLike = '%.' + filters.site
  }
  if (filters.since) {
    where.push('d.visited_at >= $since')
    bind.$since = filters.since
  }
  if (filters.until) {
    where.push('d.visited_at <= $until')
    bind.$until = filters.until
  }

  // Title weighted 5×, body 1× (plan §3). Pull a candidate pool ordered by bm25,
  // then blend in engagement/recency in JS (keeps SQL portable — no ln() dep).
  const rows = db.selectObjects(
    `SELECT d.id, d.url, d.title, d.domain, d.visited_at AS visitedAt,
            d.dwell_ms AS dwellMs, d.revisit_count AS revisits,
            d.last_scroll_frac AS lastScrollFrac,
            snippet(doc_fts, 1, '⟦', '⟧', '…', 12) AS snippet,
            bm25(doc_fts, 5.0, 1.0) AS score
       FROM doc_fts
       JOIN documents d ON d.id = doc_fts.rowid
      WHERE ${where.join(' AND ')}
      ORDER BY ${filters.sortByRecency ? 'd.visited_at DESC' : 'bm25(doc_fts, 5.0, 1.0)'}
      LIMIT ${filters.sortByRecency ? 50 : 150}`,
    bind,
  )

  const results: SearchResult[] = rows.map((r) => ({
    id: Number(r.id),
    url: String(r.url),
    title: String(r.title ?? ''),
    domain: String(r.domain ?? ''),
    visitedAt: Number(r.visitedAt),
    snippet: String(r.snippet ?? ''),
    score: Number(r.score),
    lastScrollFrac: Number(r.lastScrollFrac ?? 0),
  }))

  if (filters.sortByRecency) return results

  // Blend: bm25 is negative (more-negative = better). rel = -bm25 (larger = better);
  // multiply by an engagement factor ≥ 1 so pages you actually read/return to rise.
  const ranked = rows.map((r, i) => {
    const rel = -Number(r.score)
    const dwellMin = Number(r.dwellMs ?? 0) / 60_000
    const revisits = Math.max(0, Number(r.revisits ?? 1) - 1)
    const ageDays = Math.max(0, (now - Number(r.visitedAt)) / 86_400_000)
    const recency = Math.exp(-ageDays / RECENCY_HALFLIFE_DAYS)
    const factor =
      1 +
      W_DWELL * Math.log1p(dwellMin) +
      W_REVISIT * Math.log1p(revisits) +
      W_RECENCY * recency
    return { result: results[i], blended: rel * factor }
  })

  ranked.sort((a, b) => b.blended - a.blended)
  return ranked.slice(0, 50).map((x) => x.result)
}

export async function updateEngagement(
  db: OoDb,
  url: string,
  dwellMs: number,
  scrollFrac: number,
): Promise<{ updated: boolean }> {
  const urlHash = await sha256Hex(normalizeUrl(url))
  db.exec({
    sql: `UPDATE documents
             SET dwell_ms = dwell_ms + $d,
                 last_scroll_frac = MAX(last_scroll_frac, $f)
           WHERE url_hash = $h`,
    bind: { $d: Math.max(0, Math.round(dwellMs)), $f: scrollFrac, $h: urlHash },
  })
  return { updated: true }
}

export function stats(db: OoDb): DbStats {
  const docs = Number(db.selectValue('SELECT COUNT(*) FROM documents') ?? 0)
  const bytes = Number(
    db.selectValue('SELECT COALESCE(SUM(LENGTH(body)),0) FROM documents') ?? 0,
  )
  return { docs, bytes }
}

export function prune(db: OoDb, olderThanMs: number): { cutoff: number } {
  const cutoff = Date.now() - olderThanMs
  db.exec({
    sql: 'DELETE FROM documents WHERE visited_at < $c',
    bind: { $c: cutoff },
  })
  return { cutoff }
}

export async function forget(
  db: OoDb,
  scope: ForgetScope,
  value: string | undefined,
  now = Date.now(),
): Promise<{ deleted: number }> {
  let where = ''
  const bind: Record<string, unknown> = {}
  if (scope === 'last15') {
    where = 'visited_at >= $t'
    bind.$t = now - 15 * 60_000
  } else if (scope === 'today') {
    const d = new Date(now)
    d.setHours(0, 0, 0, 0)
    where = 'visited_at >= $t'
    bind.$t = d.getTime()
  } else if (scope === 'site') {
    if (!value) return { deleted: 0 }
    where = '(domain = $d OR domain LIKE $l)'
    bind.$d = value
    bind.$l = '%.' + value
  } else if (scope === 'page') {
    if (!value) return { deleted: 0 }
    where = 'url_hash = $h'
    bind.$h = await sha256Hex(normalizeUrl(value))
  } else {
    return { deleted: 0 }
  }
  const deleted = Number(
    db.selectValue(`SELECT COUNT(*) FROM documents WHERE ${where}`, bind) ?? 0,
  )
  db.exec({ sql: `DELETE FROM documents WHERE ${where}`, bind })
  return { deleted }
}

export function exportAll(db: OoDb): Array<Record<string, unknown>> {
  return db.selectObjects(
    `SELECT url, title, domain, visited_at AS visitedAt, word_count AS wordCount,
            dwell_ms AS dwellMs, revisit_count AS revisitCount,
            last_scroll_frac AS lastScrollFrac, source, body
       FROM documents ORDER BY visited_at DESC`,
  )
}

export function readingStats(db: OoDb, now = Date.now()): ReadingStats {
  const total = Number(db.selectValue('SELECT COUNT(*) FROM documents') ?? 0)
  const thisWeek = Number(
    db.selectValue('SELECT COUNT(*) FROM documents WHERE visited_at >= $t', {
      $t: now - 7 * 86_400_000,
    }) ?? 0,
  )
  const totalDwellMs = Number(
    db.selectValue('SELECT COALESCE(SUM(dwell_ms),0) FROM documents') ?? 0,
  )
  const topDomains = db
    .selectObjects(
      `SELECT domain, COUNT(*) AS count FROM documents
        GROUP BY domain ORDER BY count DESC LIMIT 5`,
    )
    .map((r) => ({ domain: String(r.domain ?? ''), count: Number(r.count) }))
  return { total, thisWeek, totalDwellMs, topDomains }
}

export function wipe(db: OoDb): { ok: true } {
  // Triggers cascade the deletes into doc_fts, keeping the index consistent.
  db.exec('DELETE FROM documents;')
  return { ok: true }
}
