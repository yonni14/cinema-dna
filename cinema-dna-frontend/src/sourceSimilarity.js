/**
 * דמיון לפי מקורות: כל ציר נמדד כמרחק בין דעתו של כל מקור על סרט הייחוס
 * לבין דעתו על הסרט המועמד, והמרחקים משוקלללים לפי מידת הרעש של כל מקור.
 * אין כאן תלות ב-Vite כדי שאפשר לבדוק את החישוב מחוץ לדפדפן.
 */

// סטיית התקן של כל מקור בנקודות ציון (מהסקורינג): ככל שהמקור רועש יותר,
// משקלו יורד כשהפער קטן, ומשתווה לשאר כשהפער גדול.
export const SOURCE_SD = { gemini: 0.139, claude: 0.092, mine: 0.3 };

// מתחת לנקודה אחת הפער בתוך הרעש; מעל שלוש כולם שווים
const NOISE_FLOOR = 1;
const NOISE_CEIL = 3;

export function sourceWeight(source, distanceInPoints) {
  const t = Math.min(1, Math.max(0, (distanceInPoints - NOISE_FLOOR) / (NOISE_CEIL - NOISE_FLOOR)));
  const inverseNoise = 1 / (SOURCE_SD[source] ?? 0.2);
  return (1 - t) * inverseNoise + t * 1;
}

/**
 * בונה לכל מקור מפה: מזהה סרט -> מערך z באורך vectorKeys.
 * ממוצע וסטיית תקן נלקחים מהציונים הממוזגים (אותו z שהמנוע משתמש בו).
 */
export function buildSourceStore(payload, movies, vectorKeys) {
  if (!payload || !payload.sources || !Array.isArray(payload.ids)) return null;
  const axes = payload.axes || [];
  const col = new Map(axes.map((a, j) => [a, j]));

  const stats = {};
  vectorKeys.forEach((a) => {
    let sum = 0;
    for (const m of movies) sum += m.dna[a];
    const mean = sum / movies.length;
    let v = 0;
    for (const m of movies) v += (m.dna[a] - mean) ** 2;
    stats[a] = { mean, std: Math.sqrt(v / movies.length) || 1 };
  });

  const rowOf = new Map(payload.ids.map((id, i) => [id, i]));
  const store = {};
  for (const [name, table] of Object.entries(payload.sources)) {
    const perFilm = new Map();
    for (const m of movies) {
      const r = rowOf.get(m.orig_id);
      if (r === undefined) continue;
      const row = table[r];
      if (!row) continue;
      const z = new Float64Array(vectorKeys.length);
      let any = false;
      vectorKeys.forEach((a, j) => {
        const c = col.get(a);
        const raw = c === undefined ? null : row[c];
        if (raw === null || raw === undefined || Number.isNaN(Number(raw))) {
          z[j] = NaN;
        } else {
          z[j] = (Number(raw) - stats[a].mean) / stats[a].std;
          any = true;
        }
      });
      if (any) perFilm.set(m.id, z);
    }
    store[name] = perFilm;
  }
  return store;
}

/**
 * מרחק משוקלל לציר בודד בין שני סרטים, על פני כל המקורות.
 * מחזיר null כשאין ולו מקור אחד עם נתון לשני הסרטים.
 */
export function sourceAxisDistance(store, idA, idB, j) {
  if (!store) return null;
  let num = 0;
  let den = 0;
  for (const name of Object.keys(store)) {
    const a = store[name].get(idA);
    const b = store[name].get(idB);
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
