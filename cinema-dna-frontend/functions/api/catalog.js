// Cloudflare Pages Function: GET /api/catalog
// הקטלוג הפומבי — מטא-דאטה בלבד, בלי ציונים. יושב ב-KV (catalog:current)
// ונכתב בכל הרצת פרסום, כך שאין קובץ כבד בריפו ואין קומיט לעדכון קורפוס.
//
// שכבת קצה: התשובה נשמרת ב-cache של Cloudflare (caches.default), כך שבקשה
// שנייה מגיעה מה-PoP בלי קריאת KV ובלי הפעלה קרה של הפונקציה. 60 שניות בלבד,
// כדי שפרסום חדש יופיע מיד אחרי דקה.

import { getCatalog } from "../../lib/corpus.js";

const EDGE_TTL = 60;

export async function onRequestGet(context) {
  const { request, env } = context;
  const cache = typeof caches !== "undefined" ? caches.default : null;

  if (cache) {
    const hit = await cache.match(request);
    if (hit) return hit;
  }

  const catalog = await getCatalog(env);
  if (!catalog) {
    return new Response(JSON.stringify({ error: "catalog_unavailable" }), {
      status: 503,
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  const response = new Response(catalog, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": `public, max-age=${EDGE_TTL}, s-maxage=${EDGE_TTL}`,
    },
  });

  if (cache && context.waitUntil) {
    context.waitUntil(cache.put(request, response.clone()));
  }
  return response;
}
