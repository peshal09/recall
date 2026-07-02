// Content script: runs at document_idle on every http/https page, extracts the
// main article text with Readability, applies a cheap runtime gate, and submits
// the page for indexing. Dedup/persistence happen downstream in the DB worker.
//
// SPA route changes and the full privacy gate arrive in M4; this is the
// straightforward "index what actually loaded" path.

import { extractFromDocument } from './extract'
import { sendIndexPage } from '../shared/messages'
import type { DocumentInput } from '../shared/types'

function shouldAttempt(): boolean {
  // Top frame only — don't index iframes.
  if (window.top !== window.self) return false
  // http/https only (the manifest match already enforces this, but be safe).
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return false
  // Never index incognito (structural; the SW re-checks via sender.tab).
  if (chrome.extension?.inIncognitoContext) return false
  return true
}

async function run(): Promise<void> {
  if (!shouldAttempt()) {
    console.log('[recall] gate skip (frame/protocol/incognito)')
    return
  }

  let page: DocumentInput | null = null
  try {
    page = extractFromDocument(document, location.href)
  } catch (err) {
    console.warn('[recall] extraction threw:', err)
    return
  }
  if (!page) {
    console.log('[recall] not indexed: below 100-word threshold')
    return
  }

  try {
    const res = await sendIndexPage(page)
    if (res.ok) {
      const r = res.result as { status: string }
      console.log(`[recall] ${r.status}: "${page.title}" (${page.wordCount} words)`)
    } else {
      console.warn('[recall] index rejected:', res.error)
    }
  } catch (err) {
    console.warn('[recall] index send failed:', err)
  }
}

console.log('[recall] content script loaded:', location.href)
void run()
