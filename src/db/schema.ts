// SQLite schema for Recall (plan §3). External-content FTS5 so page text is
// stored once in `documents`; `doc_fts` holds only the index. Triggers keep the
// index in sync — the standard FTS5 external-content pattern.
export const SCHEMA = /* sql */ `
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS documents (
  id            INTEGER PRIMARY KEY,
  url           TEXT NOT NULL,
  url_hash      TEXT NOT NULL UNIQUE,
  title         TEXT,
  domain        TEXT,
  visited_at    INTEGER NOT NULL,
  content_hash  TEXT NOT NULL,
  word_count    INTEGER,
  body          TEXT,
  dwell_ms      INTEGER DEFAULT 0,
  revisit_count INTEGER DEFAULT 1,
  last_scroll_frac REAL DEFAULT 0,
  source        TEXT DEFAULT 'visit'
);
CREATE INDEX IF NOT EXISTS idx_documents_visited ON documents(visited_at);
CREATE INDEX IF NOT EXISTS idx_documents_domain  ON documents(domain);

CREATE VIRTUAL TABLE IF NOT EXISTS doc_fts USING fts5(
  title, body,
  content='documents',
  content_rowid='id',
  tokenize='unicode61 remove_diacritics 2'
);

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

INSERT OR IGNORE INTO meta(key, value) VALUES ('schema_version', '1');
`
