import type { DocumentInput } from '../../shared/types'

// Sample docs for the Developer panel — lets you exercise search without
// browsing. Removed before store release (M6).
export const SEED_DOCS: DocumentInput[] = [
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
