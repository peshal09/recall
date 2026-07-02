// User settings, persisted in chrome.storage.local. Pure types + defaults live
// here; the gate logic that consumes them is in gate.ts (unit-tested).

export type SensitiveCategory = 'banking' | 'health' | 'gov' | 'webmail' | 'adult'

export interface Settings {
  paused: boolean // global manual pause
  pausedUntil: number // epoch ms; 0 = not timed-paused
  blocklist: string[] // domains the user chose never to index
  allowlist: string[] // domains force-allowed past sensitive detection
  sensitiveCategories: Record<SensitiveCategory, boolean>
  redactEmails: boolean // also scrub email addresses (off by default)
}

export const DEFAULT_SETTINGS: Settings = {
  paused: false,
  pausedUntil: 0,
  blocklist: [],
  allowlist: [],
  sensitiveCategories: {
    banking: true,
    health: true,
    gov: true,
    webmail: true,
    adult: true,
  },
  redactEmails: false,
}

const KEY = 'settings'

function merge(raw: Partial<Settings> | undefined): Settings {
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    sensitiveCategories: {
      ...DEFAULT_SETTINGS.sensitiveCategories,
      ...raw?.sensitiveCategories,
    },
  }
}

export async function getSettings(): Promise<Settings> {
  const raw = await chrome.storage.local.get(KEY)
  return merge(raw[KEY] as Partial<Settings> | undefined)
}

export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = merge({ ...(await getSettings()), ...patch })
  await chrome.storage.local.set({ [KEY]: next })
  return next
}

export function onSettingsChanged(cb: (s: Settings) => void): () => void {
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    area: string,
  ) => {
    if (area === 'local' && changes[KEY])
      cb(merge(changes[KEY].newValue as Partial<Settings> | undefined))
  }
  chrome.storage.onChanged.addListener(listener)
  return () => chrome.storage.onChanged.removeListener(listener)
}
