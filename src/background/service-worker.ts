// Service worker: pure router + offscreen lifecycle. Holds NO state and NO DB
// handle — it can be killed at any moment (plan §2). Its only jobs: (re)create
// the offscreen document on demand and forward DB requests to it.

import type { DbRequest, DbResponse, RuntimeMessage } from '../shared/messages'

const OFFSCREEN_PATH = 'src/offscreen/offscreen.html'

let creating: Promise<void> | null = null

async function ensureOffscreen(): Promise<void> {
  // Only one offscreen document may exist; guard creation.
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
      // Racing another create() can reject with "already exists" — tolerate it.
      if (!String(err).includes('single offscreen')) throw err
    })
    .finally(() => {
      creating = null
    })
  await creating
}

chrome.runtime.onMessage.addListener((msg: RuntimeMessage, sender, sendResponse) => {
  if (msg?.target !== 'sw') return // ignore offscreen-targeted traffic

  ;(async () => {
    try {
      let request: DbRequest
      if (msg.kind === 'INDEX_PAGE') {
        // Incognito is never indexed (structural gate; content script also checks).
        if (sender.tab?.incognito) {
          sendResponse({ ok: true, result: { status: 'skipped', id: -1 } } satisfies DbResponse)
          return
        }
        request = { type: 'UPSERT_DOCUMENT', doc: msg.page }
      } else {
        request = msg.request
      }

      await ensureOffscreen()
      const response: DbResponse = await chrome.runtime.sendMessage({
        target: 'offscreen',
        request,
      })
      sendResponse(response)
    } catch (err) {
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      } satisfies DbResponse)
    }
  })()

  return true // async response
})
