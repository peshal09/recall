import { relativeTime } from '../../shared/time'
import { setResumeTarget } from '../../shared/resume'
import { highlightSnippet } from './highlight'
import type { SearchResult } from '../../shared/types'

export function ResultItem({ r }: { r: SearchResult }) {
  const open = async (e: React.MouseEvent) => {
    e.preventDefault()
    // Resume where you left off: if we tracked a meaningful scroll depth, ask the
    // opened page to scroll back there.
    if (r.lastScrollFrac > 0.05) await setResumeTarget(r.url, r.lastScrollFrac)
    void chrome.tabs.create({ url: r.url })
  }
  return (
    <li style={S.item}>
      <a href={r.url} onClick={open} style={S.title}>
        {r.title || r.url}
      </a>
      <div style={S.meta}>
        <span style={S.domain}>{r.domain}</span>
        <span>·</span>
        <span>{relativeTime(r.visitedAt)}</span>
      </div>
      <div
        style={S.snippet}
        dangerouslySetInnerHTML={{ __html: highlightSnippet(r.snippet) }}
      />
    </li>
  )
}

const S: Record<string, React.CSSProperties> = {
  item: {
    padding: '10px 0',
    borderTop: '1px solid var(--rc-border)',
  },
  title: {
    fontSize: 14,
    fontWeight: 600,
    color: 'var(--rc-accent)',
    textDecoration: 'none',
    lineHeight: 1.3,
    cursor: 'pointer',
  },
  meta: {
    display: 'flex',
    gap: 6,
    alignItems: 'center',
    fontSize: 11,
    color: 'var(--rc-dim)',
    margin: '3px 0 4px',
  },
  domain: { color: 'var(--rc-dim)' },
  snippet: { fontSize: 12.5, color: 'var(--rc-text2)', lineHeight: 1.45 },
}
