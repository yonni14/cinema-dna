/**
 * שורות מצב רוח — "קולנוע לפי מצב רוח" בעמוד הבית, בצד השרת.
 *
 * כל שורה היא בקשה אחת ל-/api/mood עם אינדקס הפריסט: השרת בונה את חברות
 * השורה מתוך וקטורי ה-DNA שב-D1 ומחזיר עמוד ראשון (24 סרטים). גלילה הצידה
 * מבקשת את העמוד הבא. שום וקטור לא יורד לדפדפן.
 *
 * שני דברים נפרדים בכוונה:
 * 1. מי נכנס לשורה (אובייקטיבי): פרופיל מטרה בצירי ה-DNA, משקל לכל ציר,
 *    וסינון סף. החישוב זהה לזה של מנוע הדמיון: z לכל ציר, מרחק מנהטן משוקלל,
 *    sim = 100·exp(-0.42·(d/p40)^1.3), והסרט נכנס כש-sim >= 80.
 * 2. הסדר בתוך השורה (אישי): סרטים מ-1990 ואילך קודם, ואז הישנים, וכל קבוצה
 *    מסודרת לפי קרבה לפרופיל האישי. זה סדר עדיפות, לא סינון.
 */

import { DEFAULT_WEIGHTS } from "./scores-core.js";

// עמוד ראשון בשורה, וגודל כל עמוד נוסף בגלילה.
export const ROW_INITIAL = 40;
export const ROW_CHUNK = 40;

// כמה סרטים מציגים בכל שורה (החברים הרלוונטיים ביותר לפי דמיון).
export const ROW_LIMIT = 40;

// סרטים מהשנה הזו ואילך מופיעים ראשונים בכל שורה.
export const MODERN_FROM_YEAR = 1980;

// אין סף דמיון שמסלק סרטים מהשורה; הדמיון משמש רק לדירוג בתוכה.
// נשמר למי שמסתמך על הקבוע.
export const MOOD_SIM_CUTOFF = 0;

const FIVE_SCALE = new Set(["violence_level", "sexuality_level"]);
const defaultTarget = (key) => (FIVE_SCALE.has(key) ? 3 : 5);

/**
 * פרופיל אישי זמני (״stand-in״) בצירי ה-DNA המקוריים. נבנה מדירוגי Letterboxd
 * ציבוריים; הפרופיל האמיתי עוד לא יובא. מחליפים את האובייקט הזה בלבד.
 */
export const PERSONAL_PROFILE = {
  chamber_intimacy: 6.4,
  emotional_restraint: 5.3,
  plot_vs_mood: 4.4,
  raw_vs_stylized: 5.8,
  emotional_warmth: 3.0,
  psychological_depth: 8.1,
  irony_and_satire: 3.5,
  ambiguity_level: 6.2,
  grounded_vs_surreal: 2.3,
  emotional_heaviness: 7.5,
  violence_level: 2.5,
  sexuality_level: 2.4,
  cognitive_effort: 5.6,
  closing_resonance: 7.3,
};

/**
 * שמונת הפריסטים. filter: תנאי סף אובייקטיביים —
 *   peakMin / peakMax על peak_violence_threshold (חסר = 0),
 *   min / max על ציוני הצירים (1-10 או 1-5).
 */
// סדר קנוני לדדופ (זהה לסדר שבו חושבו מספרי הייחוס).
export const DEDUPE_ORDER = ["קליל ומנחם", "עמוק ומרגש", "מתח ומותחן", "אירוני ומשועשע", "אפל ומטריד", "איטי ומדיטטיבי", "רומנטי ונוגע"];

