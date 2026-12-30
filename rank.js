// Cloudflare Pages Function: POST /api/rank
//
// גוף הבקשה:
//   {
//     v?: number,                 // גרסת המאגר שהלקוח מכיר (אם תואמת — התשובה לפי אינדקס)
//     film?: string|null,         // מזהה הסרט הנבחר; null = אין בחירה
//     weights?: {axis: number},   // משקלי הצירים מהמסך
//     dna?: {axis: [min,max]},    // מסנני הסליידרים
//     content?: {maxViolence, maxSexual}  // מסנני סף
//   }
//
// התשובה:
//   { v, count, s: number[]|null, pass: number[], ids?: string[], target?: {id, dna, ...} }
//   s[i] ו-pass[i] מתייחסים לאינדקס i במאגר (או ל-ids[i] כשהגרסאות לא תואמות).

import { getCorpus } from "../../lib/corpus.js";
import { rankAll, passesFilters, filmVector } from "../../lib/scores-core.js";
import { checkRateLimit, tooMany } from "../../lib/ratelimit.js";

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers,
    },
  });

export async function onRequestPost({ request, env }) {
  const limit = await checkRateLimit(env, request);
  if (!limit.allowed) return tooMany({ limit: limit.limit });

  const entry = await getCorpus(env);
  if (!entry) return json({ error: "corpus_unavailable" }, 503);

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const { runtime } = entry;
  const n = runtime.ids.length;
  const clientVersion = Number(body.v);
  const sameVersion = Number.isFinite(clientVersion) && clientVersion === runtime.version;

  const filmId = typeof body.film === "string" ? body.film : null;
  const targetIdx = filmId !== null ? runtime.index.get(filmId) : undefined;

  let scores = null;
  if (filmId !== null && targetIdx !== undefined) {
    scores = rankAll(runtime, targetIdx, body.weights || {});
  }

  const pass = new Array(n);
  const dnaFilters = body.dna && typeof body.dna === "object" ? body.dna : null;
  const content = body.content && typeof body.content === "object" ? body.content : null;
  for (let i = 0; i < n; i++) {
    pass[i] = passesFilters(runtime, i, dnaFilters, content) ? 1 : 0;
  }

  const payload = {
    v: runtime.version,
    count: n,
    s: scores ? Array.from(scores, (x) => (Number.isFinite(x) ? x : null)) : null,
    pass,
  };
  if (!sameVersion) payload.ids = runtime.ids;
  if (scores) {
    payload.target = {
      id: runtime.ids[targetIdx],
      dna: filmVector(runtime, targetIdx),
      peak_violence_threshold: runtime.pv[targetIdx] ?? null,
      peak_sexuality_threshold: runtime.ps[targetIdx] ?? null,
    };
  }

  return json(payload, 200, { "X-RateLimit-Limit": String(limit.limit), "X-RateLimit-Remaining": String(limit.remaining) });
}
