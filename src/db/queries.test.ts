import { describe, it, expect, beforeEach } from 'vitest'
import sqlite3InitModule from '@sqlite.org/sqlite-wasm'
import {
  createSchema,
  exportAll,
  forget,
  prune,
  readingStats,
  search,
  stats,
  updateEngagement,
  upsertDocument,
  wipe,
  type OoDb,
} from './queries'
import type { DocumentInput } from '../shared/types'

// Exercises the REAL SQLite/FTS5 engine (wasm) against an in-memory DB in Node.
// OPFS is browser-only, but the SQL — schema, triggers, bm25, snippet, dedup —
// is identical, so this is a faithful test of M1's database behavior.

let sqlite3: any
async function freshDb(): Promise<OoDb> {
  if (!sqlite3) sqlite3 = await sqlite3InitModule()
  const db = new sqlite3.oo1.DB(':memory:') as OoDb
  createSchema(db)
  return db
}

const DAY = 86_400_000

function doc(over: Partial<DocumentInput>): DocumentInput {
  return {
    url: 'https://example.com/x',
    title: 'title',
    body: 'body text',
    visitedAt: 1_700_000_000_000,
    ...over,
  }
}

describe('M1 database engine', () => {
  let db: OoDb
  beforeEach(async () => {
    db = await freshDb()
  })

  it('inserts and retrieves via FTS5 bm25 search', async () => {
    await upsertDocument(db, doc({ url: 'https://a.com/1', title: 'SQLite FTS5', body: 'bm25 ranking and snippets' }))
    await upsertDocument(db, doc({ url: 'https://b.com/2', title: 'OPFS storage', body: 'origin private file system' }))
    await upsertDocument(db, doc({ url: 'https://c.com/3', title: 'Readability', body: 'extract article text' }))

    const hits = search(db, 'bm25')
    expect(hits).toHaveLength(1)
    expect(hits[0].url).toBe('https://a.com/1')
    expect(stats(db).docs).toBe(3)
  })

  it('ranks the more relevant document first', async () => {
    await upsertDocument(db, doc({ url: 'https://a.com/1', title: 'unrelated', body: 'the wombat is mentioned once here' }))
    await upsertDocument(db, doc({ url: 'https://b.com/2', title: 'unrelated', body: 'wombat wombat wombat everywhere a wombat' }))

    const hits = search(db, 'wombat')
    expect(hits).toHaveLength(2)
    expect(hits[0].url).toBe('https://b.com/2') // denser match ranks first
    expect(hits[0].score).toBeLessThan(hits[1].score) // bm25: lower = better
  })

  it('weights a title match above a body-only match', async () => {
    await upsertDocument(db, doc({ url: 'https://title.com', title: 'quantum computing', body: 'nothing notable in this body at all' }))
    await upsertDocument(db, doc({ url: 'https://body.com', title: 'nothing notable', body: 'a passing mention of quantum here' }))

    const hits = search(db, 'quantum')
    expect(hits[0].url).toBe('https://title.com')
  })

  it('wraps matches in snippet sentinels', async () => {
    await upsertDocument(db, doc({ url: 'https://a.com', title: 'x', body: 'the fastidious mongoose sprints' }))
    const [hit] = search(db, 'mongoose')
    expect(hit.snippet).toContain('⟦')
    expect(hit.snippet).toContain('⟧')
    expect(hit.snippet.toLowerCase()).toContain('mongoose')
  })

  it('dedups unchanged content and bumps revisit_count', async () => {
    const d = doc({ url: 'https://a.com/1', body: 'same content' })
    const first = await upsertDocument(db, d)
    expect(first.status).toBe('inserted')

    const second = await upsertDocument(db, d)
    expect(second.status).toBe('skipped')
    expect(second.id).toBe(first.id)
    expect(stats(db).docs).toBe(1)

    const revisits = db.selectValue('SELECT revisit_count FROM documents WHERE id=$id', { $id: first.id })
    expect(Number(revisits)).toBe(2)
  })

  it('re-indexes when content changes (no duplicate row)', async () => {
    const url = 'https://a.com/1'
    await upsertDocument(db, doc({ url, body: 'first version mentions alpha' }))
    const upd = await upsertDocument(db, doc({ url, body: 'second version mentions beta' }))
    expect(upd.status).toBe('updated')
    expect(stats(db).docs).toBe(1)

    // FTS index reflects the new content, not the old.
    expect(search(db, 'beta')).toHaveLength(1)
    expect(search(db, 'alpha')).toHaveLength(0)
  })

  it('treats fragment-only URL differences as the same page', async () => {
    await upsertDocument(db, doc({ url: 'https://a.com/p?utm_source=x#top', body: 'shared body' }))
    const again = await upsertDocument(db, doc({ url: 'https://a.com/p#bottom', body: 'shared body' }))
    expect(again.status).toBe('skipped')
    expect(stats(db).docs).toBe(1)
  })

  it('prunes old documents and keeps the FTS index consistent', async () => {
    const now = 1_700_000_000_000
    await upsertDocument(db, doc({ url: 'https://old.com', body: 'ancient griffin lore', visitedAt: now - 40 * DAY }))
    await upsertDocument(db, doc({ url: 'https://new.com', body: 'fresh griffin lore', visitedAt: Date.now() }))

    expect(search(db, 'griffin')).toHaveLength(2)
    prune(db, 30 * DAY)
    const hits = search(db, 'griffin')
    expect(hits).toHaveLength(1)
    expect(hits[0].url).toBe('https://new.com')
  })

  it('supports site: and recency filters', async () => {
    await upsertDocument(db, doc({ url: 'https://a.com/1', title: 'shared term', body: 'shared term', visitedAt: 100 }))
    await upsertDocument(db, doc({ url: 'https://b.com/2', title: 'shared term', body: 'shared term', visitedAt: 200 }))

    const siteHits = search(db, 'shared', { site: 'a.com' })
    expect(siteHits).toHaveLength(1)
    expect(siteHits[0].domain).toBe('a.com')

    const byRecency = search(db, 'shared', { sortByRecency: true })
    expect(byRecency[0].url).toBe('https://b.com/2') // newest first
  })

  it('always redacts cards/SSNs; redacts emails only when requested', async () => {
    await upsertDocument(db, doc({ url: 'https://a.com/1', body: 'pay 4111 1111 1111 1111 or mail x@y.com' }))
    const kept = String(db.selectValue("SELECT body FROM documents WHERE url='https://a.com/1'"))
    expect(kept).not.toContain('4111') // card always scrubbed
    expect(kept).toContain('x@y.com') // email kept by default

    await upsertDocument(db, doc({ url: 'https://b.com/2', body: 'reach me at x@y.com', redactEmails: true }))
    const scrubbed = String(db.selectValue("SELECT body FROM documents WHERE url='https://b.com/2'"))
    expect(scrubbed).not.toContain('x@y.com') // email scrubbed when opted in

    // The redacted body is what search sees.
    expect(search(db, 'reach')).toHaveLength(1)
  })

  it('engagement lifts an equally-relevant page above one you bounced off', async () => {
    // Identical body → identical bm25; only engagement differs.
    const body = 'notes about the elusive quokka and quokka habitats'
    await upsertDocument(db, doc({ url: 'https://a.com/bounced', body }))
    await upsertDocument(db, doc({ url: 'https://b.com/read', body }))

    // Tie without engagement.
    expect(search(db, 'quokka').map((r) => r.url).sort()).toEqual([
      'https://a.com/bounced',
      'https://b.com/read',
    ])

    // 20 minutes of reading on b → it should rank first.
    await updateEngagement(db, 'https://b.com/read', 20 * 60_000, 0.9)
    expect(search(db, 'quokka')[0].url).toBe('https://b.com/read')
  })

  it('updateEngagement accumulates dwell and keeps the max scroll depth', async () => {
    await upsertDocument(db, doc({ url: 'https://a.com/1', body: 'some readable content here' }))
    await updateEngagement(db, 'https://a.com/1', 5_000, 0.4)
    await updateEngagement(db, 'https://a.com/1', 7_000, 0.2) // lower scroll ignored
    const row = db.selectObject('SELECT dwell_ms, last_scroll_frac FROM documents WHERE url=$u', {
      $u: 'https://a.com/1',
    })!
    expect(Number(row.dwell_ms)).toBe(12_000)
    expect(Number(row.last_scroll_frac)).toBeCloseTo(0.4)
  })

  it('forget removes by time window, site, and page (FTS stays consistent)', async () => {
    const now = 1_700_000_000_000
    await upsertDocument(db, doc({ url: 'https://a.com/1', body: 'alpha content here', visitedAt: now - 5 * 60_000 }))
    await upsertDocument(db, doc({ url: 'https://a.com/2', body: 'beta content here', visitedAt: now - 2 * 3_600_000 }))
    await upsertDocument(db, doc({ url: 'https://b.com/3', body: 'gamma content here', visitedAt: now - 2 * 3_600_000 }))

    // Forget last 15 min → only a.com/1.
    expect((await forget(db, 'last15', undefined, now)).deleted).toBe(1)
    expect(search(db, 'alpha')).toHaveLength(0)
    expect(search(db, 'beta')).toHaveLength(1)

    // Forget a whole site.
    expect((await forget(db, 'site', 'a.com', now)).deleted).toBe(1)
    expect(stats(db).docs).toBe(1)

    // Forget a specific page (url-normalized).
    expect((await forget(db, 'page', 'https://b.com/3#frag', now)).deleted).toBe(1)
    expect(stats(db).docs).toBe(0)
  })

  it('exportAll returns every stored doc; readingStats summarizes', async () => {
    const now = 1_700_000_000_000
    await upsertDocument(db, doc({ url: 'https://a.com/1', body: 'x content here', visitedAt: now - 1_000 }))
    await upsertDocument(db, doc({ url: 'https://a.com/2', body: 'y content here', visitedAt: now - 10 * 86_400_000 }))
    await updateEngagement(db, 'https://a.com/1', 120_000, 0.5)

    const dump = exportAll(db)
    expect(dump).toHaveLength(2)
    expect(dump[0]).toHaveProperty('url')

    const rs = readingStats(db, now)
    expect(rs.total).toBe(2)
    expect(rs.thisWeek).toBe(1) // the 10-day-old one is outside the week
    expect(rs.totalDwellMs).toBe(120_000)
    expect(rs.topDomains[0]).toEqual({ domain: 'a.com', count: 2 })
  })

  it('an empty-body upsert (backfill) never clobbers existing indexed text', async () => {
    const url = 'https://a.com/article'
    await upsertDocument(db, doc({ url, title: 'Real', body: 'the searchable article body about otters' }))
    // Backfill later hits the same URL with only a title, empty body.
    const res = await upsertDocument(db, doc({ url, title: 'Bookmark', body: '' }))
    expect(res.status).toBe('skipped')
    // The real content is still searchable.
    expect(search(db, 'otters')).toHaveLength(1)
    const body = String(db.selectValue('SELECT body FROM documents WHERE url=$u', { $u: url }))
    expect(body).toContain('otters')
  })

  it('wipe empties the database and the index', async () => {
    await upsertDocument(db, doc({ url: 'https://a.com', body: 'searchable content' }))
    expect(stats(db).docs).toBe(1)
    wipe(db)
    expect(stats(db).docs).toBe(0)
    expect(search(db, 'searchable')).toHaveLength(0)
  })
})
