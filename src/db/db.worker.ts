// The ONLY place SQLite is instantiated at runtime. Runs as a dedicated module
// worker spawned by the offscreen document. Uses @sqlite.org/sqlite-wasm with
// the OPFS SAHPool VFS (durable, no COOP/COEP headers). Never run this in the SW.
//
// All SQL logic lives in ./queries.ts (VFS-agnostic, unit-tested in Node).

import sqlite3InitModule from '@sqlite.org/sqlite-wasm'
import {
  createSchema,
  exportAll,
  forget,
  prune,
  readingStats,
  search,
  stats,
  updateEngagement,
  upsertDocument,
  wipe,
  type OoDb,
} from './queries'
import type { DbRequest, DbResponse, WorkerRequest } from '../shared/messages'

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null
  postMessage(msg: unknown): void
}

let db: OoDb
let initPromise: Promise<void> | null = null

async function ensureReady(): Promise<void> {
  if (!initPromise) initPromise = init()
  await initPromise
}

async function init(): Promise<void> {
  const initModule = sqlite3InitModule as (cfg?: unknown) => Promise<unknown>
  const sqlite3 = (await initModule({
    print: (...a: unknown[]) => console.log('[sqlite]', ...a),
    printErr: (...a: unknown[]) => console.error('[sqlite]', ...a),
  })) as any
  // Durable OPFS-backed storage via the Storage Access Handle Pool VFS.
  const poolUtil = await sqlite3.installOpfsSAHPoolVfs({
    name: 'recall-opfs',
    initialCapacity: 8,
  })
  db = new poolUtil.OpfsSAHPoolDb('/recall.sqlite3') as OoDb
  createSchema(db)
  console.log('[recall] DB ready (OPFS SAHPool)')
}

async function handle(request: DbRequest): Promise<DbResponse> {
  await ensureReady()
  switch (request.type) {
    case 'PING':
      return { ok: true, result: 'pong' }
    case 'UPSERT_DOCUMENT':
      return { ok: true, result: await upsertDocument(db, request.doc) }
    case 'SEARCH':
      return { ok: true, result: search(db, request.query, request.filters) }
    case 'UPDATE_ENGAGEMENT':
      return {
        ok: true,
        result: await updateEngagement(db, request.url, request.dwellMs, request.scrollFrac),
      }
    case 'STATS': {
      const base = stats(db)
      let usage: number | undefined
      let quota: number | undefined
      try {
        const est = await navigator.storage.estimate()
        usage = est.usage
        quota = est.quota
      } catch {
        /* StorageManager unavailable — text-bytes estimate still returned */
      }
      return { ok: true, result: { ...base, usage, quota } }
    }
    case 'PRUNE':
      return { ok: true, result: prune(db, request.olderThanMs) }
    case 'READING_STATS':
      return { ok: true, result: readingStats(db) }
    case 'EXPORT':
      return { ok: true, result: exportAll(db) }
    case 'FORGET':
      return { ok: true, result: await forget(db, request.scope, request.value) }
    case 'WIPE':
      return { ok: true, result: wipe(db) }
    default:
      return {
        ok: false,
        error: `Unknown request: ${(request as { type: string }).type}`,
      }
  }
}

ctx.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const { id, request } = e.data
  handle(request)
    .then((response) => ctx.postMessage({ id, response }))
    .catch((err) =>
      ctx.postMessage({
        id,
        response: {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        },
      }),
    )
}
