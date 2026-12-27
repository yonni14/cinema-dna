// Cloudflare Pages Function: POST /api/film-request
// Records a visitor's request to add a film to the corpus.
// A repeat request for the same film increments request_count instead of adding a row.
// Storage: D1 table `film_requests` (bound as env.DB).

const MAX_TITLE = 200;
const MAX_NOTE = 300;
const RATE_LIMIT_PER_HOUR = 25;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

const clean = (v, max) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";

const numOrNull = (v) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
};

const slug = (s) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\u0590-\u05ff]+/g, "-")
    .replace(/^-+|-+$/g, "");

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function onRequestPost(context) {
  const { request, env } = context;

  if (!env.DB) return json({ error: "Storage not configured" }, 500);

  let data;
  try {
    data = await request.json();
  } catch {
    return json({ error: "Bad request" }, 400);
  }

  // Honeypot: bots fill it, humans never see it.
  if (data && data.website) return json({ success: true, id: null, request_count: 1, status: "pending" });

  const tmdbId = numOrNull(data.tmdb_id);
  const titleHe = clean(data.title_he, MAX_TITLE);
  const titleEn = clean(data.title_en, MAX_TITLE);
  const year = numOrNull(data.year);
  const posterPath = clean(data.poster_path, 200);
  const director = clean(data.director, MAX_TITLE);
  const note = clean(data.note, MAX_NOTE);

  if (!titleHe && !titleEn) return json({ error: "Missing title" }, 400);

  const dedupeKey = tmdbId
    ? `tmdb:${tmdbId}`
    : `title:${slug(titleEn || titleHe)}:${year || ""}`;

  try {
    const ip = request.headers.get("CF-Connecting-IP") || "";
    const ipHash = ip ? (await sha256Hex(`${ip}|cinema-dna-film-request`)).slice(0, 32) : null;

    if (ipHash) {
      const recent = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM film_requests WHERE ip_hash = ?1 AND created_at > datetime('now','-1 hour')"
      )
        .bind(ipHash)
        .first();
      if (recent && recent.n >= RATE_LIMIT_PER_HOUR) {
        return json({ error: "Too many requests" }, 429);
      }
    }

    await env.DB.prepare(
      `INSERT INTO film_requests
         (dedupe_key, tmdb_id, title_he, title_en, year, poster_path, director, note, ip_hash, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, datetime('now'), datetime('now'))
       ON CONFLICT(dedupe_key) DO UPDATE SET
         request_count = request_count + 1,
         updated_at = datetime('now'),
         note = CASE WHEN excluded.note <> '' THEN excluded.note ELSE film_requests.note END,
         title_he = CASE WHEN film_requests.title_he = '' THEN excluded.title_he ELSE film_requests.title_he END,
         title_en = CASE WHEN film_requests.title_en = '' THEN excluded.title_en ELSE film_requests.title_en END,
         poster_path = CASE WHEN film_requests.poster_path = '' THEN excluded.poster_path ELSE film_requests.poster_path END,
         director = CASE WHEN film_requests.director = '' THEN excluded.director ELSE film_requests.director END`
    )
      .bind(dedupeKey, tmdbId, titleHe, titleEn, year, posterPath, director, note, ipHash)
      .run();

    const row = await env.DB.prepare(
      "SELECT id, status, request_count FROM film_requests WHERE dedupe_key = ?1"
    )
      .bind(dedupeKey)
      .first();

    return json({
      success: true,
      id: row ? row.id : null,
      status: row ? row.status : "pending",
      request_count: row ? row.request_count : 1,
    });
  } catch (err) {
    return json({ error: err.message || "Failed to record request" }, 500);
  }
}
