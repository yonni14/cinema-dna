// Cloudflare Pages Function: POST /api/rank
//
// גוף הבקשה:
//   {
//     v?: number,                 // גרסת המאגר שהלקוח מכיר
//     film?: string|null,         // מזהה הסרט הנבחר; null = אין בחירה (קטלוג מסונן)
//     weights?: {axis: number},   // משקלי הצירים מהמסך
//     dna?: {axis: [min,max]},    // מסנני הסליידרים
//     content?: {maxViolence, maxSexual},  // מסנני סף
//     offset?: number,            // דף: מאיזה מקום ברשימה
//     limit?: number              // גודל דף (ברירת מחדל 40, תקרה 100)
//   }
//
// התשובה מכילה רק את העמוד המבוקש — מזהי סרטים וציון דמיון לכל אחד,
// וסך הסרטים שעוברים את הסינון. אין וקטורים של סרטים אחרים ואין מערך
// ציונים לכל המאגר. וקטור הסרט הנבחר עצמו חוזר ב-target, כי הכרטיס מציג אותו.
//
//   { v, count, total, offset, limit, done, items: [[id, sim|null], ...], target?: {id, dna, ...} }

import { getCorpus, getFilmDetail } from "../../lib/corpus.js";
import { rankAll, passesFilters, filmVector } from "../../lib/scores-core.js";
import { checkRateLimit, tooMany } from "../../lib/ratelimit.js";
import {
  challengeRequired,
  clientIp,
  jsonResponse as json,
  overQuota,
  quotaInfo,
  recordOpen,
  requireSession,
  resetQuota,
  saveSession,
  verifyTurnstile,
  blockedResponse,
} from "../../lib/session.js";

const DEFAULT_PAGE = 40;
const MAX_PAGE = 100;

const toInt = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.floor(n) : fallback;
};

export async function onRequestPost({ request, env }) {
  const limit = await checkRateLimit(env, request);
  if (!limit.allowed) return tooMany({ limit: limit.limit });

  const gate = await requireSession(env, request);
  if (gate.response) return gate.response;
  const session = gate.session;

  const entry = await getCorpus(env);
  if (!entry) return json({ error: "corpus_unavailable" }, 503);

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const { runtime } = entry;
  const n = runtime.ids.length;
  const filmId = typeof body.film === "string" ? body.film : null;
  const targetIdx = filmId !== null ? runtime.index.get(filmId) : undefined;
  const hasTarget = filmId !== null && targetIdx !== undefined;

  // פתיחת סרט היא יחידת מכסה (פעם אחת לכל סרט בסשן). מעבר למכסה דורש
  // טרנסטיל חדש; פתיחה בסדר עולה לאורך המאגר חוסמת את הסשן.
  if (hasTarget) {
    if (overQuota(session)) {
      const token = request.headers.get("x-turnstile-token") || "";
      const check = token ? await verifyTurnstile(env, token, clientIp(request)) : { ok: false };
      if (!check.ok) {
        await saveSession(env, session);
        return challengeRequired("quota");
      }
      resetQuota(session);
    }
    const opened = recordOpen(session, targetIdx);
    if (opened.blocked) {
      await saveSession(env, session);
      return blockedResponse(session.blockedUntil);
    }
  }
  session.seenAt = Math.floor(Date.now() / 1000);
  await saveSession(env, session);

  const dnaFilters = body.dna && typeof body.dna === "object" ? body.dna : null;
  const content = body.content && typeof body.content === "object" ? body.content : null;
  const offset = Math.max(0, toInt(body.offset, 0));
  const pageSize = Math.min(MAX_PAGE, Math.max(1, toInt(body.limit, DEFAULT_PAGE)));

  let items = [];
  let total = 0;
  let scores = null;

  if (hasTarget) {
    scores = rankAll(runtime, targetIdx, body.weights || {});
    const order = [];
    for (let i = 0; i < n; i += 1) {
      if (i === targetIdx) continue;
      if (!passesFilters(runtime, i, dnaFilters, content)) continue;
      order.push(i);
    }
    order.sort((a, b) => (scores[b] || 0) - (scores[a] || 0));
    total = order.length;
    items = order.slice(offset, offset + pageSize).map((i) => {
      const sim = Number.isFinite(scores[i]) ? scores[i] : null;
      return [runtime.ids[i], sim];
    });
  } else {
    const passing = [];
    for (let i = 0; i < n; i += 1) {
      if (passesFilters(runtime, i, dnaFilters, content)) passing.push(i);
    }
    total = passing.length;
    items = passing.slice(offset, offset + pageSize).map((i) => [runtime.ids[i], null]);
  }

  const payload = {
    v: runtime.version,
    count: n,
    total,
    offset,
    limit: pageSize,
    done: offset + items.length >= total,
    items,
    quota: quotaInfo(session),
  };

  if (hasTarget) {
    // הפירוט (תקציר, תמות, ויקי) לא יורד בקטלוג אלא כאן, עם פתיחת הסרט.
    const targetId = runtime.ids[targetIdx];
    const detail = await getFilmDetail(env, targetId);
    payload.target = {
      id: targetId,
      detail: detail || null,
      dna: filmVector(runtime, targetIdx),
      peak_violence_threshold: runtime.pv[targetIdx] ?? null,
      peak_sexuality_threshold: runtime.ps[targetIdx] ?? null,
    };
  }

  return json(payload, 200, {
    "X-RateLimit-Limit": String(limit.limit),
    "X-RateLimit-Remaining": String(limit.remaining),
  });
}
