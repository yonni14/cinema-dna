/**
 * סשן API: קוקי מזהה, אימות טרנסטיל, מכסת שליפות וקטור וזיהוי דפוס סקירה סדרתי.
 *
 * כל המצב יושב ב-D1 (env.DB). מונה ב-KV לא מתאים לכאן: קריאה אחרי כתיבה
 * מתעכבת עד 60 שניות, ואז גם מכסה וגם הגבלת קצב לא נאכפות בפועל.
 *
 * שני סוגי הגנה נפרדים:
 *   - rate_limit (lib/ratelimit.js): 60 בקשות בדקה לכל IP, לכל נקודת קצה.
 *   - סשן: בקשה בלי סשן תקף (שנוצר אחרי טרנסטיל) לא מקבלת ציונים בכלל.
 *     מעבר למכסה או דפוס סקירה סדרתי מחזירים 403 עם challenge_required.
 */

const COOKIE_NAME = "cdna_s";

export const SESSION_TTL_S = 2 * 60 * 60; // שעתיים, מתארך בכל בקשה
const QUOTA_WINDOW_S = 60 * 60;
export const QUOTA_MAX = 60; // שליפות וקטור (פתיחת סרט / השוואה) בשעה
const OPEN_KEEP = 40; // כמה פתיחות אחרונות נשמרות לזיהוי דפוס
const SEQ_MIN = 10; // צעדים סדרתיים רצופים שמסמנים סקירה שיטתית
const SEQ_STEP = 3; // "סדרתי" = הפרש של עד 3 מקומות במאגר
const RATE_WINDOW_S = 300;
const RATE_MAX = 45; // פתיחות חדשות בחמש דקות
const BLOCK_S = 600;

export const jsonResponse = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers,
    },
  });

export function clientIp(request) {
  return (
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For") ||
    "unknown"
  )
    .split(",")[0]
    .trim();
}

const nowS = () => Math.floor(Date.now() / 1000);

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function cookieValue(request, name) {
  const raw = request.headers.get("Cookie") || "";
  for (const part of raw.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq < 0) continue;
    if (trimmed.slice(0, eq) === name) return trimmed.slice(eq + 1);
  }
  return "";
}

function randomId() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}

export function sessionCookie(sid) {
  return `${COOKIE_NAME}=${sid}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_TTL_S}`;
}

function normalize(row) {
  let opens = [];
  try {
    opens = JSON.parse(row.opens || "[]");
  } catch {
    opens = [];
  }
  if (!Array.isArray(opens)) opens = [];
  return {
    sid: String(row.sid),
    createdAt: Number(row.created_at) || 0,
    seenAt: Number(row.seen_at) || 0,
    expiresAt: Number(row.expires_at) || 0,
    ip: row.ip || "",
    filmFetches: Number(row.film_fetches) || 0,
    windowStart: Number(row.window_start) || 0,
    reauth: Number(row.reauth) || 0,
    opens: opens.filter((o) => o && Number.isFinite(Number(o.o))),
    blockedUntil: Number(row.blocked_until) || 0,
  };
}

export async function loadSession(env, request) {
  if (!env.DB) return null;
  const sid = cookieValue(request, COOKIE_NAME);
  if (!sid) return null;
  try {
    const row = await env.DB.prepare(
      "SELECT sid, created_at, seen_at, expires_at, ip, film_fetches, window_start, reauth, opens, blocked_until " +
        "FROM api_session WHERE sid = ?1"
    )
      .bind(sid)
      .first();
    if (!row) return null;
    const session = normalize(row);
    if (session.expiresAt < nowS()) return null;
    return session;
  } catch {
    return null;
  }
}

export async function saveSession(env, s) {
  if (!env.DB) return;
  try {
    await env.DB.prepare(
      "UPDATE api_session SET seen_at = ?1, expires_at = ?2, film_fetches = ?3, window_start = ?4, " +
        "reauth = ?5, opens = ?6, blocked_until = ?7 WHERE sid = ?8"
    )
      .bind(
        s.seenAt,
        s.expiresAt,
        s.filmFetches,
        s.windowStart,
        s.reauth,
        JSON.stringify(s.opens.slice(-OPEN_KEEP)),
        s.blockedUntil,
        s.sid
      )
      .run();
  } catch {
    /* מצב הסשן נשמר גם בלי הכתיבה; הכתיבה רק מאריכה ומעדכנת מונים */
  }
}

/**
 * ניקוי יזום של טבלאות הזמניות: רשומות rate_limit שפגו, וסשנים שפגו
 * לפני יותר מיממה. רץ בהסתברות נמוכה בכל יצירת סשן, כדי שלא להוסיף
 * שתי כתיבות D1 לכל בקשה.
 */
export async function pruneOld(env) {
  if (!env.DB) return;
  const ts = nowS();
  try {
    await env.DB.prepare("DELETE FROM rate_limit WHERE expires_at < ?1").bind(ts).run();
    await env.DB.prepare("DELETE FROM api_session WHERE expires_at < ?1").bind(ts - 86400).run();
  } catch {
    /* ניקוי הוא תחזוקה; כישלון לא מפיל את הבקשה */
  }
}

