import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { crx } from '@crxjs/vite-plugin'
import manifest from './manifest.config'

export default defineConfig({
  plugins: [react(), crx({ manifest })],
  // sqlite-wasm resolves its .wasm asset via import.meta.url; keep esbuild from
  // pre-bundling it so that URL survives into the built worker (see plan §11).
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  // The DB worker is spawned as a module worker (needs ESM output for import.meta).
  worker: { format: 'es' },
  build: {
    target: 'esnext',
    rollupOptions: {
      // The offscreen document is not referenced from the manifest, so register
      // its HTML as an explicit build input for CRXJS/Vite to emit + bundle.
      input: {
        offscreen: 'src/offscreen/offscreen.html',
      },
    },
  },
})
