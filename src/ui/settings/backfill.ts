// Opt-in day-one backfill: import existing bookmarks + recent history so search
// isn't empty on first run. Requests bookmarks/history as optional permissions
// only when invoked. Imported docs are title-only (no page body) but still
// searchable by title, and pass through the same privacy gate.

import { sendDbRequest } from '../../shared/messages'
import { getSettings } from '../../shared/settings'
import { shouldIndex } from '../../shared/gate'

interface Item {
  url: string
  title: string
  visitedAt: number
  source: 'bookmark' | 'history'
}

function walkBookmarks(nodes: chrome.bookmarks.BookmarkTreeNode[], out: Item[]): void {
  for (const n of nodes) {
    if (n.url) {
      out.push({
        url: n.url,
        title: n.title || n.url,
        visitedAt: n.dateAdded ?? Date.now(),
        source: 'bookmark',
      })
    }
    if (n.children) walkBookmarks(n.children, out)
  }
}

export interface BackfillResult {
  imported: number
  skipped: number
}

export async function runBackfill(
  onProgress?: (done: number) => void,
): Promise<BackfillResult> {
  const granted = await chrome.permissions.request({
    permissions: ['bookmarks', 'history'],
  })
  if (!granted) throw new Error('Permission not granted')

  const settings = await getSettings()
  const items: Item[] = []

  const tree = await chrome.bookmarks.getTree()
  walkBookmarks(tree, items)

  const history = await chrome.history.search({
    text: '',
    startTime: Date.now() - 90 * 86_400_000,
    maxResults: 2000,
  })
  for (const h of history) {
    if (h.url) {
      items.push({
        url: h.url,
        title: h.title || h.url,
        visitedAt: h.lastVisitTime ?? Date.now(),
        source: 'history',
      })
    }
  }

  const seen = new Set<string>()
  let imported = 0
  let skipped = 0
  for (const it of items) {
    if (seen.has(it.url)) continue
    seen.add(it.url)
    if (!shouldIndex({ url: it.url, settings }).index) {
      skipped++
      continue
    }
    const res = await sendDbRequest({
      type: 'UPSERT_DOCUMENT',
      doc: {
        url: it.url,
        title: it.title,
        body: '',
        visitedAt: it.visitedAt,
        source: it.source,
      },
    })
    if (res.ok) imported++
    else skipped++
    if (imported % 25 === 0) onProgress?.(imported)
  }
  return { imported, skipped }
}
