import { defineManifest } from '@crxjs/vite-plugin'
import pkg from './package.json'

// MV3 manifest. Permissions kept minimal and purpose-scoped; the one broad ask
// (host/content-script access) is used only to read page text locally for the
// index. offscreen is required to host the SQLite/OPFS worker.
export default defineManifest({
  manifest_version: 3,
  name: 'Recall',
  version: pkg.version,
  description:
    'Local, private, non-AI full-text search of everything you read. Nothing ever leaves your machine.',
  icons: {
    16: 'icons/icon16.png',
    32: 'icons/icon32.png',
    48: 'icons/icon48.png',
    128: 'icons/icon128.png',
  },
  action: {
    default_popup: 'src/ui/popup.html',
    default_title: 'Recall',
    default_icon: {
      16: 'icons/icon16.png',
      32: 'icons/icon32.png',
    },
  },
  side_panel: {
    default_path: 'src/ui/sidepanel.html',
  },
  background: {
    service_worker: 'src/background/service-worker.ts',
    type: 'module',
  },
  permissions: ['storage', 'alarms', 'offscreen', 'sidePanel', 'activeTab', 'contextMenus'],
  // Requested only if the user turns on day-one backfill.
  optional_permissions: ['bookmarks', 'history'],
  omnibox: { keyword: 'r' },
  commands: {
    'open-recall': {
      suggested_key: { default: 'Ctrl+Shift+K', mac: 'Command+Shift+K' },
      description: 'Open Recall search',
    },
  },
  // The one broad ask: read page text locally to index it for search. Runs on
  // the top frame at idle; extraction + gating happen in the content script.
  content_scripts: [
    {
      matches: ['http://*/*', 'https://*/*'],
      js: ['src/content/extract.content.ts'],
      run_at: 'document_idle',
      all_frames: false,
    },
  ],
  // MV3's default CSP forbids WASM compilation; sqlite-wasm needs this.
  content_security_policy: {
    extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
  },
})
