// Cloudflare Pages Function: GET /api/film-search
//   ?q=<query>   → TMDB movie search (up to 8 results)
//   ?id=<tmdb>   → TMDB movie details (director, imdb_id, runtime, genres)
// The TMDB key stays server-side in env.TMDB_API_KEY (v3 key or v4 read token).

const IMG_BASE = "https://image.tmdb.org/t/p/w342";

const json = (body, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
      ...extraHeaders,
    },
  });

function tmdbUrl(path, key, params) {
  const u = new URL(`https://api.themoviedb.org/3${path}`);
  Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
  if (!key.startsWith("eyJ")) u.searchParams.set("api_key", key);
  return u.toString();
}

async function tmdbGet(path, key, params) {
  const headers = key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {};
  const res = await fetch(tmdbUrl(path, key, params), { headers });
  if (!res.ok) throw new Error(`TMDB ${res.status}`);
  return res.json();
}

const yearOf = (date) => {
  const y = parseInt(String(date || "").slice(0, 4), 10);
  return Number.isFinite(y) && y > 0 ? y : null;
};

export async function onRequestGet(context) {
  const { request, env } = context;
  const key = env.TMDB_API_KEY;
  if (!key) return json({ error: "TMDB key not configured" }, 500, { "Cache-Control": "no-store" });

  const url = new URL(request.url);
  const id = (url.searchParams.get("id") || "").trim();
  const q = (url.searchParams.get("q") || "").trim();

  try {
    if (id) {
      const tmdbId = parseInt(id, 10);
      if (!Number.isFinite(tmdbId)) return json({ error: "Bad id" }, 400);
      const data = await tmdbGet(`/movie/${tmdbId}`, key, {
        language: "he-IL",
        append_to_response: "credits,external_ids",
      });
      const director =
        (data.credits?.crew || []).find((c) => c.job === "Director")?.name || "";
      return json({
        result: {
          tmdb_id: data.id,
          title: data.title || data.original_title || "",
          original_title: data.original_title || "",
          year: yearOf(data.release_date),
          poster: data.poster_path ? `${IMG_BASE}${data.poster_path}` : null,
          poster_path: data.poster_path || null,
          director,
          imdb_id: data.imdb_id || data.external_ids?.imdb_id || "",
          runtime: data.runtime || null,
          genres: (data.genres || []).map((g) => g.name).slice(0, 2),
        },
      });
    }

    if (q.length < 2) return json({ results: [] });

    const data = await tmdbGet("/search/movie", key, {
      query: q,
      language: "he-IL",
      include_adult: "false",
      include_image_language: "he,en,null",
    });

    const results = (data.results || [])
      .filter((r) => r && r.id)
      .slice(0, 8)
      .map((r) => ({
        tmdb_id: r.id,
        title: r.title || r.original_title || "",
        original_title: r.original_title || "",
        year: yearOf(r.release_date),
        poster: r.poster_path ? `${IMG_BASE}${r.poster_path}` : null,
        poster_path: r.poster_path || null,
      }));

    return json({ results });
  } catch (err) {
    return json({ error: err.message || "TMDB request failed" }, 502, { "Cache-Control": "no-store" });
  }
}
