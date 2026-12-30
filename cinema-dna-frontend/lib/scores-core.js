/**
 * מנוע הדמיון של Cinema DNA — אותו חישוב שהדפדפן הריץ עד היום (src/engine.js),
 * עכשיו בצד השרת. אין כאן תלות ב-React או ב-Vite כדי שאפשר יהיה לבדוק אותו
 * מחוץ לדפדפן.
 *
 * הנוסחה: מרחק מנהטן משוקלל על צירי DNA מנורמלים ל-z, scale_factor = האחוזון
 * ה-40 של כל המרחקים, ציון = 100·exp(-0.42·(d/scale)^1.3), ובונוס במאי +6
 * עד תקרה של 96.
 */

export const DNA_SCHEMA = [
  { key: "chamber_intimacy", min: 1, max: 10, weight: 0.75 },
  { key: "emotional_restraint", min: 1, max: 10, weight: 1.4 },
  { key: "plot_vs_mood", min: 1, max: 10, weight: 1.4 },
  { key: "raw_vs_stylized", min: 1, max: 10, weight: 1.2 },
  { key: "emotional_warmth", min: 1, max: 10, weight: 1.6 },
  { key: "psychological_depth", min: 1, max: 10, weight: 1.5 },
  { key: "irony_and_satire", min: 1, max: 10, weight: 1.3 },
  { key: "ambiguity_level", min: 1, max: 10, weight: 1.2 },
  { key: "grounded_vs_surreal", min: 1, max: 10, weight: 1.4 },
  { key: "emotional_heaviness", min: 1, max: 10, weight: 0.6 },
  { key: "violence_level", min: 1, max: 5, weight: 0.3 },
  { key: "sexuality_level", min: 1, max: 5, weight: 0.3 },
];

export const NEW_AXES = [
  { key: "cognitive_effort", min: 1, max: 10, weight: 1.2 },
  { key: "closing_resonance", min: 1, max: 10, weight: 1.2 },
];

// false = 12 הצירים הישנים נשארים בוקטור והצירים החדשים נוספים עליהם (14 בסך הכל)
export const SPEC_VECTOR = false;

export const ALL_AXES = [...DNA_SCHEMA, ...NEW_AXES];

export const DEFAULT_WEIGHTS = ALL_AXES.reduce((acc, item) => {
  acc[item.key] = item.weight;
  return acc;
}, {});

const AXIS_BY_KEY = new Map(ALL_AXES.map((a) => [a.key, a]));

export function axisMid(key) {
  const axis = AXIS_BY_KEY.get(key);
  return axis && axis.max === 5 ? 3 : 5;
}

// סטיית התקן של כל מקור בנקודות ציון (כמו ב-src/sourceSimilarity.js)
export const SOURCE_SD = { gemini: 0.139, claude: 0.092, mine: 0.3 };
const NOISE_FLOOR = 1;
const NOISE_CEIL = 3;

export function sourceWeight(source, distanceInPoints) {
  const t = Math.min(1, Math.max(0, (distanceInPoints - NOISE_FLOOR) / (NOISE_CEIL - NOISE_FLOOR)));
  const inverseNoise = 1 / (SOURCE_SD[source] ?? 0.2);
  return (1 - t) * inverseNoise + t * 1;
}

/**
 * בונה ייצוג זמן-ריצה מהבלוב של המאגר: וקטורי z לכל סרט, ומטריצות z לכל מקור.
 * כל סרט ללא ציון בציר מקבל את אמצע הציר (5, או 3 בצירים של 1-5) — בדיוק
 * כמו processRawMovies בדפדפן.
 */
