#!/usr/bin/env node
/**
 * Cinema DNA — פרסום מאגר הציונים.
 *
 * פקודה אחת אחרי סקורינג (כמו היום):
 *   1. קורא את קובץ הקורפוס (final_classified_db.json) ואת similarity_sources.json.
 *   2. מפצל: כותב public/films_public.json — מטא-דאטה בלבד, בלי ציונים.
 *   3. דוחף את הציונים ל-D1 (film_scores + corpus_meta) ול-KV (בלוב אחד חם).
 *
 * שימוש:
 *   node tools/publish_scores.mjs --input <final_classified_db.json> [--sources <similarity_sources.json>] [--dry-run]
 *
 * משתני סביבה (נדרשים אלא אם --dry-run):
 *   CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, D1_DATABASE_ID, KV_NAMESPACE_ID
 */

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");

const AXES = [
  ["chamber_intimacy", 1, 10],
  ["emotional_restraint", 1, 10],
  ["plot_vs_mood", 1, 10],
  ["raw_vs_stylized", 1, 10],
  ["emotional_warmth", 1, 10],
  ["psychological_depth", 1, 10],
  ["irony_and_satire", 1, 10],
  ["ambiguity_level", 1, 10],
  ["grounded_vs_surreal", 1, 10],
  ["emotional_heaviness", 1, 10],
  ["violence_level", 1, 5],
  ["sexuality_level", 1, 5],
  ["cognitive_effort", 1, 10],
  ["closing_resonance", 1, 10],
];

const PUBLIC_STRIP = new Set([
  "dna",
  "cognitive_effort",
  "closing_resonance",
  "peak_violence_threshold",
  "peak_sexuality_threshold",
  "confidence",
]);

const SOURCE_CHUNK = 60000;
const ROWS_PER_INSERT = 16;

export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    if (key === "dry-run" || key === "no-upload") {
      out[key] = true;
      continue;
    }
    out[key] = argv[i + 1];
    i++;
  }
  return out;
}

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

/** בונה את מטריצת הציונים מהקורפוס. */
export function buildFrom(films, sources) {
  const keys = AXES.map((a) => a[0]);
  const ids = [];
  const vec = [];
  const pv = [];
  const ps = [];
  const dir = [];

  films.forEach((item) => {
    const dna = item.dna || {};
    const row = AXES.map(([key, min, max]) => {
      const mid = max === 5 ? 3 : 5;
      const raw = dna[key] ?? item[key];
      let val = Number(raw);
      if (raw === null || raw === undefined || raw === "" || !Number.isFinite(val)) val = mid;
      val = Math.round(val * 10) / 10;
      return Math.max(min, Math.min(max, val));
    });
    ids.push(String(item.id));
    vec.push(row);
    const p1 = Number(item.peak_violence_threshold ?? dna.peak_violence_threshold);
    const p2 = Number(item.peak_sexuality_threshold ?? dna.peak_sexuality_threshold);
    pv.push(Number.isFinite(p1) ? p1 : null);
    ps.push(Number.isFinite(p2) ? p2 : null);
    dir.push(item.director_h || item.display_dir || "");
  });

  const means = {};
  const stds = {};
  keys.forEach((key, j) => {
    let sum = 0;
    for (let i = 0; i < vec.length; i++) sum += vec[i][j];
    const mean = sum / vec.length;
    let varSum = 0;
    for (let i = 0; i < vec.length; i++) varSum += (vec[i][j] - mean) ** 2;
    means[key] = mean;
    stds[key] = Math.sqrt(varSum / vec.length) || 1.0;
  });

  return { keys, ids, vec, pv, ps, dir, means, stds, sources };
}

/** הקורפוס הפומבי: מטא-דאטה בלבד. */
export function publicFilms(films, version) {
  const out = films.map((item) => {
    const copy = {};
    Object.entries(item).forEach(([k, v]) => {
      if (PUBLIC_STRIP.has(k)) return;
      copy[k] = v;
    });
    return copy;
  });
  return { v: version, count: out.length, films: out };
}

async function cf(path, init = {}) {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !account) throw new Error("CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID חסרים");
  const url = `https://api.cloudflare.com/client/v4/accounts/${account}${path}`;
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = { success: false, errors: [{ message: text.slice(0, 300) }] };
  }
  if (!res.ok || data.success === false) {
    throw new Error(`${init.method || "GET"} ${path} failed: ${JSON.stringify(data.errors || data).slice(0, 400)}`);
  }
  return data.result;
}

async function d1(sql, params = []) {
  const db = process.env.D1_DATABASE_ID;
  if (!db) throw new Error("D1_DATABASE_ID חסר");
  return cf(`/d1/database/${db}/query`, {
    method: "POST",
    body: JSON.stringify({ sql, params }),
  });
}

