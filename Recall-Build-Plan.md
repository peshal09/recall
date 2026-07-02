# Recall — Build Plan (an AI coding agent–ready)

**Recall: local, non-AI, full-text search of everything you read. Your browser forgets the words; Recall remembers them — privately, on your machine.**

This document is written to be *executed* in an AI coding agent. It locks every open decision, specifies the architecture and schema concretely, and breaks the work into milestone-sized tasks with copy-paste prompts and "definition of done" checks. Build milestone by milestone, in order — each one de-risks the next.

---

## 0. TL;DR of the whole build

- **Stack:** TypeScript + React + Vite + `@crxjs/vite-plugin`. Manifest V3.
- **Search engine:** **SQLite compiled to WASM with the FTS5 extension**, persisted on **OPFS** via the **SAHPool VFS**, running in a **dedicated Web Worker hosted inside an offscreen document**. Ranking = FTS5's built-in **`bm25()`**; snippets = FTS5 `snippet()`. You do **not** hand-roll an inverted index.
- **Extraction:** a content script runs Mozilla **Readability** on each page, extracts the main text, and ships `{url, title, text}` to the service worker.
- **Data flow:** content script → service worker (router/scheduler) → offscreen document (owns the DB worker) → side-panel UI (search).
- **Privacy:** 100% on-device, no network calls at all in MVP, incognito never indexed, blocklist + retention window + one-click wipe.
- **Timeline:** ~3–4 weeks solo. Milestones M0–M6 below.

**The single most important sequencing rule:** build **M1 (SQLite in the offscreen worker) before anything else visible.** It's the only genuinely risky part. Prove it with a hardcoded insert + query before you touch extraction or UI. If M1 works, the rest is ordinary app work.

---

## 1. Locked technical decisions (and why)

These resolve every fork in the original idea card so an AI coding agent doesn't have to guess.

| Decision | Choice | Why |
|---|---|---|
| Index engine | **SQLite-WASM + FTS5** (not a hand-rolled IndexedDB index) | FTS5 gives BM25 ranking, snippets, tokenization, and boolean/phrase queries for free. Hand-rolling is weeks of work and worse. Still a superb resume story ("SQLite FTS5 → WASM → OPFS in an offscreen doc"). |
| SQLite library | Official **`@sqlite.org/sqlite-wasm`** | First-party, maintained, ships FTS5, supports OPFS SAHPool. |
| Persistence VFS | **OPFS SAHPool VFS** | Durable, fast, and — crucially — **does not require COOP/COEP** cross-origin isolation headers (the plain OPFS sync VFS does, which is painful in an extension). |
| Where the DB runs | **Dedicated Worker inside an Offscreen Document** | MV3 service workers are *not* dedicated workers and **lack the sync file APIs OPFS needs**, so SQLite/OPFS **cannot** run in the SW. Offscreen docs can spawn real Workers. This is the established pattern. |
| Extraction | **Content script + `@mozilla/readability`** (+ optional DOMPurify) | Readability needs a live DOM; a content script has it. Reliable main-text extraction, strips boilerplate. |
| What triggers indexing | Content script on `document_idle` (live pages), **not** the `history` API | Indexing what you actually load is simpler *and* lets you **drop the `history` permission entirely** → better privacy story, fewer review flags. |
| UI surface | **Side Panel** (primary) + toolbar popup (quick search) | Side panel gives room for results + filters; popup for a fast lookup. |
| FTS storage mode | **External-content FTS5** (`content='documents'`) | Index stored once; the human-readable text lives in `documents` (needed for snippets). Avoids double-storing text → matches the "tens of MB" storage budget. |
| Ranking | FTS5 **`bm25()`** with title weighted higher than body | Zero-effort, well-understood relevance; tunable weights. |
| Network | **None in MVP** | The whole pitch. Encrypted sync is a *later, optional, premium* add-on. |

---

## 2. Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│                          The web page                              │
│  ┌────────────────────────────────────────────────────────────┐   │
│  │ CONTENT SCRIPT (all http/https, document_idle)             │   │
│  │  • run Readability → { url, title, text, wordCount }       │   │
│  │  • gate: min length, not blocked, not incognito            │   │
│  └───────────────────────┬────────────────────────────────────┘   │
└──────────────────────────│───────────────────────────────────────┘
                           │ runtime.sendMessage  {INDEX_PAGE}
                           ▼
