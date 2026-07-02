import { useCallback, useEffect, useState } from 'react'
import {
  getSettings,
  onSettingsChanged,
  updateSettings,
  type Settings,
} from '../../shared/settings'

/** Live settings, kept in sync via chrome.storage change events. */
export function useSettings() {
  const [settings, setSettings] = useState<Settings | null>(null)

  useEffect(() => {
    let mounted = true
    void getSettings().then((s) => mounted && setSettings(s))
    const off = onSettingsChanged((s) => setSettings(s))
    return () => {
      mounted = false
      off()
    }
  }, [])

  const update = useCallback((patch: Partial<Settings>) => {
    void updateSettings(patch)
  }, [])

  return { settings, update }
}