export const MOOD_PRESETS = [
  {
    name: "קליל ומנחם",
    target: {"chamber_intimacy": 4.24, "emotional_restraint": 3.5, "plot_vs_mood": 3.85, "raw_vs_stylized": 5.73, "emotional_warmth": 8.29, "psychological_depth": 4.35, "irony_and_satire": 5.11, "ambiguity_level": 2.03, "grounded_vs_surreal": 3.82, "emotional_heaviness": 2.57, "violence_level": 1.23, "sexuality_level": 1.38, "cognitive_effort": 2.05, "closing_resonance": 1.75},
    weights: {"chamber_intimacy": 0.16, "emotional_restraint": 0.17, "plot_vs_mood": 0.14, "raw_vs_stylized": 0.04, "emotional_warmth": 0.37, "psychological_depth": 0.2, "irony_and_satire": 0.17, "ambiguity_level": 0.32, "grounded_vs_surreal": 0.01, "emotional_heaviness": 0.33, "violence_level": 0.33, "sexuality_level": 0.17, "cognitive_effort": 0.27, "closing_resonance": 0.32},
    filter: { peakMax: 2, min: { emotional_warmth: 7.5 }, max: { emotional_heaviness: 3.5, cognitive_effort: 4 } },
  },
  {
    name: "עמוק ומרגש",
    target: {"chamber_intimacy": 5.41, "emotional_restraint": 5.42, "plot_vs_mood": 5.75, "raw_vs_stylized": 5.27, "emotional_warmth": 6.09, "psychological_depth": 8.19, "irony_and_satire": 2.19, "ambiguity_level": 5.72, "grounded_vs_surreal": 3.13, "emotional_heaviness": 8.03, "violence_level": 2.4, "sexuality_level": 1.88, "cognitive_effort": 5.92, "closing_resonance": 6.75},
    weights: {"chamber_intimacy": 0.0, "emotional_restraint": 0.0, "plot_vs_mood": 0.09, "raw_vs_stylized": 0.0, "emotional_warmth": 0.47, "psychological_depth": 0.44, "irony_and_satire": 0.36, "ambiguity_level": 0.23, "grounded_vs_surreal": 0.09, "emotional_heaviness": 0.49, "violence_level": 0.11, "sexuality_level": 0.0, "cognitive_effort": 0.37, "closing_resonance": 0.35},
    filter: { min: { psychological_depth: 6.5, emotional_warmth: 5, emotional_heaviness: 7, cognitive_effort: 5 } },
  },
  {
    name: "רומנטי ונוגע",
    target: {"chamber_intimacy": 5.81, "emotional_restraint": 4.66, "plot_vs_mood": 5.2, "raw_vs_stylized": 4.72, "emotional_warmth": 8.22, "psychological_depth": 5.95, "irony_and_satire": 4.49, "ambiguity_level": 3.38, "grounded_vs_surreal": 2.39, "emotional_heaviness": 3.88, "violence_level": 1.19, "sexuality_level": 1.59, "cognitive_effort": 3.27, "closing_resonance": 3},
    weights: {"chamber_intimacy": 0.34, "emotional_restraint": 0.01, "plot_vs_mood": 0.12, "raw_vs_stylized": 0.15, "emotional_warmth": 0.45, "psychological_depth": 0.14, "irony_and_satire": 0.19, "ambiguity_level": 0.22, "grounded_vs_surreal": 0.19, "emotional_heaviness": 0.24, "violence_level": 0.36, "sexuality_level": 0.14, "cognitive_effort": 0.19, "closing_resonance": 0.25},
    filter: { min: { emotional_warmth: 7.5, chamber_intimacy: 5 }, max: { emotional_heaviness: 6, sexuality_level: 3.5 } },
  },
  {
    name: "מתח ומותחן",
    target: {"chamber_intimacy": 4.08, "emotional_restraint": 2.83, "plot_vs_mood": 1.98, "raw_vs_stylized": 6.51, "emotional_warmth": 3.02, "psychological_depth": 4.67, "irony_and_satire": 4.53, "ambiguity_level": 3.69, "grounded_vs_surreal": 4.01, "emotional_heaviness": 6.03, "violence_level": 3.95, "sexuality_level": 1.88, "cognitive_effort": 3.63, "closing_resonance": 5.5},
    weights: {"chamber_intimacy": 0.05, "emotional_restraint": 0.47, "plot_vs_mood": 0.62, "raw_vs_stylized": 0.2, "emotional_warmth": 0.56, "psychological_depth": 0.07, "irony_and_satire": 0.0, "ambiguity_level": 0.24, "grounded_vs_surreal": 0.03, "emotional_heaviness": 0.16, "violence_level": 0.24, "sexuality_level": 0.0, "cognitive_effort": 0.23, "closing_resonance": 0.13},
    filter: { peakMin: 3, max: { plot_vs_mood: 3, emotional_warmth: 4, emotional_restraint: 4 } },
  },
  {
    name: "אירוני ומשועשע",
    target: {"chamber_intimacy": 4.45, "emotional_restraint": 3.29, "plot_vs_mood": 3.63, "raw_vs_stylized": 6.32, "emotional_warmth": 6.31, "psychological_depth": 4.16, "irony_and_satire": 8.34, "ambiguity_level": 2.95, "grounded_vs_surreal": 4.98, "emotional_heaviness": 2.75, "violence_level": 2.07, "sexuality_level": 1.76, "cognitive_effort": 2.99, "closing_resonance": 2.79},
    weights: {"chamber_intimacy": 0.21, "emotional_restraint": 0.16, "plot_vs_mood": 0.18, "raw_vs_stylized": 0.06, "emotional_warmth": 0.44, "psychological_depth": 0.12, "irony_and_satire": 0.55, "ambiguity_level": 0.17, "grounded_vs_surreal": 0.04, "emotional_heaviness": 0.36, "violence_level": 0.19, "sexuality_level": 0.11, "cognitive_effort": 0.09, "closing_resonance": 0.3},
    filter: { min: { irony_and_satire: 7.5, emotional_warmth: 5 }, max: { emotional_heaviness: 5 } },
  },
  {
    name: "אפל ומטריד",
    target: {"chamber_intimacy": 5.52, "emotional_restraint": 5.16, "plot_vs_mood": 4.74, "raw_vs_stylized": 6.07, "emotional_warmth": 2.44, "psychological_depth": 7.83, "irony_and_satire": 3.3, "ambiguity_level": 6.4, "grounded_vs_surreal": 3.69, "emotional_heaviness": 8.22, "violence_level": 3.32, "sexuality_level": 2.28, "cognitive_effort": 6.17, "closing_resonance": 7.93},
    weights: {"chamber_intimacy": 0.07, "emotional_restraint": 0.0, "plot_vs_mood": 0.01, "raw_vs_stylized": 0.0, "emotional_warmth": 0.58, "psychological_depth": 0.47, "irony_and_satire": 0.07, "ambiguity_level": 0.26, "grounded_vs_surreal": 0.0, "emotional_heaviness": 0.62, "violence_level": 0.07, "sexuality_level": 0.0, "cognitive_effort": 0.3, "closing_resonance": 0.56},
    filter: {
      min: { emotional_heaviness: 7 },
      max: { emotional_warmth: 4 },
      any: [{ min: { psychological_depth: 6.5 } }, { min: { grounded_vs_surreal: 5 } }],
    },
  },
  {
    name: "איטי ומדיטטיבי",
    target: {"chamber_intimacy": 4.56, "emotional_restraint": 8.11, "plot_vs_mood": 8.58, "raw_vs_stylized": 6.2, "emotional_warmth": 4.27, "psychological_depth": 7.82, "irony_and_satire": 2.75, "ambiguity_level": 7.33, "grounded_vs_surreal": 3.86, "emotional_heaviness": 6.58, "violence_level": 1.83, "sexuality_level": 1.62, "cognitive_effort": 7.78, "closing_resonance": 6.9},
    weights: {"chamber_intimacy": 0.0, "emotional_restraint": 0.43, "plot_vs_mood": 0.55, "raw_vs_stylized": 0.0, "emotional_warmth": 0.11, "psychological_depth": 0.31, "irony_and_satire": 0.17, "ambiguity_level": 0.35, "grounded_vs_surreal": 0.01, "emotional_heaviness": 0.15, "violence_level": 0.14, "sexuality_level": 0.08, "cognitive_effort": 0.42, "closing_resonance": 0.28},
    filter: { min: { plot_vs_mood: 7.5, emotional_restraint: 6.5, cognitive_effort: 6.5 } },
  },
];

