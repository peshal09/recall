import { useCallback, useEffect, useRef, useState } from 'react'
import { sendDbRequest } from '../../shared/messages'
import { domainOf } from '../../shared/url'
import { isPausedNow } from '../../shared/gate'
import { getPendingQuery, onPendingQuery } from '../../shared/handoff'
import type { DbStats } from '../../shared/types'
import { useSettings } from '../settings/useSettings'
import { SettingsView } from '../settings/SettingsView'
import { useSearch } from './useSearch'
import { ResultItem } from './ResultItem'
import { SEED_DOCS } from './devSeed'

type Variant = 'panel' | 'popup'

export function SearchApp({ variant }: { variant: Variant }) {
  const { query, setQuery, recency, setRecency, results, state, error, filters } = useSearch()
  const { settings, update } = useSettings()
  const [stats, setStats] = useState<DbStats | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [winId, setWinId] = useState<number | undefined>()
  const inputRef = useRef<HTMLInputElement>(null)

  const refreshStats = useCallback(async () => {
    const res = await sendDbRequest({ type: 'STATS' })
    if (res.ok) setStats(res.result as DbStats)
  }, [])

  useEffect(() => {
    if (!showSettings) inputRef.current?.focus()
    void refreshStats()
  }, [refreshStats, showSettings])

  // Pick up a query handed off from the omnibox / context menu / hotkey — both
  // one already queued before we opened, and any that arrive while we're open.
  useEffect(() => {
    void getPendingQuery().then((q) => q && setQuery(q))
    return onPendingQuery((q) => setQuery(q))
  }, [setQuery])

  // Prefetch the window id so opening the side panel stays synchronous within
  // the click gesture (sidePanel.open can't be called after an await).
  useEffect(() => {
    void chrome.windows.getCurrent().then((w) => setWinId(w.id))
  }, [])

  const openPanel = () => {
    if (winId != null) void chrome.sidePanel?.open?.({ windowId: winId })
    window.close()
  }

  const paused = !!settings && isPausedNow(settings, Date.now())

  if (settings && !settings.onboarded) {
    return (
      <div style={{ ...styleVars, ...S.root, width: variant === 'popup' ? 380 : '100%' }}>
        <Onboarding onDone={() => update({ onboarded: true })} />
      </div>
    )
  }

  return (
    <div style={{ ...styleVars, ...S.root, width: variant === 'popup' ? 380 : '100%' }}>
      <header style={S.header}>
        <div style={S.brand}>
          <span style={S.logo}>Recall</span>
          {stats && (
            <span style={S.count}>
              {stats.docs.toLocaleString()} page{stats.docs === 1 ? '' : 's'}
            </span>
          )}
        </div>
        <div style={S.headerActions}>
          {variant === 'popup' && (
            <button style={S.linkBtn} onClick={openPanel} title="Open side panel">
              Open panel ↗
            </button>
          )}
          <button style={S.icon} onClick={() => setShowSettings((v) => !v)} title="Settings">
            ⚙
          </button>
        </div>
      </header>

      {paused && (
        <div style={S.pausedBanner}>
          <span>Indexing paused</span>
          <button style={S.linkBtn} onClick={() => update({ paused: false, pausedUntil: 0 })}>
            Resume
          </button>
        </div>
      )}

      {showSettings ? (
        <SettingsView onClose={() => setShowSettings(false)} />
      ) : (
        <>
          {variant === 'popup' && <QuickBar />}

          <input
            ref={inputRef}
            style={S.input}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search everything you've read…"
            autoFocus
            spellCheck={false}
          />

          <div style={S.controls}>
            <FilterChips filters={filters} />
            <button
              style={{ ...S.sortBtn, ...(recency ? S.sortBtnOn : {}) }}
              onClick={() => setRecency((v) => !v)}
              title="Toggle sort order"
            >
              {recency ? 'Recent first' : 'Best match'}
            </button>
          </div>

          <Body query={query} state={state} error={error} count={results.length} empty={stats?.docs === 0}>
            <ul style={S.list}>
              {results.map((r) => (
                <ResultItem key={r.id} r={r} />
              ))}
            </ul>
          </Body>

          {variant === 'panel' && <DevPanel onChange={refreshStats} />}
        </>
      )}
    </div>
  )
}

