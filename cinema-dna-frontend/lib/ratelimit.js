/**
 * הגבלת קצב: חלון של דקה לכל IP, 60 בקשות כברירת מחדל.
 *
 * אפשר לשנות דרך משתנה הסביבה RATE_LIMIT_PER_MINUTE (ערך 0 מכבה את ההגבלה).
 *
 * המונה יושב ב-D1: KV לא מתאים לספירה כי קריאות ממנו חוזרות מגרסה ישנה עד 60
 * שניות, ואז ההגבלה לא נאכפת בפועל. אם אין D1, נשמר מונה מקומי ב-isolate
 * (הגנה חלקית בלבד, אבל לא שוברת את האתר).
 */

const DEFAULT_LIMIT = 60;
const memory = new Map(); // key -> { count, expires }

export function limitPerMinute(env) {
  const raw = Number(env && env.RATE_LIMIT_PER_MINUTE);
  if (Number.isFinite(raw) && raw >= 0) return Math.floor(raw);
  return DEFAULT_LIMIT;
}

function clientIp(request) {
  return (
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For") ||
    "unknown"
  )
    .split(",")[0]
    .trim();
}

/**
 * מחזיר {allowed, remaining, limit, retryAfter}. לא זורק לעולם.
 */
export async function checkRateLimit(env, request) {
  const limit = limitPerMinute(env);
  if (!limit) return { allowed: true, remaining: limit, limit };

  const ip = clientIp(request);
  const windowId = Math.floor(Date.now() / 60000);
  const bucket = `${ip}:${windowId}`;

  if (env.DB) {
    try {
      const expires = Math.floor(Date.now() / 1000) + 180;
      const res = await env.DB.prepare(
        "INSERT INTO rate_limit (bucket, count, expires_at) VALUES (?1, 1, ?2) " +
          "ON CONFLICT(bucket) DO UPDATE SET count = count + 1 RETURNING count"
      )
        .bind(bucket, expires)
        .all();
      const row = res && res.results && res.results[0];
      const count = row && Number(row.count) ? Number(row.count) : 0;
      // אם D1 לא החזיר את המונה — לא מאשרים בלי בקרה, נופלים למונה המקומי
      if (count > 0) {
        return {
          allowed: count <= limit,
          remaining: Math.max(0, limit - count),
          limit,
          retryAfter: 60,
        };
      }
    } catch {
      // D1 לא זמין — ממשיכים למונה המקומי
    }
  }

  const now = Date.now();
  const entry = memory.get(bucket);
  if (!entry || entry.expires < now) {
    memory.set(bucket, { count: 1, expires: now + 60000 });
    return { allowed: true, remaining: limit - 1, limit };
  }
  if (entry.count >= limit) {
    return { allowed: false, remaining: 0, limit, retryAfter: Math.ceil((entry.expires - now) / 1000) };
  }
  entry.count += 1;
  return { allowed: true, remaining: limit - entry.count, limit };
}

export function tooMany(extra = {}) {
  return new Response(JSON.stringify({ error: "rate_limited", ...extra }), {
    status: 429,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Retry-After": "30",
    },
  });
}
