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

export async function onRequestPost({ request, env }) {
  const limit = await checkRateLimit(env, request);
  if (!limit.allowed) return tooMany({ limit: limit.limit });

  const gate = await requireSession(env, request);
  if (gate.response) return gate.response;

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const pageSize = Math.min(MAX_PAGE, Math.max(1, Number(body.limit) || ROW_INITIAL));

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

  return json({ v: runtime.version, limit: pageSize, rows });
}