export async function createSession(env, ip) {
  const ts = nowS();
  // פרטיות: גם כאן לא נשמר IP גולמי, אלא גיבוב חד-כיווני עם מלח קבוע.
  const ipHash = ip
    ? (await sha256Hex(`${ip}|cinema-dna-session`)).slice(0, 32)
    : "";
  const session = {
    sid: randomId(),
    createdAt: ts,
    seenAt: ts,
    expiresAt: ts + SESSION_TTL_S,
    ip: ipHash,
    filmFetches: 0,
    windowStart: ts,
    reauth: 0,
    opens: [],
    blockedUntil: 0,
  };
  if (env.DB) {
    await env.DB.prepare(
      "INSERT INTO api_session (sid, created_at, seen_at, expires_at, ip, film_fetches, window_start, reauth, opens, blocked_until) " +
        "VALUES (?1, ?2, ?3, ?4, ?5, 0, ?2, 0, '[]', 0)"
    )
      .bind(session.sid, ts, ts, session.expiresAt, ipHash)
      .run();
  }
  if (env.DB && Math.random() < 0.1) {
    await pruneOld(env);
  }
  return session;
}

/**
 * אימות טוקן טרנסטיל מול השרת של Cloudflare.
 * בלי TURNSTILE_SECRET (סביבת פיתוח) האימות מדולג — וזה מדווח ללקוח ב-/api/session.
 */
export async function verifyTurnstile(env, token, ip) {
  const secret = env.TURNSTILE_SECRET;
  if (!secret) return { ok: true, skipped: true };
  if (!token || typeof token !== "string") return { ok: false, codes: ["missing-token"] };
  try {
    const form = new FormData();
    form.append("secret", secret);
    form.append("response", token);
    if (ip && ip !== "unknown") form.append("remoteip", ip);
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: form,
    });
    const data = await res.json();
    return { ok: !!data.success, codes: data["error-codes"] || [] };
  } catch {
    return { ok: false, codes: ["verify-request-failed"] };
  }
}

export function challengeRequired(reason = "session") {
  return jsonResponse({ error: "challenge_required", reason }, 403);
}

export function blockedResponse(until) {
  return jsonResponse(
    { error: "enumeration_blocked", until, message: "too many films opened in sequence" },
    403
  );
}

/**
 * שער הסשן: מחזיר { session } או { response } (403).
 * סשן חסום מקבל 403 עם מועד השחרור.
 */
export async function requireSession(env, request) {
  const session = await loadSession(env, request);
  if (!session) return { response: challengeRequired("session") };
  const ts = nowS();
  if (session.blockedUntil > ts) return { response: blockedResponse(session.blockedUntil) };
  return { session };
}

export function quotaInfo(s) {
  const ts = nowS();
  const used = ts - s.windowStart >= QUOTA_WINDOW_S ? 0 : s.filmFetches;
  return { used, max: QUOTA_MAX, windowSeconds: QUOTA_WINDOW_S };
}

export function overQuota(s) {
  return quotaInfo(s).used >= QUOTA_MAX;
}

export function resetQuota(s) {
  s.filmFetches = 0;
  s.windowStart = nowS();
  s.reauth += 1;
}

function isSequential(opens) {
  if (opens.length < SEQ_MIN + 1) return false;
  const tail = opens.slice(-(SEQ_MIN + 1)).map((o) => Number(o.o));
  let direction = 0;
  for (let i = 1; i < tail.length; i += 1) {
    const step = tail[i] - tail[i - 1];
    if (step === 0 || Math.abs(step) > SEQ_STEP) return false;
    const sign = step > 0 ? 1 : -1;
    if (direction === 0) direction = sign;
    else if (direction !== sign) return false;
  }
  return true;
}

/**
 * רושם פתיחת סרט (אינדקס במאגר). פתיחה חוזרת של אותו סרט לא נספרת שוב.
 * מחזיר { blocked } — true כשזוהה דפוס סקירה שיטתי או קצב פתיחות חריג.
 */
export function recordOpen(s, ord) {
  const ts = nowS();
  if (ts - s.windowStart >= QUOTA_WINDOW_S) {
    s.windowStart = ts;
    s.filmFetches = 0;
  }
  const key = Number(ord);
  if (!Number.isFinite(key)) return { blocked: false, isNew: false };

  const isNew = !s.opens.some((o) => Number(o.o) === key);
  if (isNew) {
    s.opens.push({ o: key, t: ts });
    if (s.opens.length > OPEN_KEEP) s.opens.splice(0, s.opens.length - OPEN_KEEP);
    s.filmFetches += 1;
    if (isSequential(s.opens)) {
      s.blockedUntil = ts + BLOCK_S;
      return { blocked: true, isNew: true };
    }
    const recent = s.opens.filter((o) => ts - Number(o.t) <= RATE_WINDOW_S);
    if (recent.length > RATE_MAX) {
      s.blockedUntil = ts + BLOCK_S;
      return { blocked: true, isNew: true };
    }
  }
  return { blocked: false, isNew };
}
