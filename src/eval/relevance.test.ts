import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { JSDOM } from 'jsdom'
import sqlite3InitModule from '@sqlite.org/sqlite-wasm'
import { createSchema, search, upsertDocument, type OoDb } from '../db/queries'
import { extractFromDocument } from '../content/extract'

// Relevance eval: run saved article fixtures through the real extract → index →
// search path and measure top-1 / top-3 hit rate on labeled queries. Re-run when
// tuning bm25 weights or the tokenizer.

const FIX_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures')
const urlFor = (slug: string) => `https://example.com/${slug}`

// slug ↔ fixture file; each query should retrieve its slug's document.
const LABELS: Array<{ slug: string; query: string }> = [
  { slug: 'falcon', query: 'fastest animal' },
  { slug: 'falcon', query: 'peregrine hunting stoop' },
  { slug: 'sqlite', query: 'full text search ranking' },
  { slug: 'sqlite', query: 'bm25 snippet' },
  { slug: 'sourdough', query: 'wild yeast starter' },
  { slug: 'sourdough', query: 'bread fermentation crust' },
  { slug: 'mars', query: 'perseverance rover' },
  { slug: 'mars', query: 'jezero crater samples' },
  { slug: 'typescript', query: 'generics type parameter' },
  { slug: 'typescript', query: 'extends constraint compiler' },
]

describe('relevance eval', () => {
  it('meets top-1 / top-3 hit-rate thresholds', async () => {
    const sqlite3 = (await sqlite3InitModule()) as any
    const db = new sqlite3.oo1.DB(':memory:') as OoDb
    createSchema(db)

    const slugs = [...new Set(LABELS.map((l) => l.slug))]
    for (const slug of slugs) {
      const html = fs.readFileSync(path.join(FIX_DIR, `${slug}.html`), 'utf8')
      const doc = new JSDOM(html, { url: urlFor(slug) }).window.document as unknown as Document
      const page = extractFromDocument(doc, urlFor(slug))
      expect(page, `extraction should succeed for ${slug}`).not.toBeNull()
      await upsertDocument(db, page!)
    }

    let top1 = 0
    let top3 = 0
    const misses: string[] = []
    for (const { slug, query } of LABELS) {
      const rank = search(db, query).findIndex((h) => h.url === urlFor(slug))
      if (rank === 0) top1++
      if (rank >= 0 && rank < 3) top3++
      else misses.push(`"${query}" → expected ${slug} (rank ${rank})`)
    }

    const n = LABELS.length
    // eslint-disable-next-line no-console
    console.log(
      `[eval] top-1 ${((top1 / n) * 100).toFixed(0)}%  top-3 ${((top3 / n) * 100).toFixed(0)}%  (n=${n})` +
        (misses.length ? `\n  misses:\n   - ${misses.join('\n   - ')}` : ''),
    )

    expect(top3 / n).toBeGreaterThanOrEqual(0.9)
    expect(top1 / n).toBeGreaterThanOrEqual(0.7)
  })
})