// שדות התוכן מוצגים בכרטיס כמספרים שלמים, ולכן גם התנאים נבדקים על הערך המעוגל:
// סרט שהכרטיס שלו מציג "מאמץ קוגניטיבי 4" לא ייכנס לשורה שדורשת 5.
const INT_AXES = new Set(["cognitive_effort", "closing_resonance"]);

function axisValue(runtime, i, key) {
  const j = runtime.keys.indexOf(key);
  if (j < 0) return 0;
  const v = Number(runtime.raw[i][j]) || 0;
  return INT_AXES.has(key) ? Math.round(v) : v;
}

function groupPasses(runtime, i, g) {
  if (g.min) {
    for (const [key, value] of Object.entries(g.min)) {
      if (axisValue(runtime, i, key) < value) return false;
    }
  }
  if (g.max) {
    for (const [key, value] of Object.entries(g.max)) {
      if (axisValue(runtime, i, key) > value) return false;
    }
  }
  return true;
}

function passesPreset(runtime, i, preset) {
  const f = preset.filter || {};
  if (f.peakMin !== undefined) {
    const pv = Math.round(Number(runtime.pv[i]) || 0);
    if (!(pv >= f.peakMin)) return false;
  }
  if (f.peakMax !== undefined) {
    const pv = Math.round(Number(runtime.pv[i]) || 0);
    if (pv > f.peakMax) return false;
  }
  if (f.min) {
    for (const [key, value] of Object.entries(f.min)) {
      if (axisValue(runtime, i, key) < value) return false;
    }
  }
  if (f.max) {
    for (const [key, value] of Object.entries(f.max)) {
      if (axisValue(runtime, i, key) > value) return false;
    }
  }
  // קבוצת "או": מספיק שאחד התנאים שבתוכה מתקיים (למשל עומק >= 6.5 או סוריאליזם >= 5)
  if (Array.isArray(f.any) && f.any.length && !f.any.some((g) => groupPasses(runtime, i, g))) {
    return false;
  }
  return true;
}

