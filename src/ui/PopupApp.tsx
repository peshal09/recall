import { useCallback, useEffect, useState } from 'react'
import { sendDbRequest } from '../shared/messages'
import type { DbStats, DocumentInput, SearchResult } from '../shared/types'

// M1 demo harness: seed hardcoded docs, run a bm25 search, view stats. This UI
// gets replaced by the real side-panel search in M3.
const SEED_DOCS: DocumentInput[] = [
  {
    url: 'https://example.com/sqlite-fts5',
    title: 'Full-text search with SQLite FTS5',
    body: 'FTS5 is an SQLite extension providing full-text search. It supports the bm25 ranking function, phrase queries, and the snippet() helper for highlighting matches. External-content tables let you index text stored elsewhere.',
    source: 'visit',
  },
  {
    url: 'https://example.com/opfs-persistence',
    title: 'Persisting data with OPFS in the browser',
    body: 'The Origin Private File System gives web apps durable storage. The SAHPool VFS lets SQLite WASM persist a database to OPFS without cross-origin isolation headers, which is ideal for browser extensions.',
    source: 'visit',
  },
  {
    url: 'https://example.com/readability',
    title: 'Extracting article text with Readability',
    body: 'Mozilla Readability parses a live DOM and returns the main article content, stripping navigation and boilerplate. A content script can run it to capture clean text for indexing.',
    source: 'visit',
  },
]

export function Popup() {
  const [query, setQuery] = useState('bm25 ranking')
  const [results, setResults] = useState<SearchResult[]>([])
  const [stats, setStats] = useState<DbStats | null>(null)
  const [status, setStatus] = useState('')

  const refreshStats = useCallback(async () => {
    const res = await sendDbRequest({ type: 'STATS' })
    if (res.ok) setStats(res.result as DbStats)
  }, [])

  useEffect(() => {
    void refreshStats()
  }, [refreshStats])

  const seed = async () => {
    setStatus('Seeding…')
    for (const doc of SEED_DOCS) {
      const res = await sendDbRequest({ type: 'UPSERT_DOCUMENT', doc })
      if (!res.ok) {
        setStatus(`Error: ${res.error}`)
        return
      }
    }
    setStatus(`Seeded ${SEED_DOCS.length} documents`)
    await refreshStats()
  }

  const runSearch = async () => {
    setStatus('Searching…')
    const res = await sendDbRequest({ type: 'SEARCH', query })
    if (!res.ok) {
      setStatus(`Error: ${res.error}`)
      setResults([])
      return
    }
    const hits = res.result as SearchResult[]
    setResults(hits)
    setStatus(`${hits.length} result${hits.length === 1 ? '' : 's'}`)
  }

  const wipe = async () => {
    await sendDbRequest({ type: 'WIPE' })
    setResults([])
    setStatus('Wiped')
    await refreshStats()
  }

  return (
    <div style={S.root}>
      <h1 style={S.h1}>Recall</h1>
      <p style={S.tagline}>M1 — SQLite · FTS5 · OPFS in the offscreen worker</p>

      <div style={S.row}>
        <button style={S.btn} onClick={seed}>
          Seed sample docs
        </button>
        <button style={S.btnGhost} onClick={wipe}>
          Wipe
        </button>
      </div>

      <div style={S.row}>
        <input
          style={S.input}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && runSearch()}
          placeholder="Search indexed text…"
        />
        <button style={S.btn} onClick={runSearch}>
          Search
        </button>
      </div>

      <div style={S.meta}>
        <span>{status}</span>
        {stats && (
          <span>
            {stats.docs} docs · {(stats.bytes / 1024).toFixed(1)} KB
          </span>
        )}
      </div>

      <ul style={S.list}>
        {results.map((r) => (
          <li key={r.id} style={S.item}>
            <a href={r.url} target="_blank" rel="noreferrer" style={S.title}>
              {r.title || r.url}
            </a>
            <div style={S.sub}>
              {r.domain} · bm25 {r.score.toFixed(2)}
            </div>
            <div
              style={S.snippet}
              dangerouslySetInnerHTML={{ __html: highlight(r.snippet) }}
            />
          </li>
        ))}
      </ul>
    </div>
  )
}

// The worker wraps matches in ⟦ ⟧ sentinels (safe from HTML injection); swap
// them for <mark> at render time.
function highlight(snippet: string): string {
  const escaped = snippet
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
  return escaped.replace(/⟦/g, '<mark>').replace(/⟧/g, '</mark>')
}

const S: Record<string, React.CSSProperties> = {
  root: {
    width: 380,
    padding: 14,
    fontFamily: 'system-ui, sans-serif',
    color: '#1a1a1a',
    background: '#fff',
  },
  h1: { margin: '0 0 2px', fontSize: 20 },
  tagline: { margin: '0 0 12px', fontSize: 11, color: '#888' },
  row: { display: 'flex', gap: 8, marginBottom: 10 },
  input: {
    flex: 1,
    padding: '8px 10px',
    fontSize: 14,
    border: '1px solid #ccc',
    borderRadius: 6,
  },
  btn: {
    padding: '8px 12px',
    fontSize: 13,
    border: 'none',
    borderRadius: 6,
    background: '#2f6df6',
    color: '#fff',
    cursor: 'pointer',
  },
  btnGhost: {
    padding: '8px 12px',
    fontSize: 13,
    border: '1px solid #ccc',
    borderRadius: 6,
    background: '#fff',
    cursor: 'pointer',
  },
  meta: {
    display: 'flex',
    justifyContent: 'space-between',
    fontSize: 11,
    color: '#888',
    marginBottom: 8,
  },
  list: { listStyle: 'none', margin: 0, padding: 0 },
  item: { padding: '8px 0', borderTop: '1px solid #eee' },
  title: { fontSize: 14, fontWeight: 600, color: '#2f6df6', textDecoration: 'none' },
  sub: { fontSize: 11, color: '#999', margin: '2px 0' },
  snippet: { fontSize: 12, color: '#444', lineHeight: 1.4 },
}
