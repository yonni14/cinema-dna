/**
 * הגבלת קצב בסיסית: חלון של דקה לכל IP.
 *
 * ברירת המחדל: 60 בקשות בדקה. אפשר לשנות דרך משתנה הסביבה RATE_LIMIT_PER_MINUTE
 * (ערך 0 מכבה את ההגבלה). המונה יושב ב-KV כשקיים binding; בלי KV נשמר מונה
 * מקומי ב-isolate (הגנה חלקית בלבד, אבל לא שוברת את האתר).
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
  ).split(",")[0].trim();
}

/**
 * מחזיר {allowed, remaining, limit, retryAfter}. לא זורק לעולם.
 */
export async function checkRateLimit(env, request) {
  const limit = limitPerMinute(env);
  if (!limit) return { allowed: true, remaining: limit, limit };

  const ip = clientIp(request);
  const windowId = Math.floor(Date.now() / 60000);
  const key = `rl:${ip}:${windowId}`;

  if (env.SCORES_KV) {
    try {
      const current = Number((await env.SCORES_KV.get(key)) || 0);
      if (current >= limit) {
        return { allowed: false, remaining: 0, limit, retryAfter: 60 - (Date.now() % 60000) / 1000 };
      }
      await env.SCORES_KV.put(key, String(current + 1), { expirationTtl: 120 });
      return { allowed: true, remaining: Math.max(0, limit - current - 1), limit };
    } catch {
      // KV לא זמין — ממשיכים למונה המקומי
    }
  }

  const now = Date.now();
  const entry = memory.get(key);
  if (!entry || entry.expires < now) {
    memory.set(key, { count: 1, expires: now + 60000 });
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
