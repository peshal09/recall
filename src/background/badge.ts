// Toolbar badge: reflects the global pause state. Per-tab "sensitive skip" badges
// are set directly in the service worker on STATUS messages.

import { getSettings } from '../shared/settings'
import { isPausedNow } from '../shared/gate'

export async function refreshGlobalBadge(): Promise<void> {
  const settings = await getSettings()
  const paused = isPausedNow(settings, Date.now())
  await chrome.action.setBadgeText({ text: paused ? '⏸' : '' })
  await chrome.action.setBadgeBackgroundColor({ color: '#6b7280' })
  await chrome.action.setTitle({
    title: paused ? 'Recall — paused' : 'Recall',
  })
}
