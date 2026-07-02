// Service worker: stateless router + offscreen lifecycle + toolbar badge. Holds
// NO DB handle; can be killed anytime. Also re-checks the privacy gate before any
// write (defense-in-depth alongside the content-script check).

import type { DbRequest, DbResponse, RuntimeMessage } from '../shared/messages'
import { getSettings, onSettingsChanged } from '../shared/settings'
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
