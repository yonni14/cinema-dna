// חד-פעמי: מנקה שדות ציונים מהקטלוג ב-KV. נמחק מיד אחרי ההרצה.
import { CATALOG_SECRET_FIELDS } from "../lib/corpus.js";

const KEY = "xzuikUYPcOfAVVys1cdjsgRR36Ym";

export async function onRequestPost({ request, env }) {
  if (request.headers.get("x-cleanup-key") !== KEY) {
    return new Response("not found", { status: 404 });
  }
  const raw = await env.SCORES_KV.get("catalog:current");
  if (!raw) return Response.json({ error: "no_catalog" }, { status: 503 });
  const parsed = JSON.parse(raw);
  const films = Array.isArray(parsed) ? parsed : parsed.films;
  let touched = 0;
  films.forEach((f) => {
    CATALOG_SECRET_FIELDS.forEach((k) => {
      if (f && k in f) {
        delete f[k];
        touched += 1;
      }
    });
  });
  const out = JSON.stringify(Array.isArray(parsed) ? films : { ...parsed, films });
  await env.SCORES_KV.put("catalog:current", out);
  return Response.json({ ok: true, films: films.length, removed: touched, bytes: out.length, before: raw.length });
}
