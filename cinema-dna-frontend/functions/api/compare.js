// Cloudflare Pages Function: GET /api/compare?film=<selected>&with=<other>
//
// ניתוח ההשוואה בין שני סרטים — לפי דרישה, בלי וקטורים של סרטים אחרים.
// מחזיר רק את הפער בכל ציר (סרט נבחר פחות סרט השוואה), את ציון הדמיון,
// את מרחק הוקטור המשוקלל ואת בונוס הבמאי. שום וקטור לא יורד לדפדפן.
//
//   { v, film, with, sim, distance, bonus, axes: {key: delta} }
//
// כל בקשה נספרת במכסת שליפות הווקטור של הסשן (כמו פתיחת סרט), כי הפערים
// חושפים את אותו מידע ברמת סרט בודד.

import { getCorpus } from "../../lib/corpus.js";
import { DEFAULT_WEIGHTS, rankAll, filmVector } from "../../lib/scores-core.js";
import { checkRateLimit, tooMany } from "../../lib/ratelimit.js";
import {
  challengeRequired,
  clientIp,
  jsonResponse as json,
  overQuota,
  quotaInfo,
  requireSession,
  resetQuota,
  saveSession,
  verifyTurnstile,
} from "../../lib/session.js";

const round1 = (value) => Math.round(value * 10) / 10;

export async function onRequestGet({ request, env }) {
  const limit = await checkRateLimit(env, request);
  if (!limit.allowed) return tooMany({ limit: limit.limit });

  const gate = await requireSession(env, request);
  if (gate.response) return gate.response;
  const session = gate.session;

  const entry = await getCorpus(env);
  if (!entry) return json({ error: "corpus_unavailable" }, 503);
  const { runtime } = entry;

  const url = new URL(request.url);
  const filmId = (url.searchParams.get("film") || "").trim();
  const withId = (url.searchParams.get("with") || "").trim();
  const aIdx = runtime.index.get(filmId);
  const bIdx = runtime.index.get(withId);
  if (aIdx === undefined || bIdx === undefined) return json({ error: "not_found" }, 404);
  if (aIdx === bIdx) return json({ error: "same_film" }, 400);

  if (overQuota(session)) {
    const token = request.headers.get("x-turnstile-token") || "";
    const check = token ? await verifyTurnstile(env, token, clientIp(request)) : { ok: false };
    if (!check.ok) {
      await saveSession(env, session);
      return challengeRequired("quota");
    }
    resetQuota(session);
  }
  session.filmFetches += 1;
  session.seenAt = Math.floor(Date.now() / 1000);
  await saveSession(env, session);

  const scores = rankAll(runtime, aIdx, {});
  const sim = Number.isFinite(scores[bIdx]) ? scores[bIdx] : null;

  const za = runtime.z[aIdx];
  const zb = runtime.z[bIdx];
  let distance = 0;
  runtime.keys.forEach((key, j) => {
    const w = Number(DEFAULT_WEIGHTS[key] ?? 1);
    if (w <= 0) return;
    distance += w * Math.abs(za[j] - zb[j]);
  });

  const va = filmVector(runtime, aIdx);
  const vb = filmVector(runtime, bIdx);
  const axes = {};
  runtime.keys.forEach((key) => {
    axes[key] = round1(Number(va[key] || 0) - Number(vb[key] || 0));
  });

  const dirA = String(runtime.dir[aIdx] || "");
  const dirB = String(runtime.dir[bIdx] || "");
  const bonus = dirA && dirA !== "לא ידוע" && dirA === dirB ? 6 : 0;

  return json({
    v: runtime.version,
    film: filmId,
    with: withId,
    sim,
    distance: Math.round(distance * 1000) / 1000,
    bonus,
    axes,
    quota: quotaInfo(session),
  });
}
