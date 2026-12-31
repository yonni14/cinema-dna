// Cloudflare Pages Function: POST /api/mood
//
// שורה אחת מעמוד הבית: פריסט מצב רוח, עמוד אחד של סרטים.
//   { preset: number, offset?: number, limit?: number }
//   → { v, preset, name, total, offset, limit, done, items: [[id, sim], ...] }
//
// החישוב רץ בשרת (lib/moods.js); הדפדפן מקבל מזהים וציוני דמיון בלבד,
// ומבקש את העמוד הבא כשהגולילה מגיעה לקצה השורה.

import { getCorpus, getModern } from "../../lib/corpus.js";
import { MOOD_PRESETS, ROW_CHUNK, ROW_INITIAL, ROW_LIMIT, buildRow } from "../../lib/moods.js";
import { checkRateLimit, tooMany } from "../../lib/ratelimit.js";
import { jsonResponse as json, requireSession } from "../../lib/session.js";

const MAX_PAGE = 100;

export async function onRequestPost({ request, env }) {
  const limit = await checkRateLimit(env, request);
  if (!limit.allowed) return tooMany({ limit: limit.limit });

  const gate = await requireSession(env, request);
  if (gate.response) return gate.response;

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const preset = Number(body.preset);
  if (!Number.isInteger(preset) || preset < 0 || preset >= MOOD_PRESETS.length) {
    return json({ error: "bad_preset" }, 400);
  }

  const entry = await getCorpus(env);
  if (!entry) return json({ error: "corpus_unavailable" }, 503);
  const modern = await getModern(env);

  const row = buildRow(entry.runtime, modern, preset);
  const total = row.length;
  const offset = Math.max(0, Math.min(total, Number(body.offset) || 0));
  const pageSize = Math.min(MAX_PAGE, Math.max(1, Number(body.limit) || ROW_INITIAL));

  // total = כל החברים בשורה (אחרי דדופ); מוצגים עד ROW_LIMIT הסרטים הקרובים ביותר.
  const shownEnd = Math.min(offset + pageSize, ROW_LIMIT);
  const items = row.slice(offset, shownEnd).map(({ i, sim }) => [
    entry.runtime.ids[i],
    sim,
  ]);

  return json({
    v: entry.runtime.version,
    preset,
    name: MOOD_PRESETS[preset].name,
    total,
    offset,
    limit: pageSize,
    chunk: ROW_CHUNK,
    done: offset + items.length >= Math.min(total, ROW_LIMIT),
    items,
  });
}
