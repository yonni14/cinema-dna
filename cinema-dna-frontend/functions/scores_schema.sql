-- Cinema DNA — סכימת D1 לציוני ה-DNA (מופעל פעם אחת, או דרך tools/publish_scores.mjs)
-- מקור האמת לציונים. הקורפוס הפומבי (films_public.json) לא מכיל ציונים כלל.

CREATE TABLE IF NOT EXISTS film_scores (
  film_id  TEXT PRIMARY KEY,
  ord      INTEGER NOT NULL,
  vector   TEXT NOT NULL,   -- JSON array: ערך לכל ציר ב-corpus_meta.meta.keys
  pv       REAL,            -- peak_violence_threshold
  ps       REAL,            -- peak_sexuality_threshold
  director TEXT             -- director_h, לבונוס הבמאי בחישוב הדמיון
);

CREATE INDEX IF NOT EXISTS idx_film_scores_ord ON film_scores(ord);

-- מטא-דאטה של המאגר: 'meta' (גרסה, צירים, ממוצע וסטיית תקן),
-- ו'סources:N' — גושי JSON של ציוני המקורות (similarity_sources).
CREATE TABLE IF NOT EXISTS corpus_meta (
  name  TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- מונה הגבלת קצב: שורה אחת לכל IP לכל דקה.
CREATE TABLE IF NOT EXISTS rate_limit (
  bucket     TEXT PRIMARY KEY,
  count      INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