┌──────────────────────────────────────────────────────────────────┐
│ SERVICE WORKER  (router + scheduler, ephemeral, holds NO db)      │
│  • ensure offscreen document exists (create on demand)            │
│  • forward INDEX_PAGE → offscreen                                 │
│  • forward SEARCH queries (from UI) → offscreen → back            │
│  • chrome.alarms → PRUNE (retention) → offscreen                  │
└──────────────────────────│───────────────────────────────────────┘
                           │ messages
                           ▼
┌──────────────────────────────────────────────────────────────────┐
│ OFFSCREEN DOCUMENT  (hidden DOM page; hosts the DB)               │
│  ┌────────────────────────────────────────────────────────────┐  │
│  │ DEDICATED WORKER: @sqlite.org/sqlite-wasm (OPFS SAHPool)   │  │
│  │  • upsertDocument(), search(), prune(), stats()           │  │
│  │  • FTS5 MATCH + bm25() + snippet()                         │  │
│  └────────────────────────────────────────────────────────────┘  │
└──────────────────────────▲───────────────────────────────────────┘
                           │ results
                           │
┌──────────────────────────┴───────────────────────────────────────┐
│ SIDE PANEL / POPUP (React)                                        │
│  • search box, ranked results + snippets, filters                │
│  • settings: retention, blocklist, pause, storage meter, wipe    │
└──────────────────────────────────────────────────────────────────┘
```

**Golden rules for MV3 correctness:**
- The service worker can die at any moment → it holds **no state and no DB handle**. It only routes messages and (re)creates the offscreen document.
- Only **one** offscreen document may exist; create it lazily and keep it alive while work is pending.
- All heavy work (parsing SQL results, indexing) happens in the **Worker**, so neither the SW nor the UI janks.

---

## 3. Data model (SQLite / FTS5)

```sql
-- Main record: one row per indexed page (deduped by url).
CREATE TABLE IF NOT EXISTS documents (
  id           INTEGER PRIMARY KEY,
  url          TEXT NOT NULL,
  url_hash     TEXT NOT NULL UNIQUE,   -- sha256(normalized url), for dedup
  title        TEXT,
  domain       TEXT,
  visited_at   INTEGER NOT NULL,       -- epoch ms
  content_hash TEXT NOT NULL,          -- sha256(text), skip re-index if unchanged
  word_count   INTEGER,
  body         TEXT,                   -- extracted main text (for snippets), REDACTED (§4)
  -- engagement signals (power non-AI "smart" ranking) --
  dwell_ms     INTEGER DEFAULT 0,      -- total active time on the page
  revisit_count INTEGER DEFAULT 1,     -- how many times you've come back
  last_scroll_frac REAL DEFAULT 0,     -- 0..1 scroll position for "resume where you left off"
  source       TEXT DEFAULT 'visit'    -- 'visit' | 'bookmark' | 'history' (for backfill)
);
CREATE INDEX IF NOT EXISTS idx_documents_visited ON documents(visited_at);
CREATE INDEX IF NOT EXISTS idx_documents_domain  ON documents(domain);

-- External-content FTS5 index: stores the index, not a second copy of text.
CREATE VIRTUAL TABLE IF NOT EXISTS doc_fts USING fts5(
  title, body,
  content='documents',
  content_rowid='id',
  tokenize='unicode61 remove_diacritics 2'
);

-- Triggers keep the FTS index in sync with documents (standard FTS5 pattern).
CREATE TRIGGER IF NOT EXISTS documents_ai AFTER INSERT ON documents BEGIN
  INSERT INTO doc_fts(rowid, title, body) VALUES (new.id, new.title, new.body);
END;
CREATE TRIGGER IF NOT EXISTS documents_ad AFTER DELETE ON documents BEGIN
  INSERT INTO doc_fts(doc_fts, rowid, title, body) VALUES('delete', old.id, old.title, old.body);
END;
CREATE TRIGGER IF NOT EXISTS documents_au AFTER UPDATE ON documents BEGIN
  INSERT INTO doc_fts(doc_fts, rowid, title, body) VALUES('delete', old.id, old.title, old.body);
  INSERT INTO doc_fts(rowid, title, body) VALUES (new.id, new.title, new.body);
END;

