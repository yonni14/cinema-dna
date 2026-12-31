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

  // מטמון שורה שלמה ב-KV לפי גרסת המאגר והפריסט: החישוב הכבד (2,770 וקטורים,
  // דמיון וסינון כפולים) רץ פעם אחת לכל גרסה, וכל isolate אחר קורא מחרוזת אחת.
  const rowKey = `moods:${entry.runtime.version}:${preset}`;
  let row = null;
  if (env.SCORES_KV) {
    try {
      row = await env.SCORES_KV.get(rowKey, "json");
    } catch {
      row = null;
    }
  }
  if (!Array.isArray(row)) {
    row = buildRow(entry.runtime, modern, preset);
    if (env.SCORES_KV && row.length) {
      try {
        await env.SCORES_KV.put(rowKey, JSON.stringify(row));
      } catch {
        /* מטמון הוא אופטימיזציה בלבד */
      }
    }
  }
  const total = row.length;
  const offset = Math.max(0, Math.min(total, Number(body.offset) || 0));
  const pageSize = Math.min(MAX_PAGE, Math.max(1, Number(body.limit) || ROW_INITIAL));

  // כל השורה זמינה לגלילה: total = כל החברים (אחרי דדופ), והדפדפן מבקש עוד עמודים.
  const shownEnd = Math.min(offset + pageSize, row.length);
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
    done: offset + items.length >= total,
    items,
  });
}
