// Cloudflare Pages Function: GET /sitemap.xml
// המפה נבנית מהקטלוג עצמו, כך שכל סרט חדש נכנס אליה בלי קומיט.

import { getCatalog } from "../lib/corpus.js";
import { filmPath, esc } from "../lib/film-page.js";

const SITE = "https://cinema-dna.pages.dev";
const TYPE = { "Content-Type": "application/xml; charset=utf-8" };

let cache = null;

export async function onRequestGet({ env }) {
  if (cache) return new Response(cache, { headers: { ...TYPE, "Cache-Control": "public, max-age=3600" } });

  const raw = await getCatalog(env);
  const today = new Date().toISOString().slice(0, 10);
  let entries = `<url><loc>${SITE}/</loc><lastmod>${today}</lastmod><changefreq>daily</changefreq><priority>1.0</priority></url>
<url><loc>${SITE}/theory</loc><lastmod>${today}</lastmod><changefreq>monthly</changefreq><priority>0.7</priority></url>`;

  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      const films = Array.isArray(parsed) ? parsed : parsed.films || [];
      entries += films
        .filter((f) => f && f.id)
        .map(
          (f) =>
            `<url><loc>${SITE}${esc(filmPath(f))}</loc><lastmod>${today}</lastmod><changefreq>monthly</changefreq><priority>0.6</priority></url>`
        )
        .join("");
    } catch {
      /* נשארים עם שני העמודים הבסיסיים */
    }
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries}</urlset>`;
  cache = xml;
  return new Response(xml, { headers: { ...TYPE, "Cache-Control": "public, max-age=3600" } });
}
