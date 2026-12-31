// Cloudflare Pages Function: GET /api/meta
// סטטיסטיקה מצרפית של המאגר + רשימת הצירים שקיימים בו. פעם אחת בטעינה.

import { getCorpusMeta } from "../../lib/corpus.js";
import { ALL_AXES } from "../../lib/scores-core.js";
import { edgeCache, readEdge, storeEdge } from "../../lib/edge-cache.js";

const TYPE = { "Content-Type": "application/json; charset=utf-8" };

function payload(meta) {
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
  return JSON.stringify({
    v: meta.v,
    count: meta.count,
    keys,
    axes,
    means,
    stds,
    hasPeak: !!meta.hasPeak,
  });
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const cache = edgeCache();
  const hit = await readEdge(cache, request);

  if (hit && !hit.stale) return hit.res;

  if (hit) {
    context.waitUntil(
      (async () => {
        const meta = await getCorpusMeta(env);
        if (meta) await storeEdge(cache, request, payload(meta), TYPE, null);
      })()
    );
    return hit.res;
  }

  const meta = await getCorpusMeta(env);
  if (!meta) {
    return new Response(JSON.stringify({ error: "corpus_unavailable" }), {
      status: 503,
      headers: { ...TYPE, "Cache-Control": "no-store" },
    });
  }

  const body = payload(meta);
  storeEdge(cache, request, body, TYPE, context.waitUntil);
  return new Response(body, {
    headers: { ...TYPE, "Cache-Control": "public, max-age=60, s-maxage=60" },
  });
}
