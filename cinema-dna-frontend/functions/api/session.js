// Cloudflare Pages Function: POST /api/session
//
// יוצר סשן API אחרי אימות טרנסטיל (בלתי-נראה). הסשן הוא קוקי HttpOnly,
// ובקשות ציונים בלעדיו מקבלות 403 challenge_required.
//
// POST { token }  — טוקן טרנסטיל מהדפדפן; מחזיר Set-Cookie.
// GET             — האם יש סשן תקף, והאם טרנסטיל מוגדר בשרת.

import {
  clientIp,
  createSession,
  jsonResponse,
  loadSession,
  resetQuota,
  saveSession,
  sessionCookie,
  verifyTurnstile,
  SESSION_TTL_S,
} from "../../lib/session.js";
import { checkRateLimit, tooMany } from "../../lib/ratelimit.js";

export async function onRequestPost({ request, env }) {
  const limit = await checkRateLimit(env, request);
  if (!limit.allowed) return tooMany({ limit: limit.limit });

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const token = (body && body.token) || request.headers.get("x-turnstile-token") || "";
  const ip = clientIp(request);
  const check = await verifyTurnstile(env, token, ip);
  if (!check.ok) {
    return jsonResponse({ error: "challenge_failed", codes: check.codes || [] }, 403);
  }

  // סשן קיים: מאריכים ומאפסים את המכסה (זה בדיוק מה שטרנסטיל חדש אמור לאפשר).
  const existing = await loadSession(env, request);
  if (existing) {
    resetQuota(existing);
    existing.seenAt = Math.floor(Date.now() / 1000);
    existing.expiresAt = existing.seenAt + SESSION_TTL_S;
    existing.blockedUntil = 0;
    await saveSession(env, existing);
    return jsonResponse(
      { ok: true, renewed: true, turnstile: !!env.TURNSTILE_SECRET, expires_in: SESSION_TTL_S },
      200,
      { "Set-Cookie": sessionCookie(existing.sid) }
    );
  }

  const session = await createSession(env, ip);
  return jsonResponse(
    { ok: true, renewed: false, turnstile: !!env.TURNSTILE_SECRET, expires_in: SESSION_TTL_S },
    200,
    { "Set-Cookie": sessionCookie(session.sid) }
  );
}

export async function onRequestGet({ request, env }) {
  const session = await loadSession(env, request);
  return jsonResponse({
    ok: !!session,
    turnstile: !!env.TURNSTILE_SECRET,
    blocked: !!session && session.blockedUntil > Math.floor(Date.now() / 1000),
  });
}
