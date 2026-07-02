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

All milestones **M0–M7** implemented (see `Recall-Build-Plan.md` for the per-milestone
breakdown and `Recall-Build-Plan.md` for the full design):

- **M0** Scaffold · **M1** SQLite/FTS5/OPFS engine · **M2** Readability extraction
- **M3** Side-panel + popup search · **M4** Privacy gate, auto-pause, redaction
- **M5** Retention, storage meter, engagement ranking · **M6** Filters, eval, icons
- **M7** Omnibox, hotkey, context menu, resume, forget, export, stats, backfill

61 unit/integration tests (incl. a relevance eval at 100% top-1/top-3 on fixtures).
Remaining before store submission: screenshots, demo video, and final icon art
(see `STORE.md`).
