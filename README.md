# Recall

Local, private, non-AI full-text search of everything you read. Your browser
forgets the words; Recall remembers them — privately, on your machine. Nothing
is ever sent anywhere.

A Manifest V3 Chrome extension. Search is powered by **SQLite (WASM) + FTS5**,
persisted to **OPFS** via the **SAHPool VFS**, running in a dedicated Web Worker
hosted inside an **offscreen document**. Ranking is FTS5's built-in `bm25()`;
snippets via `snippet()`.

See [`Recall-Build-Plan.md`](./Recall-Build-Plan.md) for the full design and
milestone plan, and [`Recall-Build-Plan.md`](./Recall-Build-Plan.md) for the working rules.

## Develop

```bash
npm install
npm run build      # → dist/ (load unpacked at chrome://extensions)
npm run dev        # CRXJS watch build into dist/ with HMR
npm test           # vitest (pure-logic unit tests)
```

## Load the extension

1. `npm run build`
2. Open `chrome://extensions`, enable **Developer mode**.
3. **Load unpacked** → select the `dist/` folder.
4. Click the Recall toolbar icon to open the popup.

## Status

- **M0** Scaffold ✅
- **M1** SQLite/FTS5/OPFS engine in the offscreen worker ✅
- M2+ per the build plan.