const allCache = new Map(); // version -> { at, rows: [ [{i, sim, taste}] ] }

/**
 * מחשב את שמונת השורות (בלי סינון כפולים) ומשמור לזמן קצר.
 * הסדר בתוך כל שורה כאן הוא לפי טעם בלבד; חלוקת המודרניים מתבצעת בקריאה.
 */
function computeAll(runtime, modern) {
  const key = String(runtime.version);
  const hit = allCache.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.rows;

  const rows = MOOD_PRESETS.map((_, index) => computeRow(runtime, modern, index));

  // סינון כפולים: סרט שמופיע בכמה שורות נשאר בשורה שבה הדמיון שלו הגבוה ביותר.
  // השוואה נעשית בסדר הקנוני (DEDUPE_ORDER), כדי שמספרי השורות יהיו יציבים.
  const best = new Map();
  const canonical = DEDUPE_ORDER.map((name) => MOOD_PRESETS.findIndex((p) => p.name === name)).filter((i) => i >= 0);
  for (const index of canonical) {
    for (const item of rows[index]) {
      const current = best.get(item.i);
      if (!current || item.sim > current.sim) best.set(item.i, { row: index, sim: item.sim });
    }
  }
  const deduped = rows.map((row, index) => row.filter((item) => best.get(item.i).row === index));

  allCache.set(key, { at: Date.now(), rows: deduped });
  return deduped;
}

function computeRow(runtime, modern, presetIndex) {
  const preset = MOOD_PRESETS[presetIndex];
  if (!preset) return [];
  const keys = runtime.keys;
  const m = keys.length;
  const n = runtime.ids.length;
  const means = runtime.means;
  const stds = runtime.stds;
  const zOf = (units) =>
    keys.map((k, j) => (Number(units[k] ?? defaultTarget(k)) - means[j]) / (stds[j] || 1));
  const weights = keys.map((k) => preset.weights[k] ?? 0);

  // 1. חברות בשורה = התנאים בלבד (ועוד רצפת השנה). אין סף דמיון שמסלק סרטים.
  const members = [];
  for (let i = 0; i < n; i += 1) {
    // רצפת שנה זמנית: אין סרטים לפני 1980 בשורות המצב רוח.
    if (modern && !modern[i]) continue;
    if (passesPreset(runtime, i, preset)) members.push(i);
  }
  if (!members.length) return [];

  // 2. פרופיל הדירוג: מרכז קבוצת החברים ומידות שסופקו מהייחוס (mood_reference_v6).
  const targetZ = zOf(preset.target);

  // 3. קנה מידה יציב: p40 של המרחקים על פני כל המאגר (לא על פני הבריכה),
  //    כדי שאותו סרט יקבל אותו sim בכל בקשה ובכל שורה.
  const distOf = (i) => {
    const z = runtime.z[i];
    let d = 0;
    for (let j = 0; j < m; j += 1) {
      const w = weights[j];
      if (w <= 0) continue;
      d += w * Math.abs(targetZ[j] - z[j]);
    }
    return d;
  };
  const corpusDists = [];
  for (let i = 0; i < n; i += 1) {
    if (modern && !modern[i]) continue;
    corpusDists.push(distOf(i));
  }
  corpusDists.sort((a, b) => a - b);
  const scale = corpusDists[Math.floor(corpusDists.length * 0.4)] || 1;

  // 4. הדמיון רק מסדר בתוך השורה.
  const rows = members.map((i) => {
    const sim = 100 * Math.exp(-0.42 * Math.pow(distOf(i) / scale, 1.3));
    return { i, sim: Math.round(sim * 10) / 10 };
  });
  rows.sort((a, b) => b.sim - a.sim);
  return rows;
}

/**
 * השורה המלאה של פריסט, מסוננת מכפולים ומסודרת: סרטים מ-1990 ואילך קודם,
 * ואז הישנים, וכל קבוצה לפי קרבה לפרופיל האישי.
 */
export function buildRow(runtime, modern, presetIndex) {
  const rows = computeAll(runtime, modern);
  const row = rows[presetIndex] || [];
  return row.map(({ i, sim }) => ({ i, sim }));
}
