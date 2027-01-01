/**
 * טעינת מאגר הציונים בצד השרת.
 *
 * מקור האמת הוא D1 (טבלאות film_scores + corpus_meta). KV משמש שכבת חימום:
 * מפתח אחד עם הבלוב המלא, עותק בכל PoP. אם אין KV (למשל בסביבה מקומית),
 * הנתונים נבנים מ-D1. התוצאה נשמרת בזיכרון ה-isolate לזמן קצר כדי שלא כל
 * בקשה תשלם על הקריאה.
 */

import { buildRuntime } from "./scores-core.js";

const KV_KEY = "corpus:current";
const CATALOG_KEY = "catalog:current";
const CACHE_TTL_MS = 60 * 1000;

let cache = null; // { version, runtime, at }

function fresh(entry) {
  return entry && Date.now() - entry.at < CACHE_TTL_MS;
}

async function fromKv(env) {
  if (!env.SCORES_KV) return null;
  try {
    const raw = await env.SCORES_KV.get(KV_KEY, "json");
    if (!raw || !Array.isArray(raw.ids) || !raw.ids.length) return null;
    return raw;
  } catch {
    return null;
  }
}

async function metaValue(env, name) {
  try {
    const row = await env.DB.prepare("SELECT value FROM corpus_meta WHERE name = ?1").bind(name).first();
    return row ? row.value : null;
  } catch {
    return null;
  }
}

async function fromD1(env) {
  if (!env.DB) return null;
  const metaRaw = await metaValue(env, "meta");
  if (!metaRaw) return null;
  const meta = JSON.parse(metaRaw);

  const { results } = await env.DB.prepare(
    "SELECT film_id, vector, pv, ps, director FROM film_scores ORDER BY ord"
  ).all();
  const rows = results || [];
  if (!rows.length) return null;

  // מקורות הדמיון נשמרים בגושים (מגבלת גודל ערך בודד)
  const countRaw = await metaValue(env, "sources:count");
  let src = null;
  if (countRaw) {
    const count = Number(countRaw);
    const parts = [];
    for (let i = 0; i < count; i++) {
      const part = await metaValue(env, `sources:${i}`);
      if (part === null) {
        parts.length = 0;
        break;
      }
      parts.push(part);
    }
    if (parts.length) {
      try {
        src = JSON.parse(parts.join(""));
      } catch {
        src = null;
      }
    }
  }

  return {
    v: meta.v,
    keys: meta.keys,
    means: meta.means,
    stds: meta.stds,
    ids: rows.map((r) => r.film_id),
    vec: rows.map((r) => {
      try {
        return JSON.parse(r.vector);
      } catch {
        return [];
      }
    }),
    pv: rows.map((r) => (r.pv === null || r.pv === undefined ? null : Number(r.pv))),
    ps: rows.map((r) => (r.ps === null || r.ps === undefined ? null : Number(r.ps))),
    dir: rows.map((r) => r.director || ""),
    src,
  };
}

let catalogState = null; // { at, films, details, publicJson }

// שדות הפירוט הכבדים: description, themes, wiki_url. הם 39% מגודל הקטלוג
// (1.17MB מתוך 2.99MB) ואין בהם שימוש אלא בסרט שנפתח — אז הם לא יורדים
// בטעינה הראשונה. הם נשלחים יחד עם הציונים ב-/api/rank (target.detail)
// וב-/api/film/:id. הרשימה כאן היא מקור האמת גם לבדיקה tools/verify_catalog.
// שדות ציונים שאסור שייצאו מהקטלוג הפומבי. ההגנה כאן ולא רק בכלי הפרסום:
// גל שנכנס ל-KV בלי לעבור דרך publicFilms() לא ידליף ציונים בכל מקרה.
export const CATALOG_SECRET_FIELDS = [
  "dna",
  "cognitive_effort",
  "closing_resonance",
  "peak_violence_threshold",
  "peak_sexuality_threshold",
  "confidence",
];

export const CATALOG_DETAIL_FIELDS = ["description", "themes", "wiki_url"];

function splitCatalog(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const films = Array.isArray(parsed) ? parsed : parsed.films;
  if (!Array.isArray(films)) return null;

  const details = new Map();
  const slim = films.map((film) => {
    if (!film || typeof film !== "object") return film;
    const copy = { ...film };
    const detail = {};
    let has = false;
    CATALOG_DETAIL_FIELDS.forEach((key) => {
      if (key in copy) {
        detail[key] = copy[key];
        delete copy[key];
        has = true;
      }
    });
    if (has) details.set(String(copy.id), detail);
    // ההגנה כאן ולא רק בכלי הפרסום: גל שנכנס ל-KV בלי לעבור דרך
    // publicFilms() לא ידליף ציונים בכל מקרה.
    CATALOG_SECRET_FIELDS.forEach((key) => {
      delete copy[key];
    });
    return copy;
  });

  const publicJson = Array.isArray(parsed)
    ? JSON.stringify(slim)
    : JSON.stringify({ ...parsed, films: slim });
  return { films, details, publicJson };
}

