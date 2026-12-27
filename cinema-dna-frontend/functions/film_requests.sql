-- D1 schema for the film-request feature (Cinema DNA).
-- Apply with: wrangler d1 execute <db> --file functions/film_requests.sql  (or the D1 HTTP API)

CREATE TABLE IF NOT EXISTS film_requests (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  dedupe_key    TEXT    NOT NULL UNIQUE,
  tmdb_id       INTEGER,
  title_he      TEXT    NOT NULL DEFAULT '',
  title_en      TEXT    NOT NULL DEFAULT '',
  year          INTEGER,
  poster_path   TEXT    NOT NULL DEFAULT '',
  director      TEXT    NOT NULL DEFAULT '',
  note          TEXT    NOT NULL DEFAULT '',
  status        TEXT    NOT NULL DEFAULT 'pending',
  request_count INTEGER NOT NULL DEFAULT 1,
  ip_hash       TEXT,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_film_requests_status ON film_requests(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_film_requests_ip ON film_requests(ip_hash, created_at);
