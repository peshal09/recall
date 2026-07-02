// Small cross-context handoffs via chrome.storage.session (cleared on browser
// close, trusted contexts only — no content-script access needed).
//
// - pendingQuery: a search string the omnibox / context menu / hotkey wants the
//   side panel or popup to run on open.

const QUERY_KEY = 'pendingQuery'

export async function setPendingQuery(query: string): Promise<void> {
  await chrome.storage.session.set({ [QUERY_KEY]: query })
}

/** Read and clear the pending query (one-shot). */
export async function getPendingQuery(): Promise<string | null> {
  const r = await chrome.storage.session.get(QUERY_KEY)
  const q = r[QUERY_KEY] as string | undefined
  if (q) await chrome.storage.session.remove(QUERY_KEY)
  return q ?? null
}
