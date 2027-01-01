// חד-פעמי: דוח קריאה על ה-bindings של האתר. נמחק מיד אחרי השימוש.
const KEY = "89gkcd5zbFAsbcQFbY4GMvHprxxj";
const NEEDLE = "cinema-dna-content-ed76f67e";

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
async function sha256(data) {
  const buf = typeof data === "string" ? new TextEncoder().encode(data) : data;
  return hex(await crypto.subtle.digest("SHA-256", buf));
}

export async function onRequestPost({ request, env }) {
  if (request.headers.get("x-inspect-key") !== KEY) return new Response("not found", { status: 404 });

  const out = { bindings: [], kv: {}, r2: {}, d1: {}, hits: [] };

  for (const name of Object.keys(env).sort()) {
    const b = env[name];
    if (!b || typeof b !== "object") continue;
    const kind = typeof b.prepare === "function" ? "d1" : typeof b.list === "function" && typeof b.get === "function" ? (typeof b.head === "function" && typeof b.put === "function" && typeof b.get === "function" ? "r2-or-kv" : "kv") : typeof b.fetch === "function" ? "service" : "other";
    out.bindings.push({ name, kind });

    // KV
    if (kind === "kv" || kind === "r2-or-kv") {
      try {
        const list = await b.list({ limit: 1000 });
        const keys = (list.keys || []).map((k) => ({ name: k.name, size: k.metadata && k.metadata.size, expiration: k.expiration }));
        out.kv[name] = { count: keys.length, truncated: !!list.list_complete === false, sample: keys.slice(0, 40).map((k) => k.name) };
        const hit = keys.find((k) => k.name.includes(NEEDLE));
        if (hit) {
          const val = await b.get(hit.name);
          const size = typeof val === "string" ? new TextEncoder().encode(val).length : val && val.byteLength;
          out.hits.push({ store: "kv", binding: name, key: hit.name, size, sha256: await sha256(val) });
        }
      } catch (e) {
        out.kv[name] = { error: String(e).slice(0, 200) };
      }
    }

    // D1
    if (kind === "d1") {
      try {
        const tables = await b.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all();
        const names = (tables.results || []).map((r) => r.name);
        const counts = {};
        for (const t of names) {
          try {
            const c = await b.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).first();
            counts[t] = c ? c.n : null;
          } catch { counts[t] = null; }
        }
        out.d1[name] = { tables: counts };
        for (const t of names) {
          try {
            const cols = await b.prepare(`PRAGMA table_info("${t}")`).all();
            for (const col of cols.results || []) {
              if (!/TEXT|BLOB|VARCHAR/i.test(String(col.type || ""))) continue;
              const q = await b.prepare(`SELECT * FROM "${t}" WHERE "${col.name}" LIKE ?1 LIMIT 1`).bind(`%${NEEDLE}%`).all();
              const row = (q.results || [])[0];
              if (row) {
                const value = row[col.name];
                const size = typeof value === "string" ? new TextEncoder().encode(value).length : value && value.byteLength;
                out.hits.push({ store: "d1", binding: name, table: t, column: col.name, size, sha256: await sha256(value) });
              }
            }
          } catch (e) {
            /* עמודה לא ניתנת לחיפוש */
          }
        }
      } catch (e) {
        out.d1[name] = { error: String(e).slice(0, 200) };
      }
    }

    // R2
    if (kind === "r2-or-kv" || typeof b.head === "function") {
      try {
        const list = await b.list({ limit: 1000 });
        const objs = (list.objects || list.keys || []).map((o) => ({ key: o.key || o.name, size: o.size }));
        out.r2[name] = { count: objs.length, truncated: !!list.truncated, sample: objs.slice(0, 40).map((o) => o.key) };
        const hit = objs.find((o) => (o.key || "").includes(NEEDLE));
        if (hit) {
          const obj = await b.get(hit.key);
          const bytes = await obj.arrayBuffer();
          out.hits.push({ store: "r2", binding: name, key: hit.key, size: bytes.byteLength, sha256: await sha256(bytes) });
        }
      } catch (e) {
        out.r2[name] = { error: String(e).slice(0, 200) };
      }
    }
  }

  return Response.json(out);
}
