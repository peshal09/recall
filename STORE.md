# Recall — Chrome Web Store listing

## Name
Recall — Private Local Search

## Summary (132 chars max)
Search everything you've read. 100% on-device full-text search of your browsing — private, fast, no AI, nothing ever uploaded.

## Description

Your browser remembers *where* you've been but forgets *what* you read. Recall
remembers the words — privately, on your machine.

Recall quietly indexes the text of pages you read and makes them instantly
searchable from the toolbar, a side panel, or the address bar. It's like a
personal search engine for your own reading.

**Private by design**
- 100% on-device. There are no servers and no network calls — nothing you read
  is ever uploaded, and there is zero telemetry.
- Login, banking, health, and any page with a password field are never indexed.
- Incognito is always ignored.
- Card numbers, SSNs, and long digit runs are scrubbed before anything is stored.
- One-click wipe, per-site blocking, and pause controls put you in charge.

**Fast and genuinely useful**
- Real full-text search powered by SQLite FTS5 with BM25 ranking — not a fuzzy
  keyword toy.
- Pages you actually read and return to rank higher (dwell time + revisits), no
  AI required.
- Filter by site (`site:example.com`) and date; sort by best match or most recent.
- Highlighted snippets show you why each result matched.

**Yours to control**
- Set how long pages are kept (7 days to forever).
- See exactly how much is stored, and wipe it all in one click.

Recall is free and local. No account, no subscription, no cloud.

## Permission justifications
- **Host access (http/https):** read page text locally to index it for search.
  Never used for network requests.
- **storage / alarms / offscreen / sidePanel / activeTab:** local index storage,
  scheduled cleanup, the database worker, the search UI, and current-tab actions.
- **No** history or bookmarks access unless you explicitly enable day-one
  backfill.

## Assets still needed before submission (human)
- Screenshots (1280×800): side-panel search with results; settings/privacy panel.
- 40-second demo video.
- The generated `public/icons/*.png` are placeholders — replace with final art.
