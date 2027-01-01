/**
 * בדיקה שהקטלוג הפומבי לא נושא שדות ציונים.
 * שימוש: node tools/verify_catalog.mjs [file.json | URL]   (ברירת מחדל: הפרודקשן)
 * יוצא בקוד 1 אם נמצא שדה אסור — כך אפשר לשרשר אותה אחרי כל גל פרסום.
 */
import { readFileSync } from "node:fs";
import { CATALOG_SECRET_FIELDS, CATALOG_DETAIL_FIELDS } from "../lib/corpus.js";

const target = process.argv[2] || "https://cinema-dna.pages.dev/api/catalog";
const raw = /^https?:\/\//.test(target)
  ? await (await fetch(target, { headers: { "cache-control": "no-cache" } })).text()
  : readFileSync(target, "utf8");

const parsed = JSON.parse(raw);
const films = Array.isArray(parsed) ? parsed : parsed.films || [];
const counts = {};
const detailCounts = {};
CATALOG_SECRET_FIELDS.forEach((k) => {
  counts[k] = films.filter((f) => f && k in f).length;
});
// שדות הפירוט לא נועדו להגיע לקטלוג: הם נשלחים רק עם הסרט שנפתח.
CATALOG_DETAIL_FIELDS.forEach((k) => {
  detailCounts[k] = films.filter((f) => f && k in f).length;
});
const offenders = [...Object.entries(counts), ...Object.entries(detailCounts)].filter(([, n]) => n > 0);
console.log(`films: ${films.length}`);
console.log(CATALOG_SECRET_FIELDS.map((k) => `${k}=${counts[k]}`).join(" "));
console.log(`detail: ${CATALOG_DETAIL_FIELDS.map((k) => `${k}=${detailCounts[k]}`).join(" ")}`);
if (offenders.length) {
  console.error(`FAIL: ${offenders.map(([k, n]) => `${k} on ${n} films`).join(", ")}`);
  process.exit(1);
}
console.log("OK: no score fields and no detail fields in the public catalog");
