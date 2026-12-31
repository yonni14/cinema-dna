// Cloudflare Pages Function: GET /api/catalog
// הקטלוג הפומבי — מטא-דאטה בלבד, בלי ציונים. יושב ב-KV (catalog:current)
// ונכתב בכל הרצת פרסום, כך שאין קובץ כבד בריפו ואין קומיט לעדכון קורפוס.
//
// שכבת קצה: עותק ב-cache של Cloudflare מוחזר מיד (גם כשהוא בן יותר מדקה),
// ובמקביל מתרענן ברקע. 3.3MB מ-KV בכל בקשה היו העלות הגדולה ביותר בטעינה.

import { getCatalog } from "../../lib/corpus.js";
import { edgeCache, readEdge, storeEdge } from "../../lib/edge-cache.js";

const TYPE = { "Content-Type": "application/json; charset=utf-8" };

export async function onRequestGet(context) {
  const { request, env } = context;
  const cache = edgeCache();
  const hit = await readEdge(cache, request);

  if (hit && !hit.stale) return hit.res;

  if (hit) {
    context.waitUntil(
      (async () => {
        const catalog = await getCatalog(env);
        if (catalog) await storeEdge(cache, request, catalog, TYPE, null);
      })()
    );
    return hit.res;
  }

  const catalog = await getCatalog(env);
  if (!catalog) {
    return new Response(JSON.stringify({ error: "catalog_unavailable" }), {
      status: 503,
      headers: { ...TYPE, "Cache-Control": "no-store" },
    });
  }

  storeEdge(cache, request, catalog, TYPE, context.waitUntil);
  return new Response(catalog, {
    headers: { ...TYPE, "Cache-Control": "public, max-age=60, s-maxage=60" },
  });
}
