// Cloudflare Pages Function: GET /api/film/:id
// וקטור הציונים של סרט בודד — נדרש לפתיחת סרט ולחלון ההשוואה.
// כל בקשה מוגבלת בקצב, כך שאין כאן מסלול להורדת כל הקורפוס.

import { getCorpus } from "../../../lib/corpus.js";
import { filmVector } from "../../../lib/scores-core.js";
import { checkRateLimit, tooMany } from "../../../lib/ratelimit.js";

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers,
    },
  });

export async function onRequestGet({ params, request, env }) {
  const limit = await checkRateLimit(env, request);
  if (!limit.allowed) return tooMany({ limit: limit.limit });

  const entry = await getCorpus(env);
  if (!entry) return json({ error: "corpus_unavailable" }, 503);

  const { runtime } = entry;
  const id = String(params.id || "");
  const idx = runtime.index.get(id);
  if (idx === undefined) return json({ error: "not_found" }, 404);

  return json({
    v: runtime.version,
    id,
    dna: filmVector(runtime, idx),
    peak_violence_threshold: runtime.pv[idx] ?? null,
    peak_sexuality_threshold: runtime.ps[idx] ?? null,
  });
}
