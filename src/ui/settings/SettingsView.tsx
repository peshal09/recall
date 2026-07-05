import { useEffect, useState } from 'react'
import { domainOf } from '../../shared/url'
import { isPausedNow } from '../../shared/gate'
import { CATEGORIES } from '../../shared/sensitive-lists'
import { sendDbRequest } from '../../shared/messages'
import type { DbStats, ReadingStats } from '../../shared/types'
import type { SensitiveCategory, Settings } from '../../shared/settings'
import { useSettings } from './useSettings'
import { runBackfill } from './backfill'

const RETENTION_OPTIONS = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 365, label: '1 year' },
  { days: 0, label: 'Keep forever' },
]

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`
}

const CATEGORY_LABELS: Record<SensitiveCategory, string> = {
  banking: 'Banking & finance',
  health: 'Health & medical',
  gov: 'Government & tax',
  webmail: 'Webmail',
  adult: 'Adult content',
}

export function SettingsView({ onClose }: { onClose: () => void }) {
  const { settings, update } = useSettings()
  if (!settings) return null
  const paused = isPausedNow(settings, Date.now())

  const pauseFor = (mins: number) =>
    update({ paused: false, pausedUntil: Date.now() + mins * 60_000 })
  const pauseUntilTomorrow = () => {
    const d = new Date()
    d.setHours(24, 0, 0, 0)
    update({ paused: false, pausedUntil: d.getTime() })
  }

  return (
    <div style={S.wrap}>
      <div style={S.head}>
        <strong style={S.title}>Settings</strong>
        <button style={S.close} onClick={onClose}>
          ✕
        </button>
      </div>

      <Section title="Indexing">
        <label style={S.toggle}>
          <input
            type="checkbox"
            checked={settings.paused}
            onChange={(e) => update({ paused: e.target.checked, pausedUntil: 0 })}
          />
          Pause all indexing
        </label>
        {!settings.paused && (
          <div style={S.btnRow}>
            <button style={S.chip} onClick={() => pauseFor(30)}>
              Pause 30m
            </button>
            <button style={S.chip} onClick={() => pauseFor(60)}>
              Pause 1h
            </button>
            <button style={S.chip} onClick={pauseUntilTomorrow}>
              Until tomorrow
            </button>
          </div>
        )}
        {paused && (
          <div style={S.note}>
            Paused{settings.pausedUntil > Date.now() ? ' (timed)' : ''}.{' '}
            <button
              style={S.linkBtn}
              onClick={() => update({ paused: false, pausedUntil: 0 })}
            >
              Resume
            </button>
          </div>
        )}
      </Section>

      <Section title="Privacy exclusions">
        <p style={S.note}>
          Recall never indexes pages with a password field. It also auto-skips
          these categories:
        </p>
        {CATEGORIES.map((c) => (
          <label key={c} style={S.toggle}>
            <input
              type="checkbox"
              checked={settings.sensitiveCategories[c]}
              onChange={(e) =>
                update({
                  sensitiveCategories: {
                    ...settings.sensitiveCategories,
                    [c]: e.target.checked,
                  },
                })
              }
            />
            {CATEGORY_LABELS[c]}
          </label>
        ))}
      </Section>

      <Section title="Never index these sites">
        <DomainList
          domains={settings.blocklist}
          onChange={(blocklist) => update({ blocklist })}
          placeholder="example.com"
        />
      </Section>

      <Section title="Always allow (override auto-skip)">
        <DomainList
          domains={settings.allowlist}
          onChange={(allowlist) => update({ allowlist })}
          placeholder="news.example.com"
        />
      </Section>

      <Section title="Redaction">
        <label style={S.toggle}>
          <input
            type="checkbox"
            checked={settings.redactEmails}
            onChange={(e) => update({ redactEmails: e.target.checked })}
          />
          Also scrub email addresses from stored text
        </label>
        <p style={S.note}>
          Card numbers, SSNs, and long digit runs are always removed before
          storage.
        </p>
      </Section>

      <StorageSection settings={settings} update={update} />
      <ForgetSection />
      <StatsSection />
      <DataSection />
    </div>
  )
}

function ForgetSection() {
  const [msg, setMsg] = useState('')
  const forget = async (scope: 'last15' | 'today') => {
    const res = await sendDbRequest({ type: 'FORGET', scope })
    if (res.ok) setMsg(`Forgot ${(res.result as { deleted: number }).deleted} page(s).`)
  }
  return (
    <Section title="Forget">
      <p style={S.note}>Un-record pages Recall already stored.</p>
      <div style={S.btnRow}>
        <button style={S.chip} onClick={() => forget('last15')}>
          Last 15 min
        </button>
        <button style={S.chip} onClick={() => forget('today')}>
          Today
        </button>
        {msg && <span style={S.note}>{msg}</span>}
      </div>
      <p style={S.note}>
        Forget a specific page or site from the toolbar popup while you’re on it.
      </p>
    </Section>
  )
}

function fmtDuration(ms: number): string {
  const min = Math.round(ms / 60_000)
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  return `${h}h ${min % 60}m`
}

function StatsSection() {
  const [stats, setStats] = useState<ReadingStats | null>(null)
  useEffect(() => {
    void sendDbRequest({ type: 'READING_STATS' }).then(
      (r) => r.ok && setStats(r.result as ReadingStats),
    )
  }, [])
  if (!stats) return null
  return (
    <Section title="Reading stats">
      <p style={S.note}>
        <strong>{stats.thisWeek}</strong> page{stats.thisWeek === 1 ? '' : 's'} this week ·{' '}
        <strong>{stats.total}</strong> total · {fmtDuration(stats.totalDwellMs)} of reading
        tracked
      </p>
      {stats.topDomains.length > 0 && (
        <ul style={S.domainList}>
          {stats.topDomains.map((d) => (
            <li key={d.domain} style={S.domainItem}>
              <span>{d.domain}</span>
              <span style={S.note}>{d.count}</span>
            </li>
          ))}
        </ul>
      )}
      <p style={S.note}>Computed locally. Never sent anywhere.</p>
    </Section>
  )
}

function DataSection() {
  const [msg, setMsg] = useState('')

  const exportJson = async () => {
    const res = await sendDbRequest({ type: 'EXPORT' })
    if (!res.ok) return
    const blob = new Blob([JSON.stringify(res.result, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `recall-export-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const backfill = async () => {
    setMsg('Importing…')
    try {
      const { imported, skipped } = await runBackfill()
      setMsg(`Imported ${imported}, skipped ${skipped}.`)
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Backfill failed')
    }
  }

  return (
    <Section title="Your data">
      <div style={S.btnRow}>
        <button style={S.chip} onClick={exportJson}>
          Export JSON
        </button>
        <button style={S.chip} onClick={backfill}>
          Import bookmarks & history
        </button>
      </div>
      {msg && <p style={S.note}>{msg}</p>}
      <p style={S.note}>
        Backfill imports existing bookmarks and recent history (title-only) so
        search isn’t empty on day one. Requires bookmarks/history permission.
      </p>
    </Section>
  )
}

