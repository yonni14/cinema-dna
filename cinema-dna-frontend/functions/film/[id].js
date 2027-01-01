// Cloudflare Pages Function: GET /film/<id>
// עמוד סרט אמיתי — HTML עם כותרת, תיאור, canonical וקישורים פנימיים.
// זה מה שהופך את הקטלוג מ"עמוד אחד" ל-2,770 עמודים שגוגל יכול לסרוק.

import { getCatalog } from "../../lib/corpus.js";
import { renderFilm, filmTitle, esc } from "../../lib/film-page.js";
import { edgeCache, readEdge, storeEdge } from "../../lib/edge-cache.js";

const TYPE = { "Content-Type": "text/html; charset=utf-8" };
let filmsCache = null;

async function films(env) {
  if (filmsCache) return filmsCache;
  const raw = await getCatalog(env);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : parsed.films;
    if (!Array.isArray(list) || !list.length) return null;
    filmsCache = list;
    return list;
  } catch {
    return null;
  }
}

function notFound() {
  return new Response(
    `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>הסרט לא נמצא — Cinema DNA</title>
<meta name="robots" content="noindex, follow">
<link rel="canonical" href="https://cinema-dna.pages.dev/">
<style>body{margin:0;background:#F4F1EA;color:#141614;font-family:"Heebo",system-ui,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;text-align:center}a{color:#141614}</style>
</head><body><div><h1>הסרט לא נמצא</h1><p>הקטלוג לא מכיר את הכתובת הזו.</p><p><a href="/">חזרה לקטלוג</a> · <a href="/theory">מאחורי הסינון</a></p></div></body></html>`,
    { status: 404, headers: { ...TYPE, "Cache-Control": "no-store" } }
  );
}

export async function onRequestGet(context) {
  const { request, env, params } = context;
  const cache = edgeCache();
  const hit = await readEdge(cache, request);
  if (hit && !hit.stale) return hit.res;

  const list = await films(env);
  if (!list) {
    return new Response("catalog_unavailable", { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  const id = decodeURIComponent(String((params && params.id) || ""));
  const film = list.find((f) => String(f.id) === id);
  if (!film) {
    const miss = notFound();
    if (hit) return hit.res;
    return miss;
  }

  if (hit) {
    context.waitUntil(
      (async () => {
        const html = renderFilm(film, list);
        await storeEdge(cache, request, html, TYPE, null);
      })()
    );
    return hit.res;
  }

  const html = renderFilm(film, list);
  storeEdge(cache, request, html, TYPE, context.waitUntil);
  return new Response(html, {
    headers: { ...TYPE, "Cache-Control": "public, max-age=300, s-maxage=3600" },
  });
}