export async function upload(corpus, version, publicPayload) {
  console.log("→ D1: סכימה");
  await d1(
    "CREATE TABLE IF NOT EXISTS film_scores (film_id TEXT PRIMARY KEY, ord INTEGER NOT NULL, vector TEXT NOT NULL, pv REAL, ps REAL, director TEXT)"
  );
  await d1("CREATE INDEX IF NOT EXISTS idx_film_scores_ord ON film_scores(ord)");
  await d1("CREATE TABLE IF NOT EXISTS corpus_meta (name TEXT PRIMARY KEY, value TEXT NOT NULL)");

  console.log("→ D1: ריקון הטבלה");
  await d1("DELETE FROM film_scores");

  const n = corpus.ids.length;
  console.log(`→ D1: כתיבת ${n} סרטים`);
  for (let start = 0; start < n; start += ROWS_PER_INSERT) {
    const values = [];
    const params = [];
    for (let i = start; i < Math.min(start + ROWS_PER_INSERT, n); i++) {
      const b = params.length;
      values.push(`(?${b + 1}, ?${b + 2}, ?${b + 3}, ?${b + 4}, ?${b + 5}, ?${b + 6})`);
      params.push(corpus.ids[i], i, JSON.stringify(corpus.vec[i]), corpus.pv[i], corpus.ps[i], corpus.dir[i]);
    }
    await d1(`INSERT INTO film_scores (film_id, ord, vector, pv, ps, director) VALUES ${values.join(", ")}`, params);
    if (start % 400 === 0) process.stdout.write(`   ${start}/${n}\r`);
  }
  process.stdout.write(`   ${n}/${n}\n`);

  console.log("→ D1: מטא-דאטה");
  const meta = {
    v: version,
    keys: corpus.keys,
    means: corpus.means,
    stds: corpus.stds,
    count: corpus.ids.length,
    hasPeak: corpus.pv.some((v) => v !== null && v !== undefined),
  };
  await d1("DELETE FROM corpus_meta WHERE name = 'meta' OR name LIKE 'sources:%'");
  await d1("INSERT INTO corpus_meta (name, value) VALUES ('meta', ?1)", [JSON.stringify(meta)]);

  if (corpus.sources) {
    const raw = JSON.stringify(corpus.sources);
    const chunks = [];
    for (let i = 0; i < raw.length; i += SOURCE_CHUNK) chunks.push(raw.slice(i, i + SOURCE_CHUNK));
    await d1("INSERT INTO corpus_meta (name, value) VALUES ('sources:count', ?1)", [String(chunks.length)]);
    for (let i = 0; i < chunks.length; i++) {
      await d1("INSERT INTO corpus_meta (name, value) VALUES (?1, ?2)", [`sources:${i}`, chunks[i]]);
    }
    console.log(`   ציוני המקורות: ${chunks.length} גושים`);
  }

  const kv = process.env.KV_NAMESPACE_ID;
  if (kv) {
    console.log("→ KV: קטלוג פומבי");
    await cf(`/storage/kv/namespaces/${kv}/values/catalog:current`, {
      method: "PUT",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(publicPayload),
    });
    console.log("→ KV: בלוב חם");
    const blob = JSON.stringify({
      v: version,
      keys: corpus.keys,
      means: corpus.means,
      stds: corpus.stds,
      ids: corpus.ids,
      vec: corpus.vec,
      pv: corpus.pv,
      ps: corpus.ps,
      dir: corpus.dir,
      src: corpus.sources,
    });
    await cf(`/storage/kv/namespaces/${kv}/values/corpus:current`, {
      method: "PUT",
      headers: { "Content-Type": "text/plain" },
      body: blob,
    });
    console.log(`   ${(blob.length / 1024).toFixed(0)}KB`);
  } else {
    console.log("→ KV: דילוג (KV_NAMESPACE_ID חסר) — השרת יקרא מ-D1");
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const inputPath = args.input ? resolve(args.input) : resolve(ROOT, "public/final_classified_db.json");
  const sourcesPath = args.sources ? resolve(args.sources) : resolve(ROOT, "public/similarity_sources.json");
  const outPath = resolve(ROOT, "public/films_public.json");

  const films = readJson(inputPath);
  if (!Array.isArray(films) || !films.length) throw new Error(`לא נמצא קורפוס ב-${inputPath}`);
  let sources = null;
  try {
    sources = readJson(sourcesPath);
  } catch {
    console.log("אזהרה: similarity_sources.json לא נמצא — הדמיון יחושב מוקטור ה-z בלבד");
  }

  const version = Math.floor(Date.now() / 1000);
  const corpus = buildFrom(films, sources);

  const pub = publicFilms(films, version);
  writeFileSync(outPath, JSON.stringify(pub));
  console.log(
    `נכתב ${outPath} — ${pub.count} סרטים, ${(JSON.stringify(pub).length / 1024 / 1024).toFixed(2)}MB, גרסה ${version}`
  );

  if (args["dry-run"]) {
    console.log("dry-run: לא הועלה דבר לשרת");
    return;
  }
  await upload(corpus, version, pub);
  console.log("הושלם.");
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
