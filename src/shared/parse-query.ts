// Parse the search box into free text + structured filters. Supports
//   site:example.com   after:2024-01-01 / since:today   before:2024-02-01 / until:yesterday
// Everything else becomes the FTS match text.

export interface QueryFilters {
  site?: string
  since?: number // epoch ms, inclusive
  until?: number // epoch ms, inclusive
}

export interface ParsedQuery {
  text: string
  filters: QueryFilters
}

const DAY = 86_400_000

function startOfLocalDay(now: number): number {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

function parseDate(val: string, now: number): number | null {
  const v = val.toLowerCase()
  if (v === 'today') return startOfLocalDay(now)
  if (v === 'yesterday') return startOfLocalDay(now) - DAY
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val)
  if (m) {
    const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
    return Number.isNaN(t) ? null : t
  }
  return null
}

function normalizeSite(val: string): string {
  return val
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/.*$/, '')
}

export function parseQuery(input: string, now = Date.now()): ParsedQuery {
  const filters: QueryFilters = {}
  const rest: string[] = []

  for (const token of input.split(/\s+/)) {
    const m = /^(site|before|until|after|since):(.*)$/i.exec(token)
    if (!m) {
      if (token) rest.push(token)
      continue
    }
    const key = m[1].toLowerCase()
    const value = m[2]
    if (key === 'site') {
      const site = normalizeSite(value)
      if (site) filters.site = site
    } else if (key === 'after' || key === 'since') {
      const d = parseDate(value, now)
      if (d != null) filters.since = d
    } else {
      // before / until
      const d = parseDate(value, now)
      if (d != null) filters.until = d + DAY - 1 // inclusive of that whole day
    }
  }

  return { text: rest.join(' ').trim(), filters }
}
