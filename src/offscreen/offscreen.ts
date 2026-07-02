// Offscreen document: hosts the dedicated DB worker and proxies messages
// between chrome.runtime (from the service worker) and the worker. Holds no
// business logic — just correlation of request ids.

import type {
  DbResponse,
  RuntimeMessage,
  WorkerRequest,
  WorkerResponse,
} from '../shared/messages'

const worker = new Worker(new URL('../db/db.worker.ts', import.meta.url), {
  type: 'module',
})

let nextId = 1
const pending = new Map<number, (r: DbResponse) => void>()

worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
  const { id, response } = e.data
  const resolve = pending.get(id)
  if (resolve) {
    pending.delete(id)
    resolve(response)
  }
}

worker.onerror = (e) => {
  console.error('[recall] DB worker error:', e.message)
}

function callWorker(request: WorkerRequest['request']): Promise<DbResponse> {
  return new Promise((resolve) => {
    const id = nextId++
    pending.set(id, resolve)
    worker.postMessage({ id, request } satisfies WorkerRequest)
  })
}

chrome.runtime.onMessage.addListener((msg: RuntimeMessage, _sender, sendResponse) => {
  if (msg?.target !== 'offscreen') return // not for us
  callWorker(msg.request).then(sendResponse)
  return true // async response
})
