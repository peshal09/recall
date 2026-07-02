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
  if (!shouldAttempt()) return

  let page: DocumentInput | null = null
  try {
    page = extractFromDocument(document, location.href)
  } catch (err) {
    console.debug('[recall] extraction failed:', err)
    return
  }
  if (!page) return

  try {
    const res = await sendIndexPage(page)
    if (!res.ok) console.debug('[recall] index rejected:', res.error)
  } catch (err) {
    // Service worker asleep/reloading — fine to drop; the page can be
    // re-indexed on a later visit.
    console.debug('[recall] index send failed:', err)
  }
}

void run()
