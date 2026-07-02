// "Resume where you left off": when a result is opened, stash the target scroll
// fraction. The content script on the opened page reads it and scrolls there.
// Uses chrome.storage.local (content scripts can't read the session area).

import { normalizeUrl } from './url'

const KEY = 'resumeTarget'
const TTL_MS = 60_000

interface ResumeTarget {
  url: string
  frac: number
  ts: number
}

export async function setResumeTarget(url: string, frac: number): Promise<void> {
  await chrome.storage.local.set({ [KEY]: { url, frac, ts: Date.now() } as ResumeTarget })
}

/** If a fresh resume target matches this url, return its fraction and clear it. */
export async function takeResumeFor(url: string): Promise<number | null> {
  const r = await chrome.storage.local.get(KEY)
  const t = r[KEY] as ResumeTarget | undefined
  if (!t) return null
  const fresh = Date.now() - t.ts < TTL_MS
  const matches = normalizeUrl(t.url) === normalizeUrl(url)
  if (fresh && matches) {
    await chrome.storage.local.remove(KEY)
    return t.frac
  }
  if (!fresh) await chrome.storage.local.remove(KEY)
  return null
}