function StorageSection({
  settings,
  update,
}: {
  settings: Settings
  update: (patch: Partial<Settings>) => void
}) {
  const [stats, setStats] = useState<DbStats | null>(null)
  const load = () =>
    sendDbRequest({ type: 'STATS' }).then((r) => r.ok && setStats(r.result as DbStats))
  useEffect(() => {
    void load()
    // The side panel persists while the user keeps browsing, so refetch the count
    // whenever this view regains focus/visibility (the popup remounts on open).
    const onActive = () => {
      if (document.visibilityState === 'visible') void load()
    }
    window.addEventListener('focus', onActive)
    document.addEventListener('visibilitychange', onActive)
    return () => {
      window.removeEventListener('focus', onActive)
      document.removeEventListener('visibilitychange', onActive)
    }
  }, [])

  const wipe = async () => {
    if (!confirm('Delete everything Recall has indexed? This cannot be undone.')) return
    await sendDbRequest({ type: 'WIPE' })
    void load()
  }

  return (
    <Section title="Storage">
      <p style={S.note}>
        {stats ? (
          <>
            <strong>{stats.docs.toLocaleString()}</strong> page
            {stats.docs === 1 ? '' : 's'} · {formatBytes(stats.bytes)} of text
            {stats.usage != null && <> · {formatBytes(stats.usage)} on disk</>}
          </>
        ) : (
          'Loading…'
        )}
      </p>

      <label style={S.toggle}>
        Keep pages for
        <select
          value={settings.retentionDays}
          onChange={(e) => update({ retentionDays: Number(e.target.value) })}
          style={S.select}
        >
          {RETENTION_OPTIONS.map((o) => (
            <option key={o.days} value={o.days}>
              {o.label}
            </option>
          ))}
        </select>
      </label>

      <div style={S.btnRow}>
        <button style={{ ...S.chip, color: '#b42318' }} onClick={wipe}>
          Wipe all data
        </button>
      </div>
    </Section>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={S.section}>
      <h3 style={S.h3}>{title}</h3>
      {children}
    </section>
  )
}

function DomainList({
  domains,
  onChange,
  placeholder,
}: {
  domains: string[]
  onChange: (d: string[]) => void
  placeholder: string
}) {
  const [input, setInput] = useState('')
  const add = () => {
    const d = domainOf(input.includes('://') ? input : `https://${input.trim()}`)
    if (d && !domains.includes(d)) onChange([...domains, d])
    setInput('')
  }
  return (
    <div>
      <div style={S.btnRow}>
        <input
          style={S.smallInput}
          value={input}
          placeholder={placeholder}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
        />
        <button style={S.chip} onClick={add}>
          Add
        </button>
      </div>
      {domains.length === 0 ? (
        <p style={S.note}>None yet.</p>
      ) : (
        <ul style={S.domainList}>
          {domains.map((d) => (
            <li key={d} style={S.domainItem}>
              <span>{d}</span>
              <button
                style={S.linkBtn}
                onClick={() => onChange(domains.filter((x) => x !== d))}
              >
                remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

const S: Record<string, React.CSSProperties> = {
  wrap: { marginTop: 8 },
  head: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 15 },
  close: { border: 'none', background: 'none', cursor: 'pointer', fontSize: 14, color: 'var(--rc-dim)' },
  section: { marginTop: 14, borderTop: '1px solid var(--rc-border)', paddingTop: 10 },
  h3: { margin: '0 0 8px', fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.4, color: 'var(--rc-dim)' },
  toggle: { display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, margin: '6px 0', cursor: 'pointer' },
  btnRow: { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', margin: '6px 0' },
  chip: { fontSize: 12, padding: '5px 9px', border: '1px solid var(--rc-border)', borderRadius: 6, background: 'var(--rc-chip)', cursor: 'pointer' },
  linkBtn: { fontSize: 12, color: 'var(--rc-accent)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 },
  note: { fontSize: 12, color: 'var(--rc-dim)', lineHeight: 1.4, margin: '4px 0' },
  smallInput: { flex: 1, padding: '6px 8px', fontSize: 13, border: '1px solid var(--rc-border)', borderRadius: 6 },
  select: { padding: '4px 6px', fontSize: 13, border: '1px solid var(--rc-border)', borderRadius: 6 },
  domainList: { listStyle: 'none', margin: '6px 0 0', padding: 0 },
  domainItem: { display: 'flex', justifyContent: 'space-between', fontSize: 13, padding: '4px 0' },
}
