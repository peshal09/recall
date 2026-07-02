import { defineManifest } from '@crxjs/vite-plugin'
import pkg from './package.json'

// MV3 manifest. Permissions kept minimal for M1: no host/content-script access yet
// (that arrives in M2). offscreen is required to host the SQLite/OPFS worker.
export default defineManifest({
  manifest_version: 3,
  name: 'Recall',
  version: pkg.version,
  description:
    'Local, private, non-AI full-text search of everything you read. Nothing ever leaves your machine.',
  action: {
    default_popup: 'src/ui/popup.html',
    default_title: 'Recall',
  },
  side_panel: {
    default_path: 'src/ui/sidepanel.html',
  },
  background: {
    service_worker: 'src/background/service-worker.ts',
    type: 'module',
  },
  permissions: ['storage', 'alarms', 'offscreen', 'sidePanel', 'activeTab'],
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
