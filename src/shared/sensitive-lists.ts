// Bundled, versioned sensitivity signals — all local, nothing fetched at runtime.
// Used by the gate to auto-skip sensitive pages. Intentionally conservative:
// when unsure, skip. Lists are illustrative, not exhaustive; the DOM
// password-field check (in the content script) is the strongest, site-agnostic
// signal.

import type { SensitiveCategory } from './settings'

export const CATEGORIES: SensitiveCategory[] = [
  'banking',
  'health',
  'gov',
  'webmail',
  'adult',
]

// Path segments / subdomain labels that indicate auth/checkout/account flows.
export const SENSITIVE_PATH_KEYWORDS = new Set([
  'login',
  'signin',
  'sign-in',
  'logon',
  'signup',
  'sign-up',
  'register',
  'account',
  'accounts',
  'password',
  'passwd',
  'checkout',
  'payment',
  'payments',
  'billing',
  'wallet',
  'banking',
  'secure',
  'auth',
  'oauth',
  'sso',
  'session',
  'admin',
])

export const CATEGORY_DOMAINS: Record<SensitiveCategory, string[]> = {
  banking: [
    'chase.com', 'bankofamerica.com', 'wellsfargo.com', 'citi.com', 'citibank.com',
    'capitalone.com', 'usbank.com', 'pnc.com', 'truist.com', 'ally.com',
    'americanexpress.com', 'discover.com', 'paypal.com', 'venmo.com', 'wise.com',
    'coinbase.com', 'fidelity.com', 'schwab.com', 'vanguard.com', 'robinhood.com',
  ],
  health: [
    'mychart.com', 'kaiserpermanente.org', 'anthem.com', 'uhc.com', 'cigna.com',
    'aetna.com', 'cvs.com', 'walgreens.com', 'goodrx.com', 'zocdoc.com',
    'webmd.com', 'healthcare.gov', 'medicare.gov',
  ],
  gov: [
    'irs.gov', 'ssa.gov', 'usa.gov', 'login.gov', 'dmv.org', 'uscis.gov',
    'state.gov', 'gov.uk',
  ],
  webmail: [
    'mail.google.com', 'outlook.live.com', 'outlook.office.com', 'outlook.office365.com',
    'mail.yahoo.com', 'mail.proton.me', 'proton.me', 'mail.com', 'icloud.com',
  ],
  adult: [
    'pornhub.com', 'xvideos.com', 'xnxx.com', 'xhamster.com', 'redtube.com',
    'youporn.com', 'onlyfans.com', 'chaturbate.com',
  ],
}

/** True if the URL's host labels or path segments contain an auth/checkout keyword. */
export function isSensitivePath(url: string): boolean {
  try {
    const u = new URL(url)
    const labels = u.hostname.toLowerCase().split('.')
    const segs = u.pathname.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
    return [...labels, ...segs].some((s) => SENSITIVE_PATH_KEYWORDS.has(s))
  } catch {
    return false
  }
}

/** Returns the sensitive category a domain falls under (if that category is
 *  enabled), else null. Matches exact domain or any subdomain, plus .gov/.bank TLDs. */
export function sensitiveCategoryFor(
  domain: string,
  enabled: Record<SensitiveCategory, boolean>,
): SensitiveCategory | null {
  const d = domain.toLowerCase()
  if (!d) return null

  // TLD hints.
  if (enabled.gov && (d === 'gov' || d.endsWith('.gov') || d.includes('.gov.')))
    return 'gov'
  if (enabled.banking && d.endsWith('.bank')) return 'banking'

  for (const cat of CATEGORIES) {
    if (!enabled[cat]) continue
    if (CATEGORY_DOMAINS[cat].some((base) => d === base || d.endsWith('.' + base)))
      return cat
  }
  return null
}
