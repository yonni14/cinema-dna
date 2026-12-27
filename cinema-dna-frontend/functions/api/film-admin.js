// Cloudflare Pages Function: /api/film-admin
// GET  → list of film requests + counters (requires the admin cookie)
// POST → { action: "login" | "logout" | "approve" | "reject" | "restore" | "delete", id?, password? }
// Auth: a single password in env.ADMIN_PASSWORD. A successful login sets an
// HttpOnly cookie holding an HMAC of the password, so the password itself is
// never stored in the browser.

const COOKIE = "cdna_admin";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 30;
const TOKEN_MESSAGE = "cinema-dna-admin-v1";

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers,
    },
  });

function readCookie(request, name) {
  const raw = request.headers.get("Cookie") || "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i === -1) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return "";
}

function safeEqual(a, b) {
  const x = String(a || "");
  const y = String(b || "");
  if (x.length !== y.length || x.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i += 1) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

async function tokenFor(password) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(TOKEN_MESSAGE));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function isAuthed(request, env) {
  const password = env.ADMIN_PASSWORD;
  if (!password) return false;
  const token = readCookie(request, COOKIE);
  if (!token) return false;
  return safeEqual(token, await tokenFor(password));
}

const cookieHeader = (value, maxAge) =>
  `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

async function stats(env) {
  const rows = await env.DB.prepare(
    "SELECT status, COUNT(*) AS n, SUM(request_count) AS reqs FROM film_requests GROUP BY status"
  ).all();
  const out = { pending: 0, approved: 0, rejected: 0, total: 0, requests: 0 };
  for (const r of rows.results || []) {
    if (out[r.status] !== undefined) out[r.status] = r.n;
    out.total += r.n;
    out.requests += r.reqs || 0;
  }
  return out;
}

export async function onRequestGet(context) {
  const { request, env } = context;
  if (!env.DB) return json({ error: "Storage not configured" }, 500);
  if (!(await isAuthed(request, env))) return json({ authed: false }, 401);

  const url = new URL(request.url);
  const status = (url.searchParams.get("status") || "").trim();

  const sql = status
    ? `SELECT id, tmdb_id, title_he, title_en, year, poster_path, director, note, status,
              request_count, created_at, updated_at
         FROM film_requests WHERE status = ?1
        ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,
                 updated_at DESC, id DESC
        LIMIT 500`
    : `SELECT id, tmdb_id, title_he, title_en, year, poster_path, director, note, status,
              request_count, created_at, updated_at
         FROM film_requests
        ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,
                 updated_at DESC, id DESC
        LIMIT 500`;

  const stmt = status ? env.DB.prepare(sql).bind(status) : env.DB.prepare(sql);
  const rows = await stmt.all();

  return json({ authed: true, requests: rows.results || [], stats: await stats(env) });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env.DB) return json({ error: "Storage not configured" }, 500);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Bad request" }, 400);
  }

  const action = String(body.action || "");

  if (action === "login") {
    const password = env.ADMIN_PASSWORD;
    if (!password) return json({ error: "Admin password not configured" }, 500);
    if (!safeEqual(String(body.password || ""), password)) {
      return json({ error: "Wrong password" }, 401);
    }
    const token = await tokenFor(password);
    return json({ authed: true }, 200, { "Set-Cookie": cookieHeader(token, COOKIE_MAX_AGE) });
  }

  if (action === "logout") {
    return json({ authed: false }, 200, { "Set-Cookie": cookieHeader("", 0) });
  }

  if (!(await isAuthed(request, env))) return json({ authed: false }, 401);

  const id = parseInt(body.id, 10);
  if (!Number.isFinite(id)) return json({ error: "Bad id" }, 400);

  if (action === "delete") {
    await env.DB.prepare("DELETE FROM film_requests WHERE id = ?1").bind(id).run();
    return json({ authed: true, deleted: id, stats: await stats(env) });
  }

  const statusMap = { approve: "approved", reject: "rejected", restore: "pending" };
  const status = statusMap[action];
  if (!status) return json({ error: "Unknown action" }, 400);

  await env.DB.prepare(
    "UPDATE film_requests SET status = ?1, updated_at = datetime('now') WHERE id = ?2"
  )
    .bind(status, id)
    .run();

  return json({ authed: true, id, status, stats: await stats(env) });
}
