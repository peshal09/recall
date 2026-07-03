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

/** Subscribe to pending queries written while the UI is already open. Returns an
 *  unsubscribe fn. Clears the key after delivering. */
export function onPendingQuery(cb: (query: string) => void): () => void {
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    area: string,
  ) => {
    const q = changes[QUERY_KEY]?.newValue as string | undefined
    if (area === 'session' && q) {
      cb(q)
      void chrome.storage.session.remove(QUERY_KEY)
    }
  }
  chrome.storage.onChanged.addListener(listener)
  return () => chrome.storage.onChanged.removeListener(listener)
}
