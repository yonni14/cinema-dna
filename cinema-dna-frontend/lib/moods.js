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
export const ROW_INITIAL = 24;
export const ROW_CHUNK = 24;

// סרטים מהשנה הזו ואילך מופיעים ראשונים בכל שורה.
export const MODERN_FROM_YEAR = 1980;

// סף הדמיון שמכניס סרט לשורה.
export const MOOD_SIM_CUTOFF = 80;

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
export const MOOD_PRESETS = [
  {
    name: "קליל ומנחם",
    target: { emotional_heaviness: 2, closing_resonance: 2, emotional_warmth: 9, cognitive_effort: 3, plot_vs_mood: 3, violence_level: 1, sexuality_level: 1, irony_and_satire: 5, ambiguity_level: 3 },
    weights: { emotional_heaviness: 2.0, closing_resonance: 2.0, emotional_warmth: 1.5, cognitive_effort: 1.2, plot_vs_mood: 1.0, violence_level: 0.8, sexuality_level: 0.5, ambiguity_level: 0.4 },
    filter: { peakMax: 2, max: { closing_resonance: 4, cognitive_effort: 5 } },
  },
  {
    name: "עמוק ומרגש",
    target: { psychological_depth: 9, emotional_warmth: 7, emotional_heaviness: 8, emotional_restraint: 6, cognitive_effort: 7, closing_resonance: 7, irony_and_satire: 3 },
    weights: { psychological_depth: 2.0, emotional_warmth: 1.5, emotional_heaviness: 1.2, cognitive_effort: 1.0, closing_resonance: 1.0, irony_and_satire: 0.6 },
    filter: { min: { cognitive_effort: 5 } },
  },
  {
    name: "מתח ומותחן",
    target: { plot_vs_mood: 2, emotional_restraint: 3, violence_level: 4, ambiguity_level: 4, grounded_vs_surreal: 3, cognitive_effort: 5, emotional_warmth: 4, emotional_heaviness: 7 },
    weights: { plot_vs_mood: 2.0, emotional_restraint: 1.2, violence_level: 1.0, ambiguity_level: 0.8, cognitive_effort: 0.6, grounded_vs_surreal: 0.5 },
    filter: { peakMin: 3, max: { plot_vs_mood: 3 } },
  },
  {
    name: "אירוני ומשועשע",
    target: { irony_and_satire: 9, emotional_warmth: 6, emotional_heaviness: 4, ambiguity_level: 5, cognitive_effort: 5, closing_resonance: 4, emotional_restraint: 5 },
    weights: { irony_and_satire: 2.5, emotional_warmth: 0.8, emotional_heaviness: 0.8, closing_resonance: 0.8, cognitive_effort: 0.6 },
    filter: { min: { irony_and_satire: 7 } },
  },
  {
    name: "אפל ומטריד",
    target: { emotional_heaviness: 9, closing_resonance: 9, psychological_depth: 8, emotional_warmth: 3, ambiguity_level: 7, cognitive_effort: 7, grounded_vs_surreal: 4 },
    weights: { emotional_heaviness: 2.0, closing_resonance: 2.0, emotional_warmth: 1.2, psychological_depth: 1.0, ambiguity_level: 0.6 },
    filter: { min: { closing_resonance: 7, emotional_heaviness: 7 } },
  },
  {
    name: "יפה ומסוגנן",
    target: { raw_vs_stylized: 9, chamber_intimacy: 6, ambiguity_level: 6, cognitive_effort: 5, plot_vs_mood: 6, emotional_restraint: 7 },
    weights: { raw_vs_stylized: 2.5, chamber_intimacy: 1.0, ambiguity_level: 0.6, plot_vs_mood: 0.6, emotional_restraint: 0.6 },
    filter: { min: { raw_vs_stylized: 7 } },
  },
  {
    name: "איטי ומדיטטיבי",
    target: { plot_vs_mood: 9, emotional_restraint: 8, cognitive_effort: 8, emotional_heaviness: 6, ambiguity_level: 7, chamber_intimacy: 6 },
    weights: { plot_vs_mood: 2.5, emotional_restraint: 1.2, cognitive_effort: 1.2, ambiguity_level: 0.6 },
    filter: { min: { plot_vs_mood: 7, cognitive_effort: 6 } },
  },
  {
    name: "רומנטי ונוגע",
    target: { emotional_warmth: 9, sexuality_level: 3, emotional_heaviness: 5, emotional_restraint: 5, closing_resonance: 4, psychological_depth: 7 },
    weights: { emotional_warmth: 2.5, sexuality_level: 0.8, closing_resonance: 0.8, psychological_depth: 0.8 },
    filter: { min: { emotional_warmth: 7 } },
  },
];

