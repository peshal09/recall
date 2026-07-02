// URL normalization + hashing used for dedup. Deliberately minimal for M1;
// the tracking-param list and canonicalization expand in M4.

const TRACKING_PARAMS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'gclid',
  'fbclid',
  'mc_cid',
  'mc_eid',
  'ref',
  'ref_src',
]

/** Strip the fragment, drop common tracking params, lowercase the host. */
export function normalizeUrl(raw: string): string {
  try {
    const u = new URL(raw)
    u.hash = ''
    u.host = u.host.toLowerCase()
    for (const p of TRACKING_PARAMS) u.searchParams.delete(p)
    return u.toString()
  } catch {
    return raw
  }
}

export function domainOf(raw: string): string {
  try {
    return new URL(raw).hostname.toLowerCase()
  } catch {
    return ''
  }
}

/** SHA-256 hex digest via WebCrypto (available in workers and Node 20+). */
export async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text)
  const buf = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export function countWords(text: string): number {
  const t = text.trim()
  return t ? t.split(/\s+/).length : 0
}
