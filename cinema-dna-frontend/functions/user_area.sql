-- D1 schema for the Cinema DNA user area (accounts, sessions, ratings, imports).
-- Additive only: does not touch film_requests or rating_suggestions.
-- Apply with: wrangler d1 execute <db> --remote --file functions/user_area.sql
--          or: POST /accounts/<account_id>/d1/database/<database_id>/query

CREATE TABLE IF NOT EXISTS cdna_users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  google_sub    TEXT    NOT NULL UNIQUE,
  email         TEXT    NOT NULL DEFAULT '',
  name          TEXT    NOT NULL DEFAULT '',
  picture       TEXT    NOT NULL DEFAULT '',
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  last_seen_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS cdna_sessions (
  id            TEXT    PRIMARY KEY,
  user_id       INTEGER NOT NULL,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  expires_at    TEXT    NOT NULL,
  FOREIGN KEY (user_id) REFERENCES cdna_users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_cdna_sessions_user ON cdna_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_cdna_sessions_expires ON cdna_sessions(expires_at);

-- One rating per user per film. source: 'site' (rated in the app) or 'letterboxd' (imported).
CREATE TABLE IF NOT EXISTS cdna_ratings (
  user_id       INTEGER NOT NULL,
  film_id       TEXT    NOT NULL,
  rating        REAL    NOT NULL,
  source        TEXT    NOT NULL DEFAULT 'site',
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, film_id),
  FOREIGN KEY (user_id) REFERENCES cdna_users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_cdna_ratings_user ON cdna_ratings(user_id, rating DESC);

-- Result of a Letterboxd username import, including the films we could not match.
CREATE TABLE IF NOT EXISTS cdna_imports (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL,
  username      TEXT    NOT NULL DEFAULT '',
  matched       INTEGER NOT NULL DEFAULT 0,
  unmatched     INTEGER NOT NULL DEFAULT 0,
  unmatched_json TEXT   NOT NULL DEFAULT '[]',
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES cdna_users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_cdna_imports_user ON cdna_imports(user_id, created_at DESC);
