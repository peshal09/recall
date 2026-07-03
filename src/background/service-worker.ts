// Service worker: stateless router + offscreen lifecycle + toolbar badge. Holds
// NO DB handle; can be killed anytime. Also re-checks the privacy gate before any
// write (defense-in-depth alongside the content-script check).

import type { DbRequest, DbResponse, RuntimeMessage } from '../shared/messages'
import type { SearchResult } from '../shared/types'
import { getSettings, onSettingsChanged } from '../shared/settings'
import { setPendingQuery } from '../shared/handoff'
import { refreshGlobalBadge } from './badge'
import { shouldIndex } from '../shared/gate'

const OFFSCREEN_PATH = 'src/offscreen/offscreen.html'
let creating: Promise<void> | null = null

async function ensureOffscreen(): Promise<void> {
  if (await chrome.offscreen.hasDocument()) return
  if (creating) {
    await creating
    return
  }
  creating = chrome.offscreen
    .createDocument({
      url: OFFSCREEN_PATH,
      reasons: [chrome.offscreen.Reason.WORKERS],
      justification:
        'Hosts the SQLite (WASM/OPFS) worker that stores and searches page text locally.',
    })
    .catch((err) => {
      if (!String(err).includes('single offscreen')) throw err
    })
    .finally(() => {
      creating = null
    })
  await creating
}

async function forwardToWorker(request: DbRequest): Promise<DbResponse> {
  await ensureOffscreen()
  return (await chrome.runtime.sendMessage({
    target: 'offscreen',
    request,
  })) as DbResponse
}

chrome.runtime.onMessage.addListener((msg: RuntimeMessage, sender, sendResponse) => {
  if (msg?.target !== 'sw') return

  // Badge status updates from the content script (sensitive-page skips).
  if (msg.kind === 'STATUS') {
    const tabId = sender.tab?.id
    if (tabId != null && msg.state === 'skipped-sensitive') {
      chrome.action.setBadgeText({ tabId, text: '🔒' })
      chrome.action.setBadgeBackgroundColor({ tabId, color: '#6b7280' })
      chrome.action.setTitle({ tabId, title: 'Recall — skipped (sensitive page)' })
    }
    sendResponse({ ok: true, result: null })
    return true
  }

  ;(async () => {
    try {
      if (msg.kind === 'INDEX_PAGE') {
        const tabId = sender.tab?.id
        if (sender.tab?.incognito) {
          sendResponse({ ok: true, result: { status: 'skipped', id: -1 } })
          return
        }
        // Re-run the gate without DOM signals as a server-side backstop.
        const settings = await getSettings()
        const decision = shouldIndex({ url: msg.page.url, settings })
        if (!decision.index) {
          if (tabId != null && decision.reason.startsWith('sensitive')) {
            chrome.action.setBadgeText({ tabId, text: '🔒' })
          }
          sendResponse({ ok: true, result: { status: 'skipped', id: -1 } })
          return
        }
        const response = await forwardToWorker({
          type: 'UPSERT_DOCUMENT',
          doc: { ...msg.page, redactEmails: settings.redactEmails },
        })
        if (tabId != null) {
          chrome.action.setBadgeText({ tabId, text: '' })
          chrome.action.setTitle({ tabId, title: 'Recall — indexing' })
        }
        sendResponse(response)
        return
      }

      sendResponse(await forwardToWorker(msg.request))
    } catch (err) {
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      } satisfies DbResponse)
    }
  })()

  return true
})

// --- Retention: prune docs past the retention window on a schedule ---------
const PRUNE_ALARM = 'recall-prune'
const DAY_MS = 86_400_000

async function runPrune(): Promise<void> {
  const settings = await getSettings()
  if (!settings.retentionDays || settings.retentionDays <= 0) return // keep forever
  try {
    await forwardToWorker({ type: 'PRUNE', olderThanMs: settings.retentionDays * DAY_MS })
  } catch (err) {
    console.debug('[recall] prune failed:', err)
  }
}

function ensurePruneAlarm(): void {
  chrome.alarms.create(PRUNE_ALARM, { periodInMinutes: 360 }) // every 6h
}

chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === PRUNE_ALARM) void runPrune()
})

// Startup wiring: badge + prune alarm, and an immediate prune pass.
function init(): void {
  ensurePruneAlarm()
  void refreshGlobalBadge()
  void runPrune()
}
chrome.runtime.onInstalled.addListener(init)
chrome.runtime.onStartup.addListener(init)
init()
onSettingsChanged(() => void refreshGlobalBadge())

// --- Habit layer: omnibox, hotkey, context menu ----------------------------
// chrome.sidePanel.open() must be called synchronously within a user gesture —
// no awaits before it, or the gesture is lost. Callers pass a windowId they
// already have (from the event's tab); openPanelForCurrentWindow is the
// best-effort fallback for events that don't carry one (omnibox).
function openPanelForWindow(windowId: number | undefined): void {
  if (windowId != null) void chrome.sidePanel?.open?.({ windowId })
}
function openPanelForCurrentWindow(): void {
  void chrome.windows.getCurrent().then((w) => openPanelForWindow(w.id))
}

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// Address-bar keyword: type "r " then a query for inline Recall results.
chrome.omnibox?.setDefaultSuggestion({
  description: 'Search Recall — your privately indexed reading',
})
chrome.omnibox?.onInputChanged.addListener((text, suggest) => {
  const q = text.trim()
  if (!q) return
  void forwardToWorker({ type: 'SEARCH', query: q }).then((res) => {
    if (!res.ok) return
    const hits = res.result as SearchResult[]
    suggest(
      hits.slice(0, 6).map((h) => ({
        content: h.url,
        description: xmlEscape(`${h.title || h.url}  —  ${h.domain}`),
      })),
    )
  })
})
chrome.omnibox?.onInputEntered.addListener((text) => {
  if (/^https?:\/\//.test(text)) {
    void chrome.tabs.update({ url: text })
  } else {
    // No window in this event; queue the query and best-effort open. The panel
    // picks up the query via a storage-change subscription whether or not it was
    // already open.
    void setPendingQuery(text)
    openPanelForCurrentWindow()
  }
})

// Global hotkey → open the side panel (open synchronously with the event's tab).
chrome.commands?.onCommand.addListener((cmd, tab) => {
  if (cmd !== 'open-recall') return
  if (tab?.windowId != null) openPanelForWindow(tab.windowId)
  else openPanelForCurrentWindow()
})

// Right-click selection → search Recall for it.
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'recall-search',
      title: 'Search Recall for “%s”',
      contexts: ['selection'],
    })
  })
})
chrome.contextMenus?.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'recall-search' && info.selectionText) {
    openPanelForWindow(tab?.windowId) // sync open within the gesture
    void setPendingQuery(info.selectionText) // panel reads it via storage change
  }
})
