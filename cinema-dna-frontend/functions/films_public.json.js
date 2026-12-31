// Cloudflare Pages Function: GET /films_public.json
// הקטלוג הפומבי — מטא-דאטה בלבד, בלי ציונים. יושב ב-KV (catalog:current) ונכתב
// בכל הרצת פרסום, כך שאין קובץ של 2MB בריפו ואין קומיט לעדכון קורפוס.

import { getCatalog } from "../lib/corpus.js";

export async function onRequestGet({ env }) {
  const catalog = await getCatalog(env);
  if (!catalog) {
    return new Response(JSON.stringify({ error: "catalog_unavailable" }), {
      status: 503,
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  return new Response(catalog, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=3600",
    },
  });
}
