import { useCallback, useEffect, useRef, useState } from 'react'
import { sendDbRequest } from '../../shared/messages'
import type { DbStats } from '../../shared/types'
import { useSearch } from './useSearch'
import { ResultItem } from './ResultItem'
import { SEED_DOCS } from './devSeed'

type Variant = 'panel' | 'popup'

export function SearchApp({ variant }: { variant: Variant }) {
  const { query, setQuery, results, state, error } = useSearch()
  const [stats, setStats] = useState<DbStats | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const refreshStats = useCallback(async () => {
    const res = await sendDbRequest({ type: 'STATS' })
    if (res.ok) setStats(res.result as DbStats)
  }, [])

  useEffect(() => {
    inputRef.current?.focus()
    void refreshStats()
  }, [refreshStats])

  const openPanel = async () => {
    const win = await chrome.windows.getCurrent()
    if (win.id != null) await chrome.sidePanel.open({ windowId: win.id })
    window.close()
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
        {variant === 'popup' && (
          <button style={S.linkBtn} onClick={openPanel} title="Open side panel">
            Open panel ↗
          </button>
        )}
      </header>

      <input
        ref={inputRef}
        style={S.input}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search everything you've read…"
        autoFocus
        spellCheck={false}
      />

      <Body
        query={query}
        state={state}
        error={error}
        count={results.length}
        empty={stats?.docs === 0}
      >
        <ul style={S.list}>
          {results.map((r) => (
            <ResultItem key={r.id} r={r} />
          ))}
        </ul>
      </Body>

      {variant === 'panel' && <DevPanel onChange={refreshStats} />}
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
  if (state === 'done' && count === 0)
    return <Placeholder>No matches for “{query.trim()}”.</Placeholder>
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
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  brand: { display: 'flex', alignItems: 'baseline', gap: 8 },
  logo: { fontSize: 17, fontWeight: 700, letterSpacing: -0.2 },
  count: { fontSize: 11, color: 'var(--rc-dim)' },
  linkBtn: {
    fontSize: 12,
    color: 'var(--rc-accent)',
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    padding: 0,
  },
  input: {
    width: '100%',
    boxSizing: 'border-box',
    padding: '10px 12px',
    fontSize: 14,
    border: '1px solid var(--rc-border)',
    borderRadius: 8,
    outline: 'none',
    background: 'var(--rc-bg)',
    color: 'var(--rc-text)',
  },
  list: { listStyle: 'none', margin: '8px 0 0', padding: 0 },
  placeholder: {
    padding: '28px 6px',
    fontSize: 13,
    color: 'var(--rc-dim)',
    lineHeight: 1.5,
    textAlign: 'center',
  },
  dev: { marginTop: 14, borderTop: '1px solid var(--rc-border)', paddingTop: 8 },
  devSummary: { fontSize: 11, color: 'var(--rc-dim)', cursor: 'pointer' },
  devBody: { display: 'flex', gap: 8, alignItems: 'center', marginTop: 8, flexWrap: 'wrap' },
  devBtn: {
    fontSize: 12,
    padding: '5px 9px',
    border: '1px solid var(--rc-border)',
    borderRadius: 6,
    background: 'var(--rc-chip)',
    cursor: 'pointer',
  },
}
