/**
 * שכבת קצה לתשובות ציבוריות (קטלוג, מטא, שורות מצב רוח).
 *
 * הכלל: תשובה שנשמרה מוחזרת מיד מה-cache של Cloudflare, גם אם היא בת יותר
 * מדקה — ואז מתרעננת ברקע. כך אין בקשה שמשלמת על קריאת KV של 3.3MB, ופרסום
 * חדש נראה תוך דקה. בלי זה, אתר בשקט תנועה מייצר miss כמעט בכל בקשה.
 */

export const FRESH_MS = 60 * 1000;

const stamp = (res) => Number(res.headers.get("x-stored-at") || 0) || 0;

export function edgeCache() {
  return typeof caches !== "undefined" && caches.default ? caches.default : null;
}

/** מחזיר { hit, stale } או null אם אין עותק. */
export async function readEdge(cache, key) {
  if (!cache || !key) return null;
  const res = await cache.match(key);
  if (!res) return null;
  const at = stamp(res);
  return { res, stale: !at || Date.now() - at > FRESH_MS };
}

export function storeEdge(cache, key, body, headers, waitUntil) {
  if (!cache || !key) return Promise.resolve();
  const res = new Response(body, {
    headers: {
      ...headers,
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
      "x-stored-at": String(Date.now()),
    },
  });
  const put = cache.put(key, res).catch(() => {});
  if (waitUntil) waitUntil(put);
  return put;
}
