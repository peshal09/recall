// DOM-pure extraction: runs Readability on a document and returns an indexable
// page, or null if it's too thin to bother. No chrome/global dependencies, so
// it's unit-testable with jsdom. The content script wraps this with the runtime
// gate (frame/protocol/incognito) and messaging.

import { Readability } from '@mozilla/readability'
import { collapseWhitespace, capWords } from '../shared/text'
import { countWords } from '../shared/url'
import type { DocumentInput } from '../shared/types'

export const MIN_WORDS = 100 // skip nav pages, search results, empty/thin pages
export const MAX_WORDS = 5000 // cap stored body to protect storage + index time

export function extractFromDocument(
  doc: Document,
  url: string,
): DocumentInput | null {
  // Readability mutates the DOM it parses, so give it a clone.
  const clone = doc.cloneNode(true) as Document
  const article = new Readability(clone).parse()

  const body = capWords(collapseWhitespace(article?.textContent ?? ''), MAX_WORDS)
  const wordCount = countWords(body)
  if (wordCount < MIN_WORDS) return null

  const title = (article?.title || doc.title || '').trim()
  return { url, title, body, wordCount, source: 'visit' }
}