-- Settings live in chrome.storage.local, not here (simpler for the UI).
```

**Core query (title weighted 5×, body 1×):**
```sql
SELECT d.id, d.url, d.title, d.domain, d.visited_at,
       snippet(doc_fts, 1, '⟦', '⟧', '…', 12) AS snippet
FROM doc_fts
JOIN documents d ON d.id = doc_fts.rowid
WHERE doc_fts MATCH :query
ORDER BY bm25(doc_fts, 5.0, 1.0)
LIMIT 50;
```
Filters (`site:`, date range) are added as extra `WHERE` clauses on `d.domain` / `d.visited_at`.

**Storage budget check** (matches the earlier estimate): with external-content FTS you store `body` once + the index (~0.5–1.2× the text). ~8–12 KB per unique page after dedup → tens of MB at a 30-day window; soft-cap default ~300–500 MB.

---

## 4. Indexing pipeline (content script → DB)

1. **Trigger:** content script fires at `document_idle`. (Backup for SPA route changes: SW listens to `webNavigation.onHistoryStateUpdated` and re-injects if needed — add in M4, not M1.)
2. **Extract:** run Readability on a clone of `document`; get `title` + `textContent`. Collapse whitespace.
2b. **Redact (defense-in-depth):** before storing, scrub the text of anything that looks like a card number, SSN, long digit run, or (optional) email address — even on allowed pages. A stray sensitive value should never become searchable. Pure regex, local, unit-tested.
3. **Gate (skip if any):** paused (global or timed); incognito; scheme not http/https; user-blocked domain; **sensitive/auto-paused page** (see §6a — banks, health, auth pages, password-field pages, etc.); `word_count` below threshold (e.g. < 100) to skip nav/search/empty pages. The gate runs **in the content script first** (cheapest, and it can see the DOM signals like password fields), then is re-checked in the worker before write.
4. **Hash + dedup:** `url_hash = sha256(normalizeUrl(url))`, `content_hash = sha256(text)`. If a row with this `url_hash` exists and `content_hash` matches → **skip**. If content changed → **update** (re-index).
5. **Persist:** `upsertDocument()` in the Worker: INSERT or UPDATE `documents`; triggers maintain `doc_fts`.
6. **Batch/debounce:** queue writes and flush in small transactions to avoid churn (M4).
7. **Engagement signals (M5):** the content script tracks active dwell time (pause on blur/idle) and scroll fraction; on unload it sends an update that bumps `dwell_ms`, `revisit_count`, and `last_scroll_frac`. These feed ranking and "resume where you left off."

Normalize URL = strip hash/fragment, drop tracking query params, lowercase host. Keep it simple; expand later.

---

## 5. Query & ranking

- Parse the UI query: pull out `site:example.com` and any date filter; the rest becomes the FTS `MATCH` string (support quoted phrases and `AND`/`OR` — FTS5 handles these natively).
- Run the core query above; map rows to result objects; render title, domain, relative date, and the highlighted `snippet`.
- Sort by `bm25()`. Expose a "sort by recency" toggle (just `ORDER BY visited_at DESC`).
- **Engagement-weighted ranking (M5, the "feels smart without AI" win):** blend the raw bm25 score with a small boost from `dwell_ms`, `revisit_count`, and recency — e.g. `score = bm25 * (1 + log1p(dwell_ms/60000) * w1 + log1p(revisit_count) * w2)`. Pages you actually *read* and *return to* rise to the top. Tune the weights against the eval set (§9).
- Empty/no-results and "indexing paused" states handled explicitly.

---

## 6. Privacy & permissions model

- **Permissions:** `storage`, `alarms`, `offscreen`, `sidePanel`, `omnibox` (address-bar search), `contextMenus` (right-click search), and `commands` (global hotkey). **Host access:** content-script matches `http://*/*`, `https://*/*` (the one broad ask). `bookmarks` and `history` are requested **optionally, only if the user turns on day-one backfill** (`optional_permissions`), so the default install stays minimal. **No** network host permissions.
- **Incognito:** never indexed (check `chrome.extension.inIncognitoContext` / don't register in split incognito).
- **User controls (settings):** retention window (default 30 days), domain blocklist, pause controls (§6a), live **storage meter**, **wipe all**, per-result "delete this / never index this site."
- **Transparency:** onboarding states plainly "Recall reads page text to index it *locally*. Nothing is ever sent anywhere." This is the headline in the store listing, not fine print. A small toolbar-badge/side-panel indicator shows the current state: **Indexing · Paused · Skipped (sensitive)**.
- **Zero telemetry** by default.

## 6a. Pause & auto-pause (sensitive sites)

Two layers: **manual pause** (the user chooses) and **automatic pause** (Recall refuses to index sensitive pages by default). Both are pure local logic — no network, no lists fetched at runtime.

**Manual pause modes:**
- **Global pause** — a toggle in the popup/side panel; stops all indexing until turned back on.
- **Timed pause** — "pause for 30 min / 1 hour / until tomorrow." Implemented with a `pausedUntil` timestamp in `chrome.storage.local`; the gate checks `Date.now() < pausedUntil`. (A `chrome.alarms` entry just refreshes the badge when it expires.)
- **Pause this site** — per-domain, permanent ("never index example.com"); adds to the user blocklist. Available from the popup and from any result row.
- **Incognito** — always excluded (structural, not a toggle).

**Auto-pause on sensitive sites (ON by default):** a page is skipped — and *nothing about it is ever written* — if it matches any enabled sensitivity signal. Detection is layered and all-local:

1. **DOM signal (strongest, site-agnostic):** if the page contains a `input[type="password"]` field, or credit-card-like inputs (`autocomplete="cc-number"`, `input[name*="card"]`), treat it as sensitive → skip. This catches *any* login, banking, or checkout page without needing to know the domain. The content script checks this before extracting.
2. **URL/path heuristics:** path or subdomain contains `login`, `signin`, `signup`, `account`, `password`, `checkout`, `payment`, `billing`, `wallet`, `banking`, `secure`, `auth`, `admin` → skip.
3. **Bundled category denylist (shipped with the extension, versioned, no runtime fetch):** curated domain lists for **banking/finance, health/medical portals, government/tax, webmail**, and **adult** content. Categories are individually toggleable in settings.
4. **TLD/keyword hints:** `.gov`, `.bank`, and obvious health/finance keywords in the registrable domain as a soft signal.

**User transparency & control:**
- Settings has a "Privacy exclusions" panel: toggle each auto-pause category, view/add/remove domains, and a plain-English explanation ("Recall never indexes pages with a password field").
- When a page is auto-skipped, the badge/side-panel shows **"Skipped — sensitive page"** so behavior is never mysterious.
- "Index this page anyway" escape hatch (one-off) for false positives, and "always allow this site."
- Defaults are conservative: **when unsure, skip.** Missing a page from search is a minor annoyance; indexing a bank statement is a trust-ending bug.

**Data model addition:** none in SQLite (skipped pages leave no trace). Pause/exclusion state lives in `chrome.storage.local`:
```
settings.pausedUntil        : number   // 0 = not paused; -1 = paused indefinitely
settings.blocklist          : string[] // user "never index" domains
settings.sensitiveCategories: { banking, health, gov, webmail, adult: boolean }
settings.allowlistOverrides : string[] // domains the user force-allowed
```
The gate function (shared, pure, unit-tested) takes `{url, domain, hasPasswordField, settings}` and returns `{ index: boolean, reason }` — reused by both the content script and the worker.

---

## 7. Repo structure & tooling

```
recall/
├── public/
│   └── manifest.json               # MV3
├── src/
│   ├── content/
│   │   └── extract.content.ts      # Readability + gate + sendMessage
│   ├── background/
│   │   └── service-worker.ts       # router, offscreen lifecycle, alarms
│   ├── offscreen/
│   │   ├── offscreen.html
│   │   └── offscreen.ts            # spawns + proxies the DB worker
│   ├── db/
│   │   ├── db.worker.ts            # sqlite-wasm (OPFS SAHPool), all SQL
│   │   ├── schema.sql              # tables/FTS/triggers (or inline)
│   │   └── queries.ts              # typed query builders
│   ├── ui/
│   │   ├── SidePanel.tsx           # search + results + filters
│   │   ├── Popup.tsx               # quick search
│   │   ├── Settings.tsx            # retention, blocklist, meter, wipe
│   │   └── components/
│   ├── shared/
│   │   ├── messages.ts             # typed message contracts (SW ↔ offscreen ↔ UI)
│   │   ├── types.ts
│   │   ├── url.ts                  # normalizeUrl, hashing
│   │   ├── gate.ts                 # shouldIndex() — pure, unit-tested privacy gate
│   │   ├── sensitive-lists.ts      # bundled category denylists + path keywords
│   │   └── settings.ts             # chrome.storage.local wrapper (incl. pause state)
│   └── eval/
│       ├── fixtures/               # saved article HTML + labeled queries
│       └── relevance.test.ts
├── vite.config.ts                  # @crxjs/vite-plugin
├── tsconfig.json
├── package.json
├── project rules                       # see §10
└── README.md
```

**Key deps:** `@sqlite.org/sqlite-wasm`, `@mozilla/readability`, `react`, `react-dom`, `@crxjs/vite-plugin`, `vite`, `typescript`, `vitest` (tests). Optional: `dompurify`, `comlink` (nice ergonomics for the worker proxy).

**Message contract (define early, in `shared/messages.ts`):**
```
INDEX_PAGE   { url, title, text }              content → SW → offscreen
SEARCH       { query, filters }  → RESULTS[]   UI → SW → offscreen → back
PRUNE        { olderThanMs }                   SW(alarm) → offscreen
STATS        {}                → { docs, bytes } UI → offscreen
WIPE         {}                                UI → offscreen
```

---

## 8. Milestone plan (M0–M6)

Each milestone is a agent-sized chunk with a hard **Definition of Done (DoD)**. Don't advance until DoD is green and you've loaded the unpacked extension and checked it by hand.

### M0 — Scaffold (½ day)
Vite + CRXJS + TS + React project; `manifest.json`; a popup that renders "Recall". Loads unpacked in `chrome://extensions`.
**DoD:** extension loads with no errors; popup opens and shows React content.

### M1 — SQLite engine in the offscreen worker ⚠️ (1–2 days, do this first)
Offscreen document spawns a dedicated Worker running `@sqlite.org/sqlite-wasm` with **OPFS SAHPool**. Create schema (§3). Hardcode-insert 3 fake documents, run the bm25 query for a term, log ranked results with snippets. Reload the browser and confirm data **persisted** (OPFS).
**DoD:** from a button in the popup, you get back correctly-ranked, snippet-bearing results for a query over hardcoded rows, and the data survives a browser restart. *This retires all the real risk.*

### M2 — Real extraction & indexing (1–2 days)
Content script runs Readability on visited pages, gates by length, sends `INDEX_PAGE`; SW forwards to offscreen; Worker upserts with dedup. Visit 10 real articles.
**DoD:** those 10 pages appear in the DB with sensible title/body/word_count; revisiting doesn't duplicate; changed pages update.

### M3 — Search UI (2 days)
Side panel: search box → `SEARCH` → ranked results (title, domain, relative date, highlighted snippet) → click opens the page. Popup does a quick version.
**DoD:** typing words you remember from the 10 indexed pages surfaces the right page in the top few results.

### M4 — Robustness, pause & privacy gate (1–2 days)
Debounced/batched writes in transactions; URL normalization; SPA route handling via `webNavigation`. Implement the **shared gate function** and wire it into both the content script and worker. **Pause modes:** global toggle, timed pause (`pausedUntil`), "pause this site." **Auto-pause on sensitive sites:** password-field/credit-card DOM detection, URL/path heuristics, bundled category denylists (banking/health/gov/webmail/adult, individually toggleable), plus "index anyway" / "always allow" overrides. Badge/indicator reflects state. **Redaction:** scrub card/SSN/long-digit (optional email) patterns from body before storage.
**DoD:** heavy browsing doesn't jank; junk/duplicate/blocked pages stay out; **a login page, a bank page, and any page with a password field are never indexed** (verify the DB has no row for them); global + timed pause actually stop indexing; the badge shows Indexing/Paused/Skipped correctly.

### M5 — Retention, storage & engagement signals (1–2 days)
`chrome.alarms` prune job deletes docs past the retention window (FTS stays consistent via triggers); Settings shows a **storage meter** (`STATS`) and a **wipe** button; retention configurable. **Engagement capture:** content script tracks active dwell time + scroll fraction and updates `dwell_ms`/`revisit_count`/`last_scroll_frac`; wire the **engagement-weighted ranking** (§5) into search.
**DoD:** old docs disappear on schedule; meter reflects reality; wipe empties the DB and OPFS; pages you read longer/revisit rank above pages you bounced off.

### M6 — Polish, eval & store-ready (2–3 days)
Filters (`site:`, date range), recency toggle, empty/error states, onboarding, permission-justification copy. Build an **eval set** (fixtures + labeled queries) and measure top-1/top-3 relevance. Listing assets: icons, screenshots, 40s demo, privacy-first description.
**DoD:** relevance measured and tuned (title-weight, tokenizer); packaged zip ready; a friend installs it and finds a page with no explanation.

### M7 — Habit & delight layer (2–3 days, the "we actually use it daily" milestone)
The features that convert a working demo into a daily tool (see §14). Prioritized:
- **Omnibox keyword search** — type `r ` + words in the address bar → Recall results inline.
- **Day-one backfill (opt-in)** — request `bookmarks`/`history` optionally, import existing bookmarks + recent history so search isn't empty on first run.
- **Global hotkey** (`commands`) + **right-click "Search Recall"** (`contextMenus`).
- **Resume where you left off** — result reopens at `last_scroll_frac`.
- **Forget quick-actions** — forget last 15 min / today / this site / this page.
- **Export** (JSON) + **private reading stats** ("47 articles this week").
**DoD:** you can search from the address bar without opening the panel; a fresh install already has your bookmarks searchable; forget actions verifiably remove rows.

**Total: ~3–4 weeks for M0–M6; add ~2–3 days for M7.** If time is tight, MVP = M0–M3 + minimal M4/M5; M7 is what makes it *sticky*, so don't skip omnibox + backfill before launch.

---

## 9. Testing & evaluation

- **Unit (vitest):** URL normalization, query parsing (`site:`/dates/phrases), gate logic, hashing.
- **DB tests:** insert → search returns expected order; dedup skips; update re-indexes; prune deletes and keeps FTS consistent.
- **Relevance eval (your resume gold):** save ~15–20 real article HTML files as fixtures with a few labeled "this query should find this doc" pairs. Script runs them through extract→index→search and reports **top-1 / top-3 hit rate**. Re-run whenever you touch weights or the tokenizer, so you can quote "tuned BM25 title-weighting to lift top-3 relevance from X% to Y%."
- **Manual matrix:** SPA sites (YouTube, Twitter), long pages (cap body), PDFs (skip cleanly), paywalled/partial, non-English.

---

## 10. Implementation playbook

**Workflow that works well here:**
1. Create the repo, then add a **`project rules`** (below) so an AI coding agent has the guardrails every session.
2. Drive it **one milestone per focused session.** Paste the milestone prompt, let it implement, then **you** load the unpacked extension and verify the DoD before moving on.
3. Keep the **DB worker isolated** — tell an AI coding agent not to leak SQLite calls into the SW or UI; everything goes through the message contract.
4. After each milestone: commit, and ask an AI coding agent to write/extend tests for what it just built.

**Suggested `project rules`:**
```
# Recall — project rules for an AI coding agent
- MV3 Chrome extension. TypeScript + React + Vite + @crxjs/vite-plugin.
- Search engine = @sqlite.org/sqlite-wasm + FTS5, OPFS SAHPool VFS,
  running in a dedicated Worker INSIDE an offscreen document. Never try to
  run SQLite/OPFS in the service worker (it lacks the required APIs).
- Service worker holds NO state and NO db handle — it only routes messages
  and (re)creates the offscreen document. Assume it can be killed anytime.
- All SQL lives in src/db/db.worker.ts, reached only via the message
  contract in src/shared/messages.ts. Do not call the DB from UI/SW directly.
- Privacy: no network calls. Never add telemetry. Incognito is never indexed.
- Ranking = FTS5 bm25(); do not hand-roll an index.
- After each change, keep it loadable as an unpacked extension with no console errors.
- Write vitest tests for pure logic (url normalize, query parse, gate).
```

**Copy-paste milestone prompts:**

- **M0:** "Scaffold an MV3 Chrome extension with Vite, @crxjs/vite-plugin, TypeScript, and React. Create manifest.json (permissions: storage, alarms, offscreen, sidePanel; content-script matches for http/https). Add a popup that renders a React 'Recall' component. Make it load as an unpacked extension with no errors."

- **M1 (most important):** "Add an offscreen document that spawns a dedicated Web Worker running @sqlite.org/sqlite-wasm with the OPFS SAHPool VFS. In the worker, create the schema from the plan (documents table + external-content FTS5 doc_fts + sync triggers). Expose upsertDocument, search, prune, stats, wipe via a typed message API. From the popup, insert 3 hardcoded documents and run a search that returns bm25-ranked results with FTS5 snippets. Verify data persists across a browser restart. Do all SQL in the worker only."

- **M2:** "Add a content script that runs @mozilla/readability at document_idle, extracts {url, title, text, wordCount}, gates out pages under 100 words / non-http / incognito, and sends INDEX_PAGE to the service worker, which forwards to the offscreen DB worker. Implement dedup by url_hash + content_hash (skip unchanged, update changed)."

- **M3:** "Build the side-panel search UI in React: a search box that sends SEARCH to the DB worker and renders ranked results (title, domain, relative date, highlighted snippet); clicking opens the URL. Add a compact popup quick-search."

- **M4:** "Add robustness: debounce/batch writes in transactions; normalizeUrl; handle SPA navigations via webNavigation.onHistoryStateUpdated. Implement a shared pure gate function `shouldIndex({url, domain, hasPasswordField, settings})` used by BOTH the content script and the worker. Add pause modes (global toggle, timed pausedUntil, 'pause this site') and auto-pause for sensitive sites: skip any page with an input[type=password] or credit-card field, skip URL/path matches (login/checkout/account/etc.), and skip bundled category denylists (banking/health/gov/webmail/adult) that are individually toggleable, with 'index anyway' and 'always allow this site' overrides. Show an Indexing/Paused/Skipped badge. Also add a pure `redact(text)` function that strips card/SSN/long-digit (and optional email) patterns, applied before storage. Add vitest tests for normalizeUrl, shouldIndex (password-field and bank pages return index:false), and redact."

- **M5:** "Add a chrome.alarms prune job that deletes documents older than the retention setting (keep FTS consistent). Build Settings: retention control, a storage meter via STATS, and a Wipe button that clears the DB and OPFS. Add engagement capture in the content script (active dwell time with blur/idle pausing + scroll fraction) that updates dwell_ms/revisit_count/last_scroll_frac, and blend those into search ranking as described in the plan."

- **M7:** "Add the habit/delight layer: (1) omnibox keyword 'r' that shows Recall results in the address bar; (2) opt-in day-one backfill that requests bookmarks/history as optional_permissions and imports existing bookmarks + recent history; (3) a global hotkey via commands and a right-click 'Search Recall' contextMenus item; (4) 'resume where you left off' using last_scroll_frac when opening a result; (5) forget quick-actions (last 15 min / today / this site / this page); (6) JSON export and a local-only reading-stats view. Keep everything on-device."

- **M6:** "Add search filters (site: and date range), a recency sort toggle, empty/error/paused states, and onboarding. Create src/eval with ~15 saved article fixtures and labeled queries, plus a script that reports top-1/top-3 relevance. Tune bm25 title weighting and the tokenizer against it."

---

## 11. Risks & MV3 gotchas (read before M1)

- **Don't run SQLite in the service worker.** It will appear to work then fail on OPFS. DB lives in the offscreen worker. (This is the #1 way people get stuck.)
- **Use the SAHPool VFS**, not the plain OPFS sync VFS — the latter needs COOP/COEP headers that are awkward in an extension. SAHPool doesn't.
- **Service worker is ephemeral** — persist nothing in it; always route through the offscreen doc, and be ready to recreate the offscreen doc if a message finds it missing.
- **Only one offscreen document allowed** — guard creation with a "does it already exist?" check.
- **`<all_urls>` content script draws review scrutiny** — justify it clearly ("index page text locally for search"), offer allowlist mode, and never request more.
- **Big pages** — cap stored `body` (e.g. first ~5k words) to protect storage and indexing time.
- **SPAs** (YouTube/Twitter) don't fire full loads — the M4 `webNavigation` backup handles route changes.
- **Bundling WASM + workers with CRXJS** — sqlite-wasm ships a `.wasm` asset; make sure Vite/CRXJS copies it and the worker is built as a proper module worker. Verify in M1.

---

## 12. Don't-paint-yourself-into-a-corner hooks (for premium/roadmap later)

- Keep `documents` clean and portable so **export** (JSON) and **encrypted cross-device sync** (premium) are additive — sync ships only ciphertext.
- Keep extraction and storage decoupled so an **optional on-device semantic layer** can be added later without touching the FTS path.
- Version the schema from day one (a `meta(version)` row) so migrations are painless.

---

## 13. First moves right now

1. `M0` scaffold → load unpacked.
2. `M1` prove SQLite+FTS5+OPFS in the offscreen worker with hardcoded rows. **Stop and celebrate if search returns ranked snippets after a restart — that's the hard part done.**
3. Then M2→M6 in order.

If M1 fights you, that's expected — it's the whole risk of the project, concentrated on day one where it belongs.

---

## 14. Delight & retention features (the daily-habit layer)

The MVP proves the concept; *these* make Recall something you reach for every day instead of forgetting you installed. Split into three jobs — **get used**, **feel smart**, **be trusted** — and tagged **[free-core]** or **[premium]** and by milestone.

### Makes you actually use it (adoption & habit)
- **⭐ Omnibox keyword search** [free-core, M7] — `r ` + words in the address bar returns Recall results inline. The single biggest habit lever; becomes muscle memory. `omnibox` API.
- **⭐ Day-one backfill** [free-core, M7] — opt-in import of existing **bookmarks + recent history** on install so search isn't empty on first run. Kills the cold-start problem that dooms most personal-search tools. `bookmarks`/`history` as `optional_permissions`.
- **⭐ Global hotkey** [free-core, M7] — one shortcut opens search from anywhere. `commands` API.
- **Right-click "Search Recall for this"** [free-core, M7] — select text → context-menu search. `contextMenus`.

### Makes it feel smart (no AI required)
- **⭐ Dwell-time + revisit ranking** [free-core, M5] — pages you actually read/return to rank higher. A signal multiplied into bm25; the biggest perceived-quality win.
- **Resume where you left off** [free-core, M7] — reopen a result at the paragraph you were reading (`last_scroll_frac`).
- **Near-duplicate collapsing** [free-core, M4/M6] — same article via multiple URLs → one result (canonical + content-hash).
- **Recently-read strip** [free-core, M6] — fastest path back to "that thing from 20 minutes ago."
- **Search filters** [free-core, M6] — `site:`, date range, and a recency toggle (already in M6).

### Makes it trusted (extends the pause/auto-pause instinct)
- **⭐ Content redaction** [free-core, M4] — scrub card/SSN/long-digit (optional email) patterns from stored text even on allowed pages. Defense-in-depth.
- **"Forget" quick-actions** [free-core, M7] — forget last 15 min / today / this site / this page. (Pause = don't record; forget = un-record.)
- **"What did Recall store about this page?" inspector** [free-core, M6/M7] — show the exact text kept. Radical transparency = trust.
- **Export everything + delete-by-query** [free-core, M7] — your data, leaveable anytime; also GDPR-friendly.
- **Optional passphrase lock (encryption at rest)** [premium] — encrypt the DB for shared/work machines; search requires unlock.
- **Panic hide** [free-core, later] — one key to pause + hide the panel for shoulder-surfing moments.

### Retention & growth hooks
- **Private reading stats** [free-core, M7] — "47 articles this week, mostly about X," computed locally, never sent. People share screenshots → organic growth.
- **"On this day / rediscover"** [free-core, later] — gentle resurfacing of older reads; a reason to open the app when you're *not* searching.
- **Encrypted cross-device sync** [premium] — ciphertext-only; the flagship paid feature.
- **Longer retention windows / unlimited storage** [premium] — free-core keeps 30–90 days; premium keeps forever.
- **Boolean/advanced search operators & saved searches** [premium] — power-user tier.

### The 5 that most convert "novelty → daily habit"
1. Omnibox keyword (use), 2. Day-one backfill (use), 3. Global hotkey (use), 4. Dwell-time ranking (smart), 5. Forget + redaction (trust). Ship these before launch even if other polish slips.

### Free-core vs premium summary
- **Free-core (the whole useful product):** local full-text search, ranking, pause/auto-pause, redaction, backfill, omnibox, hotkey, resume, forget, export, stats, 30–90 day retention.
- **Premium ($):** encrypted cross-device sync, unlimited/forever retention, passphrase encryption at rest, advanced search operators + saved searches. Never paywall privacy or basic search — charge for scale, sync, and power.
