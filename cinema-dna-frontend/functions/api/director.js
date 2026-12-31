// Cloudflare Pages Function: GET /api/director?name=<name>
// ממוצע הצירים של כל סרטי הבמאי — מצרפית בלבד, לתצוגת דף הבמאי.

import { getCorpus } from "../../lib/corpus.js";
import { filmVector } from "../../lib/scores-core.js";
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

export async function onRequestGet({ request, env }) {
  const limit = await checkRateLimit(env, request);
  if (!limit.allowed) return tooMany({ limit: limit.limit });

  const entry = await getCorpus(env);
  if (!entry) return json({ error: "corpus_unavailable" }, 503);

  const { runtime } = entry;
  const name = (new URL(request.url).searchParams.get("name") || "").trim();
  if (!name) return json({ error: "missing_name" }, 400);

  const wanted = name.toLowerCase();
  const hits = [];
  for (let i = 0; i < runtime.ids.length; i++) {
    if (String(runtime.dir[i] || "").toLowerCase() === wanted) hits.push(i);
  }
  if (!hits.length) return json({ count: 0, avg: null });

  const avg = {};
  runtime.keys.forEach((key) => {
    let sum = 0;
    hits.forEach((i) => {
      sum += filmVector(runtime, i)[key];
    });
    avg[key] = Number((sum / hits.length).toFixed(1));
  });

  return json({ v: runtime.version, count: hits.length, avg });
}