/**
 * הקטלוג הפומבי (מטא-דאטה בלבד, בלי ציונים) יושב ב-KV ומגיע דרך /api/catalog.
 * קריאה אחת של הבלוב, פירוק אחד, ושלוש תצוגות מאותו פירוק: הקטלוג המצומצם
 * לדפדפן, רשימת הסרטים המלאה לעמודי הסרט, ומפת הפירוט לפתיחת סרט.
 */
async function loadCatalogState(env) {
  if (catalogState && fresh(catalogState)) return catalogState;
  if (!env.SCORES_KV) return null;
  try {
    const raw = await env.SCORES_KV.get(CATALOG_KEY);
    if (!raw) return null;
    const split = splitCatalog(raw);
    if (!split) return null;
    catalogState = { at: Date.now(), ...split };
    return catalogState;
  } catch {
    return null;
  }
}

/** הקטלוג הפומבי למשלוח (בלי ציונים, בלי שדות פירוט). */
export async function getCatalog(env) {
  const state = await loadCatalogState(env);
  return state ? state.publicJson : null;
}

/** רשימת הסרטים המלאה, כולל description/themes/wiki_url — צד שרת בלבד. */
export async function getCatalogFilms(env) {
  const state = await loadCatalogState(env);
  return state ? state.films : null;
}

/** פירוט הסרט הבודד לפתיחה: description, themes, wiki_url. */
export async function getFilmDetail(env, id) {
  const state = await loadCatalogState(env);
  if (!state) return null;
  return state.details.get(String(id)) || null;
}

let modernCache = null;

/**
 * דגל "מודרני" לכל סרט לפי סדר המאגר (אותו סדר כמו film_scores.ord):
 * ביט אחד לכל סרט, ארוז כמחרוזת hex (1,870 ביטים = 468 תווים).
 * שורות המצב רוח מציגות קודם סרטים מ-1990 ואילך, ואין להן גישה לשנת ההפצה
 * (הקטלוג עצמו כבד מדי לקריאה בתוך Pages Function).
 */
export async function getModern(env) {
  if (modernCache && fresh(modernCache)) return modernCache.data;
  const raw = await metaValue(env, "modern");
  if (!raw) return null;
  const hex = String(raw).trim();
  if (!/^[0-9a-f]+$/i.test(hex)) return null;
  const flags = new Uint8Array(hex.length * 4);
  for (let i = 0; i < hex.length; i += 1) {
    const nib = parseInt(hex[i], 16);
    flags[i * 4] = (nib >> 3) & 1;
    flags[i * 4 + 1] = (nib >> 2) & 1;
    flags[i * 4 + 2] = (nib >> 1) & 1;
    flags[i * 4 + 3] = nib & 1;
  }
  modernCache = { data: flags, at: Date.now() };
  return flags;
}

let metaCache = null;

/**
 * מטא-דאטה בלבד (בלי לבנות את כל הייצוג בזיכרון) — למסלול הטעינה הראשון.
 * קורא שורה קטנה מ-D1; אם אין D1, נופל לבלוב של KV.
 */
export async function getCorpusMeta(env) {
  if (metaCache && fresh(metaCache)) return metaCache.data;
  const raw = await metaValue(env, "meta");
  if (raw) {
    try {
      const data = JSON.parse(raw);
      metaCache = { data, at: Date.now() };
      return data;
    } catch {
      /* ממשיכים ל-KV */
    }
  }
  const corpus = await fromKv(env);
  if (!corpus) return null;
  const data = {
    v: corpus.v,
    keys: corpus.keys,
    means: corpus.means,
    stds: corpus.stds,
    count: corpus.ids.length,
    hasPeak: (corpus.pv || []).some((v) => v !== null && v !== undefined),
  };
  metaCache = { data, at: Date.now() };
  return data;
}

/** מחזיר {runtime, version} או null אם אין נתונים. */
export async function getCorpus(env) {
  if (fresh(cache)) return cache;

  let corpus = await fromKv(env);
  if (!corpus) corpus = await fromD1(env);
  if (!corpus) return null;

  const runtime = buildRuntime(corpus);
  cache = { version: runtime.version, runtime, at: Date.now() };
  return cache;
}

export function corpusJson(entry) {
  const { runtime } = entry;
  return {
    v: runtime.version,
    keys: runtime.keys,
    means: runtime.means,
    stds: runtime.stds,
    ids: runtime.ids,
    vec: runtime.raw,
    pv: runtime.pv,
    ps: runtime.ps,
    dir: runtime.dir,
    src: null,
  };
}