function Onboarding({ onDone }: { onDone: () => void }) {
  return (
    <div style={S.onboard}>
      <div style={S.logo}>Recall</div>
      <p style={S.onboardLead}>Private, local search of everything you read.</p>
      <ul style={S.onboardList}>
        <li>Recall reads page text to index it <strong>locally</strong>. Nothing is ever sent anywhere.</li>
        <li>Login, banking, and password pages are never indexed. Incognito is ignored.</li>
        <li>Search the pages you’ve read from the toolbar or the side panel.</li>
      </ul>
      <button style={S.primaryBtn} onClick={onDone}>
        Got it
      </button>
    </div>
  )
}

function FilterChips({ filters }: { filters: { site?: string; since?: number; until?: number } }) {
  const chips: string[] = []
  if (filters.site) chips.push(`site:${filters.site}`)
  if (filters.since) chips.push(`after ${new Date(filters.since).toLocaleDateString()}`)
  if (filters.until) chips.push(`before ${new Date(filters.until).toLocaleDateString()}`)
  if (chips.length === 0) return <div />
  return (
    <div style={S.chipRow}>
      {chips.map((c) => (
        <span key={c} style={S.filterChip}>
          {c}
        </span>
      ))}
    </div>
  )
}

// Popup quick actions: pause, block the current site, or forget the current page.
function QuickBar() {
  const { settings, update } = useSettings()
  const [tabUrl, setTabUrl] = useState('')
  const [note, setNote] = useState('')

  useEffect(() => {
    chrome.tabs
      .query({ active: true, currentWindow: true })
      .then(([t]) => t?.url && setTabUrl(t.url))
      .catch(() => {})
  }, [])

  if (!settings) return null
  const paused = isPausedNow(settings, Date.now())
  const domain = tabUrl ? domainOf(tabUrl) : ''
  const blocked = !!domain && settings.blocklist.includes(domain)

  const forgetPage = async () => {
    const res = await sendDbRequest({ type: 'FORGET', scope: 'page', value: tabUrl })
    if (res.ok) setNote(`Forgot this page (${(res.result as { deleted: number }).deleted}).`)
  }

  return (
    <div style={S.quickBar}>
      <button style={S.quickBtn} onClick={() => update({ paused: !settings.paused, pausedUntil: 0 })}>
        {paused ? '▶ Resume' : '⏸ Pause all'}
      </button>
      {domain && (
        <button
          style={S.quickBtn}
          onClick={() =>
            update({
              blocklist: blocked
                ? settings.blocklist.filter((d) => d !== domain)
                : [...settings.blocklist, domain],
            })
          }
        >
          {blocked ? `Unblock ${domain}` : `Never index ${domain}`}
        </button>
      )}
      {tabUrl && (
        <button style={S.quickBtn} onClick={forgetPage}>
          Forget this page
        </button>
      )}
      {note && <span style={S.count}>{note}</span>}
    </div>
  )
}

function Body(props: {
  query: string
  state: string
  error: string
  count: number
  empty?: boolean
  children: React.ReactNode
}) {
  const { query, state, error, count, empty, children } = props
  if (state === 'error') return <Placeholder>Search error: {error}</Placeholder>
  if (!query.trim()) {
    return (
      <Placeholder>
        {empty
          ? 'Nothing indexed yet. Browse a few articles — they’ll appear here.'
          : 'Type to search the pages you’ve read.'}
      </Placeholder>
    )
  }
  if (state === 'done' && count === 0) return <Placeholder>No matches for “{query.trim()}”.</Placeholder>
  return <>{children}</>
}

function Placeholder({ children }: { children: React.ReactNode }) {
  return <div style={S.placeholder}>{children}</div>
}

// Developer utilities (side panel only) — seed/wipe for testing. Gone by M6.
function DevPanel({ onChange }: { onChange: () => void }) {
  const [busy, setBusy] = useState('')
  const seed = async () => {
    setBusy('Seeding…')
    for (const doc of SEED_DOCS) await sendDbRequest({ type: 'UPSERT_DOCUMENT', doc })
    setBusy('')
    onChange()
  }
  const wipe = async () => {
    setBusy('Wiping…')
    await sendDbRequest({ type: 'WIPE' })
    setBusy('')
    onChange()
  }
  return (
    <details style={S.dev}>
      <summary style={S.devSummary}>Developer</summary>
      <div style={S.devBody}>
        <button style={S.devBtn} onClick={seed}>
          Seed sample docs
        </button>
        <button style={S.devBtn} onClick={wipe}>
          Wipe database
        </button>
        {busy && <span style={S.count}>{busy}</span>}
      </div>
    </details>
  )
}

