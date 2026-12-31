// Cloudflare Pages Function: GET /api/meta
// סטטיסטיקה מצרפית של המאגר + רשימת הצירים שקיימים בו. פעם אחת בטעינה.

import { getCorpusMeta } from "../../lib/corpus.js";
import { ALL_AXES } from "../../lib/scores-core.js";

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=60, s-maxage=60",
      ...headers,
    },
  });

export async function onRequestGet(context) {
  const { request, env } = context;
  const cache = typeof caches !== "undefined" ? caches.default : null;
  if (cache) {
    const hit = await cache.match(request);
    if (hit) return hit;
  }
  const meta = await getCorpusMeta(env);
  if (!meta) return json({ error: "corpus_unavailable" }, 503, { "Cache-Control": "no-store" });

  const keys = meta.keys || [];
  const means = {};
  const stds = {};
  keys.forEach((key) => {
    means[key] = Number(Number(meta.means?.[key] || 0).toFixed(4));
    stds[key] = Number(Number(meta.stds?.[key] || 1).toFixed(4));
  });

  const axes = ALL_AXES.filter((a) => keys.includes(a.key)).map((a) => ({
    key: a.key,
    min: a.min,
    max: a.max,
  }));

  const response = json({
    v: meta.v,
    count: meta.count,
    keys,
    axes,
    means,
    stds,
    hasPeak: !!meta.hasPeak,
  });
  if (cache && context.waitUntil) {
    context.waitUntil(cache.put(request, response.clone()));
  }
  return response;
}