export function buildRuntime(corpus) {
  const keys = corpus.keys || [];
  const ids = corpus.ids || [];
  const n = ids.length;
  const m = keys.length;
  const means = keys.map((k) => Number(corpus.means?.[k]) || 0);
  const stds = keys.map((k) => Number(corpus.stds?.[k]) || 1);
  const vec = corpus.vec || [];

  const z = new Array(n);
  for (let i = 0; i < n; i++) {
    const row = vec[i] || [];
    const out = new Float64Array(m);
    for (let j = 0; j < m; j++) {
      const raw = row[j];
      const val = raw === null || raw === undefined || !Number.isFinite(Number(raw))
        ? axisMid(keys[j])
        : Number(raw);
      out[j] = (val - means[j]) / (stds[j] || 1);
    }
    z[i] = out;
  }

  let srcRows = null;
  const src = corpus.src || corpus.sources || null;
  if (src && src.sources && Array.isArray(src.ids) && Array.isArray(src.axes)) {
    const colOf = new Map(src.axes.map((a, j) => [a, j]));
    const rowOf = new Map(src.ids.map((id, i) => [id, i]));
    const cols = keys.map((k) => (colOf.has(k) ? colOf.get(k) : -1));
    srcRows = {};
    for (const [name, table] of Object.entries(src.sources)) {
      const perFilm = new Array(n);
      for (let i = 0; i < n; i++) {
        const r = rowOf.get(ids[i]);
        const row = r === undefined ? null : table[r];
        const out = new Float64Array(m).fill(NaN);
        if (row) {
          for (let j = 0; j < m; j++) {
            const c = cols[j];
            if (c < 0) continue;
            const raw = row[c];
            if (raw === null || raw === undefined || Number.isNaN(Number(raw))) continue;
            out[j] = (Number(raw) - means[j]) / (stds[j] || 1);
          }
        }
        perFilm[i] = out;
      }
      srcRows[name] = perFilm;
    }
  }

  const raw = new Array(n);
  for (let i = 0; i < n; i++) {
    const row = vec[i] || [];
    const out = new Array(m);
    for (let j = 0; j < m; j++) {
      const v = row[j];
      out[j] = v === null || v === undefined || !Number.isFinite(Number(v)) ? axisMid(keys[j]) : Number(v);
    }
    raw[i] = out;
  }

  let srcList = null;
  let srcSd = null;
  let axisHasSource = null;
  if (srcRows) {
    const names = Object.keys(srcRows);
    srcList = names.map((name) => srcRows[name]);
    srcSd = names.map((name) => SOURCE_SD[name] ?? 0.2);
    axisHasSource = keys.map((k) => (src.axes || []).includes(k));
  }

  return {
    keys,
    ids,
    z,
    raw,
    srcList,
    srcSd,
    axisHasSource,
    means,
    stds,
    srcRows,
    pv: corpus.pv || [],
    ps: corpus.ps || [],
    dir: corpus.dir || [],
    index: new Map(ids.map((id, i) => [id, i])),
    version: corpus.v ?? 0,
  };
}

function sourceAxisDistance(srcRows, idA, idB, j) {
  let num = 0;
  let den = 0;
  for (const name of Object.keys(srcRows)) {
    const a = srcRows[name][idA];
    const b = srcRows[name][idB];
    if (!a || !b) continue;
    const za = a[j];
    const zb = b[j];
    if (Number.isNaN(za) || Number.isNaN(zb)) continue;
    const d = Math.abs(za - zb);
    const w = sourceWeight(name, d * (SOURCE_SD[name] ?? 0.2));
    num += w * d;
    den += w;
  }
  return den > 0 ? num / den : null;
}

/**
 * מחזיר מערך ציונים באורך כל הקורפוס (NaN לסרט הייחוס עצמו).
 * הלולאה הפנימית משלבת את מרחקי המקורות inline — זה החלק היקר בחישוב,
 * ולכן הוא נכתב בלי קריאות פונקציה ועם מערכים שטוחים.
 */