const styleVars = {
  '--rc-bg': '#ffffff',
  '--rc-text': '#16181d',
  '--rc-text2': '#42474f',
  '--rc-dim': '#8a9099',
  '--rc-border': '#eceef1',
  '--rc-accent': '#2f6df6',
  '--rc-chip': '#f3f4f6',
} as React.CSSProperties

const S: Record<string, React.CSSProperties> = {
  root: {
    fontFamily: 'system-ui, -apple-system, sans-serif',
    color: 'var(--rc-text)',
    background: 'var(--rc-bg)',
    padding: 14,
    boxSizing: 'border-box',
    minHeight: 200,
  },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  brand: { display: 'flex', alignItems: 'baseline', gap: 8 },
  logo: { fontSize: 17, fontWeight: 700, letterSpacing: -0.2 },
  count: { fontSize: 11, color: 'var(--rc-dim)' },
  headerActions: { display: 'flex', gap: 10, alignItems: 'center' },
  linkBtn: { fontSize: 12, color: 'var(--rc-accent)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 },
  icon: { fontSize: 15, background: 'none', border: 'none', cursor: 'pointer', lineHeight: 1, padding: 0 },
  pausedBanner: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
    background: '#fff7ed', border: '1px solid #fed7aa', color: '#9a3412',
    fontSize: 12, padding: '6px 10px', borderRadius: 6, marginBottom: 10,
  },
  quickBar: { display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap' },
  quickBtn: {
    fontSize: 11.5, padding: '5px 8px', border: '1px solid var(--rc-border)',
    borderRadius: 6, background: 'var(--rc-chip)', cursor: 'pointer',
    maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
  },
  input: {
    width: '100%', boxSizing: 'border-box', padding: '10px 12px', fontSize: 14,
    border: '1px solid var(--rc-border)', borderRadius: 8, outline: 'none',
    background: 'var(--rc-bg)', color: 'var(--rc-text)',
  },
  controls: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, margin: '8px 0 0', minHeight: 22 },
  chipRow: { display: 'flex', gap: 6, flexWrap: 'wrap' },
  filterChip: { fontSize: 11, color: 'var(--rc-text2)', background: 'var(--rc-chip)', padding: '2px 7px', borderRadius: 10 },
  sortBtn: { fontSize: 11.5, color: 'var(--rc-dim)', background: 'none', border: '1px solid var(--rc-border)', borderRadius: 6, padding: '3px 8px', cursor: 'pointer', whiteSpace: 'nowrap' },
  sortBtnOn: { color: 'var(--rc-accent)', borderColor: 'var(--rc-accent)' },
  list: { listStyle: 'none', margin: '8px 0 0', padding: 0 },
  placeholder: { padding: '28px 6px', fontSize: 13, color: 'var(--rc-dim)', lineHeight: 1.5, textAlign: 'center' },
  onboard: { padding: '6px 4px' },
  onboardLead: { fontSize: 13, color: 'var(--rc-text2)', margin: '6px 0 12px' },
  onboardList: { fontSize: 13, color: 'var(--rc-text2)', lineHeight: 1.5, paddingLeft: 18, margin: '0 0 16px' },
  primaryBtn: { fontSize: 14, fontWeight: 600, color: '#fff', background: 'var(--rc-accent)', border: 'none', borderRadius: 8, padding: '9px 16px', cursor: 'pointer', width: '100%' },
  dev: { marginTop: 14, borderTop: '1px solid var(--rc-border)', paddingTop: 8 },
  devSummary: { fontSize: 11, color: 'var(--rc-dim)', cursor: 'pointer' },
  devBody: { display: 'flex', gap: 8, alignItems: 'center', marginTop: 8, flexWrap: 'wrap' },
  devBtn: { fontSize: 12, padding: '5px 9px', border: '1px solid var(--rc-border)', borderRadius: 6, background: 'var(--rc-chip)', cursor: 'pointer' },
}
