// Content script: runs at document_idle on every http/https page. Applies the
// shared privacy gate (with DOM signals), extracts main text with Readability,
// and submits it for indexing. Re-runs on SPA route changes. The DB worker
// re-checks the gate and redacts before any write.

import { extractFromDocument } from './extract'
import { trackEngagement } from './engagement'
import { sendIndexPage, sendStatus } from '../shared/messages'
import { getSettings } from '../shared/settings'
import { shouldIndex } from '../shared/gate'
import { takeResumeFor } from '../shared/resume'
import type { DocumentInput } from '../shared/types'

// "Resume where you left off": if this page was just opened from a Recall result
// with a saved scroll position, scroll there.
async function maybeResume(): Promise<void> {
  try {
    const frac = await takeResumeFor(location.href)
    if (frac == null) return
    const top = frac * document.documentElement.scrollHeight
    window.scrollTo({ top, behavior: 'smooth' })
  } catch {
    /* ignore */
  }
}

/** Strongest, site-agnostic sensitivity signal: a login/checkout field. */
function hasSensitiveField(): boolean {
  return !!document.querySelector(
    'input[type="password"], ' +
      'input[autocomplete="current-password"], input[autocomplete="new-password"], ' +
      'input[autocomplete="cc-number"], input[autocomplete~="cc-number"], ' +
      'input[name*="cardnumber" i], input[name*="cardnum" i], input[name*="ccnumber" i]',
  )
}

function shouldAttempt(): boolean {
  if (window.top !== window.self) return false // top frame only
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return false
  if (chrome.extension?.inIncognitoContext) return false // never index incognito
  return true
}

async function run(): Promise<void> {
  if (!shouldAttempt()) return

  const url = location.href
  const settings = await getSettings()
  const decision = shouldIndex({ url, settings, hasPasswordField: hasSensitiveField() })

  if (!decision.index) {
    // Surface sensitive skips on the badge; pause is reflected globally by the SW.
    if (
      decision.reason === 'password-field' ||
      decision.reason === 'sensitive-path' ||
      decision.reason === 'sensitive-category'
    ) {
      void sendStatus('skipped-sensitive', decision.reason)
    }
    console.log('[recall] skip:', decision.reason)
    return
  }

  let page: DocumentInput | null = null
  try {
    page = extractFromDocument(document, url)
  } catch (err) {
    console.warn('[recall] extraction threw:', err)
    return
  }
  if (!page) {
    console.log('[recall] not indexed: below word threshold')
    return
  }
  // Email redaction (opt-in) is applied at the worker write choke point, together
  // with the always-on card/SSN scrubbing — see service-worker + queries.

  try {
    const res = await sendIndexPage(page)
    if (res.ok) {
      const r = res.result as { status: string }
      console.log(`[recall] ${r.status}: "${page.title}" (${page.wordCount} words)`)
      // Start measuring how long/deep this page is actually read.
      trackEngagement(url)
    } else {
      console.warn('[recall] index rejected:', res.error)
    }
  } catch (err) {
    console.warn('[recall] index send failed:', err)
  }
}

// SPA route handling: many sites (YouTube, Twitter) navigate without a full load.
// Patch the history API + popstate and re-run (debounced) when the URL changes.
function installSpaHandler(): void {
  let lastUrl = location.href
  let timer: ReturnType<typeof setTimeout> | undefined
  const onRouteChange = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (location.href !== lastUrl) {
        lastUrl = location.href
        void run()
      }
    }, 900)
  }
  for (const method of ['pushState', 'replaceState'] as const) {
    const original = history[method]
    history[method] = function (this: History, ...args: unknown[]) {
      const result = (original as (...a: unknown[]) => unknown).apply(this, args)
      onRouteChange()
      return result
    } as History[typeof method]
  }
  window.addEventListener('popstate', onRouteChange)
}

console.log('[recall] content script loaded:', location.href)
void maybeResume()
installSpaHandler()
void run()
