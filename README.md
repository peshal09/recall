# Recall

**Local, private, non-AI full-text search of everything you read.**

Your browser remembers *where* you've been but forgets *what* you read. Recall
remembers the words — privately, on your machine. There are no servers, no
network calls, and no telemetry. Nothing you read ever leaves your device.

![License: MIT](https://img.shields.io/badge/license-MIT-blue)
![Chrome Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6)
![Tests](https://img.shields.io/badge/tests-62%20passing-brightgreen)
![Network calls](https://img.shields.io/badge/network%20calls-0-success)

---

## Screenshots

| Search | Privacy controls |
| :----: | :--------------: |
| ![Search with ranked, highlighted results](docs/search.png) | ![Privacy exclusions and per-site controls](docs/settings.png) |

_Ranked, highlighted full-text results with pause/forget quick-actions (left);
category exclusions, per-site blocking, and allow-list overrides (right)._

## What it does

Recall quietly indexes the text of the pages you read and makes them instantly
searchable — from the toolbar popup, a side panel, the address bar (`r` +
space), or a global hotkey. It's a personal, on-device search engine for your
own reading.

- **Real full-text search** — SQLite **FTS5** with **BM25** ranking and
  highlighted snippets, not a fuzzy keyword toy.
- **Ranks what you actually read** — blends BM25 with active dwell time,
  revisits, and recency. No AI, no embeddings, fully deterministic.
- **Private by construction** — 100% on-device. Login/banking/health pages and
  anything with a password field are never indexed; incognito is always ignored;
  card numbers, SSNs, and long digit runs are scrubbed before storage.
- **Filters** — `site:example.com` (matches subdomains) and `after:`/`before:`
  dates; sort by best match or most recent.
- **In control** — retention window (7 days → forever), per-site block, pause
  modes, one-click wipe, "forget" quick-actions (last 15 min / today / site /
  page), and JSON export.
- **Habit-forming touches** — omnibox keyword, `Cmd/Ctrl+Shift+K` hotkey,
  right-click "Search Recall for…", resume-where-you-left-off scroll, and local
  reading stats.

## Architecture

SQLite-WASM needs synchronous file APIs that a Manifest V3 service worker
doesn't have. Recall solves this by running the database in a dedicated Worker
**inside an offscreen document**, with the service worker acting purely as a
stateless message router (it can be killed at any time and holds no DB handle).

```
┌─────────────┐   sendDbRequest   ┌───────────────┐   ensures/creates   ┌──────────────────────┐
│  UI          │ ────────────────▶ │ Service Worker │ ──────────────────▶ │  Offscreen Document   │
│ popup /      │ ◀──────────────── │  (stateless    │ ◀────────────────── │  ┌─────────────────┐  │
│ side panel   │     response      │   router)      │    id-correlated    │  │  DB Web Worker  │  │
└─────────────┘                    └───────────────┘                     │  │  sqlite-wasm    │  │
       ▲                                                                  │  │  FTS5 + OPFS    │  │
       │  content script: Readability extract → gate → INDEX_PAGE         │  │  SAHPool VFS    │  │
       └──────────────────────────────────────────────────────────────── │  └─────────────────┘  │
                                                                          └──────────────────────┘
```

- **All SQL** lives in `src/db/` and is reached only through the typed message
  contract in `src/shared/messages.ts`. UI and the service worker never touch
  the DB directly.
- **The privacy gate** (`src/shared/gate.ts`) is a shared pure function used by
  both the content script (with DOM signals) and the service worker (as a
  write-time backstop).
- **Redaction** (`src/shared/redact.ts`) runs at the single worker write
  choke point, so nothing sensitive is ever persisted.

## Tech stack

| Concern            | Choice                                                    |
| ------------------ | --------------------------------------------------------- |
| Platform           | Chrome Manifest V3 extension                              |
| Language / UI      | TypeScript (strict) · React 18                            |
| Build              | Vite + `@crxjs/vite-plugin`                               |
| Search engine      | `@sqlite.org/sqlite-wasm` · FTS5 · BM25 · OPFS SAHPool VFS |
| Content extraction | `@mozilla/readability`                                    |
| Tests              | Vitest — pure logic + FTS5 integration + a relevance eval |

## Getting started

```bash
npm install
npm run build      # type-check + bundle to dist/
npm test           # 62 vitest tests
```

Then load it:

1. Open `chrome://extensions` and enable **Developer mode** (top-right).
2. **Load unpacked** → select the `dist/` folder.
3. Pin the Recall icon, or open the side panel with `Cmd/Ctrl+Shift+K`.

Browse a few article pages to seed the index, then search from the popup or
side panel. `npm run dev` runs a CRXJS watch build for iterating on source.

## Testing

62 tests across 10 files — URL normalization, query parsing, the privacy gate,
redaction, time formatting, Readability extraction (jsdom), and DB queries
against **real FTS5** in Node. Includes a small **relevance eval** (5 HTML
fixtures, 10 labeled queries) that scores top-1/top-3 accuracy — currently
100%.

```bash
npm test           # run once
npm run test:watch # watch mode
```

## Project structure

```
src/
├── background/    # stateless service worker + toolbar badge
├── content/       # Readability extraction, engagement tracking (content script)
├── db/            # SQLite worker, schema, and all queries (the only place SQL lives)
├── offscreen/     # offscreen document hosting the DB worker
├── shared/        # message contract, privacy gate, redaction, settings, url/time utils
├── ui/            # React: popup, side panel, shared SearchApp, settings
└── eval/          # relevance eval fixtures + harness
```

## Privacy

Recall makes **zero network requests** and contains **no telemetry** — verify it
in the source or your network tab. Everything is stored locally in OPFS. See
[`STORE.md`](./STORE.md) for the full privacy summary and permission
justifications, and [`Recall-Build-Plan.md`](./Recall-Build-Plan.md) for the
complete design and milestone breakdown.

## Status

A finished portfolio project — all milestones **M0–M7** implemented:

- **M0** Scaffold · **M1** SQLite/FTS5/OPFS engine · **M2** Readability extraction
- **M3** Side-panel + popup search · **M4** Privacy gate, auto-pause, redaction
- **M5** Retention, storage meter, engagement ranking · **M6** Filters, eval, icons
- **M7** Omnibox, hotkey, context menu, resume, forget, export, stats, backfill

## License

[MIT](./LICENSE) © Peshal Srinivas Kanamaluru
