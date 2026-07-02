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
  background: {
    service_worker: 'src/background/service-worker.ts',
    type: 'module',
  },
  permissions: ['storage', 'alarms', 'offscreen'],
  // MV3's default CSP forbids WASM compilation; sqlite-wasm needs this.
  content_security_policy: {
    extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
  },
})