export function rankAll(runtime, targetIdx, weights) {
  const { z, keys, dir } = runtime;
  const n = z.length;
  const m = keys.length;

  const activeWeights = new Float64Array(m);
  for (let j = 0; j < m; j++) {
    const w = weights && weights[keys[j]];
    const num = Number(w);
    activeWeights[j] = Number.isFinite(num) ? num : DEFAULT_WEIGHTS[keys[j]] ?? 0;
  }

  const tv = z[targetIdx];
  const targetDir = dir[targetIdx];
  const srcRows = runtime.srcList || null;
  const srcCount = srcRows ? srcRows.length : 0;
  const srcSd = runtime.srcSd || null;
  const axisHasSource = runtime.axisHasSource || null;

  const srcTarget = srcCount ? srcRows.map((rows) => rows[targetIdx]) : null;
  const dists = new Float64Array(n);
  const positives = [];

  for (let i = 0; i < n; i++) {
    if (i === targetIdx) continue;
    const ov = z[i];
    const srcI = srcCount ? srcRows.map((rows) => rows[i]) : null;
    let d = 0;
    for (let j = 0; j < m; j++) {
      const w = activeWeights[j];
      if (w <= 0) continue;
      if (srcCount && axisHasSource[j]) {
        let num = 0;
        let den = 0;
        for (let s = 0; s < srcCount; s++) {
          const a = srcTarget[s][j];
          const b = srcI[s][j];
          if (a !== a || b !== b) continue; // NaN = אין נתון במקור הזה
          const dd = a > b ? a - b : b - a;
          const sd = srcSd[s];
          let t = (dd * sd - NOISE_FLOOR) / (NOISE_CEIL - NOISE_FLOOR);
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
          const wgt = (1 - t) * (1 / sd) + t;
          num += wgt * dd;
          den += wgt;
        }
        if (den > 0) {
          d += w * (num / den);
          continue;
        }
      }
      d += w * Math.abs(tv[j] - ov[j]);
    }
    dists[i] = d;
    if (d > 0) positives.push(d);
  }

  positives.sort((a, b) => a - b);
  const scale = positives[Math.floor(positives.length * 0.4)] || 1.0;

  const scores = new Float64Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    if (i === targetIdx) continue;
    let sim = 100.0 * Math.exp(-0.42 * Math.pow(dists[i] / scale, 1.3));
    if (targetDir && targetDir !== "לא ידוע" && dir[i] === targetDir) {
      sim = Math.min(96.0, sim + 6.0);
    }
    scores[i] = Math.round(sim * 10) / 10;
  }
  return scores;
}

/** האם הסרט עובר את מסנני ה-DNA (סליידרים) ואת מסנני השיא. */
export function passesFilters(runtime, i, filters, content) {
  if (filters) {
    for (const [key, range] of Object.entries(filters)) {
      if (!Array.isArray(range) || range.length !== 2) continue;
      const axis = AXIS_BY_KEY.get(key);
      if (!axis) continue;
      const [min, max] = range;
      if (min <= axis.min && max >= axis.max) continue; // טווח מלא = אין סינון
      const j = runtime.keys.indexOf(key);
      if (j < 0) continue;
      const val = Math.max(axis.min, Math.min(axis.max, Math.round(runtime.raw[i][j] * 10) / 10));
      if (val < min || val > max) return false;
    }
  }
  if (content) {
    const pv = runtime.pv[i];
    const ps = runtime.ps[i];
    if (pv !== null && pv !== undefined && Number.isFinite(Number(pv)) && Number(pv) > content.maxViolence) return false;
    if (ps !== null && ps !== undefined && Number.isFinite(Number(ps)) && Number(ps) > content.maxSexual) return false;
  }
  return true;
}

/** ערכי 14 הצירים של סרט בודד, כפי שהם מוצגים בכרטיס. */
export function filmVector(runtime, i) {
  const dna = {};
  runtime.keys.forEach((key, j) => {
    const axis = AXIS_BY_KEY.get(key);
    const val = Math.round(runtime.raw[i][j] * 10) / 10;
    dna[key] = axis ? Math.max(axis.min, Math.min(axis.max, val)) : val;
  });
  return dna;
}
