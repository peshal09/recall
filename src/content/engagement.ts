// Tracks active reading time and scroll depth for an indexed page, and reports
// deltas to the DB worker (which bumps dwell_ms and last_scroll_frac). "Active"
// = tab visible AND focused AND the user isn't idle. Flushed periodically and on
// tab-hide so we don't depend on unreliable unload events.

import { sendEngagement } from '../shared/messages'

const IDLE_MS = 60_000
const FLUSH_INTERVAL_MS = 20_000
const MIN_DWELL_DELTA_MS = 1_000
const MIN_SCROLL_DELTA = 0.05

interface State {
  url: string
  activeMs: number
  lastTs: number
  active: boolean
  idle: boolean
  maxScroll: number
  sentDwell: number
  sentScroll: number
}

let s: State | null = null
let installed = false
let flushTimer: ReturnType<typeof setInterval> | undefined
let idleTimer: ReturnType<typeof setTimeout> | undefined

function computeScroll(): number {
  const full = document.documentElement.scrollHeight
  if (full <= window.innerHeight) return 1
  return Math.min(1, (window.scrollY + window.innerHeight) / full)
}

function isVisibleFocused(): boolean {
  return document.visibilityState === 'visible' && document.hasFocus()
}

function accumulate(): void {
  if (!s) return
  const t = Date.now()
  if (s.active) s.activeMs += t - s.lastTs
  s.lastTs = t
}

function setActive(active: boolean): void {
  if (!s) return
  accumulate()
  s.active = active && !s.idle
}

function recomputeActive(): void {
  setActive(isVisibleFocused())
}

function onScroll(): void {
  if (s) s.maxScroll = Math.max(s.maxScroll, computeScroll())
}

function markInteracted(): void {
  if (!s) return
  if (s.idle) {
    s.idle = false
    recomputeActive()
  }
  clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    if (s) {
      s.idle = true
      setActive(false)
    }
  }, IDLE_MS)
}

function flush(): void {
  if (!s) return
  accumulate()
  s.maxScroll = Math.max(s.maxScroll, computeScroll())
  const dwellDelta = s.activeMs - s.sentDwell
  const scrollDelta = s.maxScroll - s.sentScroll
  if (dwellDelta >= MIN_DWELL_DELTA_MS || scrollDelta >= MIN_SCROLL_DELTA) {
    s.sentDwell = s.activeMs
    s.sentScroll = s.maxScroll
    void sendEngagement(s.url, Math.max(0, dwellDelta), s.maxScroll)
  }
}

function onVisibility(): void {
  recomputeActive()
  if (document.visibilityState === 'hidden') flush()
}

function installListeners(): void {
  if (installed) return
  installed = true
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('focus', recomputeActive)
  window.addEventListener('blur', recomputeActive)
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('pagehide', flush)
  for (const evt of ['mousemove', 'keydown', 'scroll', 'click'] as const) {
    window.addEventListener(evt, markInteracted, { passive: true })
  }
  flushTimer = setInterval(flush, FLUSH_INTERVAL_MS)
}

/** Begin tracking a freshly indexed page. Finalizes the previous page first
 *  (used across SPA route changes). */
export function trackEngagement(url: string): void {
  if (s) flush()
  s = {
    url,
    activeMs: 0,
    lastTs: Date.now(),
    active: isVisibleFocused(),
    idle: false,
    maxScroll: computeScroll(),
    sentDwell: 0,
    sentScroll: 0,
  }
  installListeners()
  markInteracted()
  void flushTimer // referenced to keep the interval handle alive
}