function axisValue(runtime, i, key) {
  const j = runtime.keys.indexOf(key);
  if (j < 0) return 0;
  return Number(runtime.raw[i][j]) || 0;
}

function passesPreset(runtime, i, preset) {
  const f = preset.filter || {};
  if (f.peakMin !== undefined) {
    const pv = runtime.pv[i];
    if (!(Number(pv) >= f.peakMin)) return false;
  }
  if (f.peakMax !== undefined) {
    const pv = runtime.pv[i];
    if (Number(pv) > f.peakMax) return false;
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

  // סינון כפולים: סרט שמופיע בכמה פריסטים נשאר בשורה שבה ציון הדמיון שלו
  // הגבוה ביותר (שוויון נשבר לטובת הפריסט המוקדם ברשימה).
  const best = new Map();
  rows.forEach((row, index) => {
    row.forEach((item) => {
      const current = best.get(item.i);
      if (!current || item.sim > current.sim) best.set(item.i, { row: index, sim: item.sim });
    });
  });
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

  const targetZ = zOf(preset.target);
  const weights = keys.map((k) => preset.weights[k] ?? 0);
  const profileZ = zOf(PERSONAL_PROFILE);
  const tasteWeights = keys.map((k) => DEFAULT_WEIGHTS[k] ?? 0);

  const pool = [];
  for (let i = 0; i < n; i += 1) {
    // סינון קשיח: אין סרטים לפני 1980 בשורות המצב רוח (זמני; ייבדק מחדש
    // כשמאגר 925 הסרטים החדשים יעלה)
    if (modern && !modern[i]) continue;
    if (passesPreset(runtime, i, preset)) pool.push(i);
  }
  if (!pool.length) return [];

  const dists = [];
  const scored = pool.map((i) => {
    const z = runtime.z[i];
    let d = 0;
    for (let j = 0; j < m; j += 1) {
      const w = weights[j];
      if (w <= 0) continue;
      d += w * Math.abs(targetZ[j] - z[j]);
    }
    if (d > 0) dists.push(d);
    return { i, d };
  });

  dists.sort((a, b) => a - b);
  const scale = dists[Math.floor(dists.length * 0.4)] || 1;

  const rows = [];
  for (const item of scored) {
    const sim = 100 * Math.exp(-0.42 * Math.pow(item.d / scale, 1.3));
    if (sim < MOOD_SIM_CUTOFF) continue;
    const z = runtime.z[item.i];
    let taste = 0;
    for (let j = 0; j < m; j += 1) {
      const w = tasteWeights[j];
      if (w <= 0) continue;
      taste += w * Math.abs(profileZ[j] - z[j]);
    }
    rows.push({ i: item.i, sim: Math.round(sim * 10) / 10, taste });
  }

  rows.sort((a, b) => a.taste - b.taste);
  return rows;
}

/**
 * השורה המלאה של פריסט, מסוננת מכפולים ומסודרת: סרטים מ-1990 ואילך קודם,
 * ואז הישנים, וכל קבוצה לפי קרבה לפרופיל האישי.
 */
export function buildRow(runtime, modern, presetIndex) {
  const rows = computeAll(runtime, modern);
  const row = rows[presetIndex] || [];
  const ordered = [...row].sort((a, b) => {
    const aModern = modern && modern[a.i] ? 0 : 1;
    const bModern = modern && modern[b.i] ? 0 : 1;
    if (aModern !== bModern) return aModern - bModern;
    return a.taste - b.taste;
  });
  return ordered.map(({ i, sim }) => ({ i, sim }));
}
