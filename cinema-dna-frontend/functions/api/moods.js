// Cloudflare Pages Function: POST /api/moods
//
// כל שורות מצב הרוח בעמודה אחת: תשובה אחת עם העמוד הראשון של כל שבע השורות.
// במקום שבע בקשות (שבע בדיקות קצב ושבע קריאות סשן ל-D1) יש כאן בקשה אחת.
//   { limit?: number } → { v, rows: [{ preset, name, total, done, items }] }
//
// החישוב עצמו לא משתנה: אותן שורות מ-KV (moods:<version>:<preset>) או buildRow.

import { getCorpus, getModern } from "../../lib/corpus.js";
import { MOOD_PRESETS, ROW_INITIAL, buildRow } from "../../lib/moods.js";
import { checkRateLimit, tooMany } from "../../lib/ratelimit.js";
import { jsonResponse as json, requireSession } from "../../lib/session.js";

const MAX_PAGE = 100;

async function rowFor(env, runtime, modern, preset) {
  const key = `moods:${runtime.version}:${preset}`;
  if (env.SCORES_KV) {
    try {
      const cached = await env.SCORES_KV.get(key, "json");
      if (Array.isArray(cached)) return cached;
    } catch {
      /* נמשיך בחישוב */
    }
  }
  const row = buildRow(runtime, modern, preset);
  if (env.SCORES_KV && row.length) {
    try {
      await env.SCORES_KV.put(key, JSON.stringify(row));
    } catch {
      /* מטמון הוא אופטימיזציה בלבד */
    }
  }
  return row;
}

const EDGE_TTL = 60;

export async function onRequestPost(context) {
  const { request, env } = context;
  const limit = await checkRateLimit(env, request);
  if (!limit.allowed) return tooMany({ limit: limit.limit });

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const pageSize = Math.min(MAX_PAGE, Math.max(1, Number(body.limit) || ROW_INITIAL));

  // שכבת קצה: התשובה אינה תלויה במשתמש, רק בגודל העמוד ובגרסת הקורפוס, ולכן
  // נשמרת ב-cache של Cloudflare תחת מפתח GET. בקשה חוזרת לא משלמת סשן, D1 או חישוב.
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const cacheUrl = new URL(request.url);
  cacheUrl.searchParams.set("limit", String(pageSize));
  const cacheKey = cache ? new Request(cacheUrl.toString(), { method: "GET" }) : null;
  if (cache && cacheKey) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  const gate = await requireSession(env, request);
  if (gate.response) return gate.response;

  const entry = await getCorpus(env);
  if (!entry) return json({ error: "corpus_unavailable" }, 503);
  const modern = await getModern(env);
  const { runtime } = entry;

  // כל שבע השורות נקראות במקביל; קריאה טורית הוסיפה כחצי שנייה לבקשה.
  const built = await Promise.all(
    MOOD_PRESETS.map((_, preset) => rowFor(env, runtime, modern, preset))
  );
  const rows = built.map((row, preset) => {
    const slice = row.slice(0, pageSize);
    return {
      preset,
      name: MOOD_PRESETS[preset].name,
      total: row.length,
      done: slice.length >= row.length,
      items: slice.map(({ i, sim }) => [runtime.ids[i], sim]),
    };
  });

  const response = json({ v: runtime.version, limit: pageSize, rows }, 200, {
    "Cache-Control": `public, max-age=${EDGE_TTL}, s-maxage=${EDGE_TTL}`,
  });
  if (cache && cacheKey && context.waitUntil) {
    context.waitUntil(cache.put(cacheKey, response.clone()));
  }
  return response;
}
