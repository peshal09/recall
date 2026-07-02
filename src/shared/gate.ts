// The shared, pure privacy gate. Runs in BOTH the content script (with DOM
// signals like hasPasswordField) and the DB worker (re-check before write).
// Deterministic given its inputs → fully unit-tested.

import { domainOf } from './url'
import { MIN_WORDS } from './constants'
import { isSensitivePath, sensitiveCategoryFor } from './sensitive-lists'
import type { Settings, SensitiveCategory } from './settings'

export type GateReason =
  | 'ok'
  | 'not-http'
  | 'paused'
  | 'blocked-site'
  | 'too-short'
  | 'password-field'
  | 'sensitive-path'
  | 'sensitive-category'

export interface GateInput {
  url: string
  settings: Settings
  hasPasswordField?: boolean
  wordCount?: number
  now?: number
}

export interface GateResult {
  index: boolean
  reason: GateReason
  category?: SensitiveCategory
}

export function isPausedNow(s: Settings, now: number): boolean {
  return s.paused || (s.pausedUntil > 0 && now < s.pausedUntil)
}

function protocolOf(url: string): string {
  try {
    return new URL(url).protocol
  } catch {
    return ''
  }
}

export function shouldIndex(input: GateInput): GateResult {
  const { url, settings } = input
  const now = input.now ?? Date.now()
  const domain = domainOf(url)

  if (protocolOf(url) !== 'http:' && protocolOf(url) !== 'https:')
    return { index: false, reason: 'not-http' }

  if (isPausedNow(settings, now)) return { index: false, reason: 'paused' }

  if (settings.blocklist.includes(domain))
    return { index: false, reason: 'blocked-site' }

  if (input.wordCount != null && input.wordCount < MIN_WORDS)
    return { index: false, reason: 'too-short' }

  // "Always allow this site" bypasses sensitive detection (false-positive escape
  // hatch) — but never bypasses pause or the user blocklist above.
  if (!settings.allowlist.includes(domain)) {
    if (input.hasPasswordField) return { index: false, reason: 'password-field' }
    if (isSensitivePath(url)) return { index: false, reason: 'sensitive-path' }
    const category = sensitiveCategoryFor(domain, settings.sensitiveCategories)
    if (category) return { index: false, reason: 'sensitive-category', category }
  }

  return { index: true, reason: 'ok' }
}
