// Cloudflare Pages Function: POST /api/import/letterboxd  { username }
// Reads the public Letterboxd RSS feed for a username (about 50 recent entries) server-side,
// because letterboxd.com sends no CORS headers for the browser. Full history comes from the
// user's own CSV export, which the browser parses and posts to /api/ratings.
import { currentUser, json, origin } from '../../../lib/user-area.js';

const USERNAME = /^[A-Za-z0-9_-]{1,40}$/;

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\u0590-\u05ff ]+/g, ' ')
    .replace(/\b(the|a|an|le|la|les|el|il|der|die|das)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const unescapeXml = (s) =>
  String(s || '')
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

function parseFeed(xml) {
  const out = [];
  for (const chunk of xml.split('<item>').slice(1)) {
    const title = chunk.match(/<letterboxd:filmTitle>([\s\S]*?)<\/letterboxd:filmTitle>/);
    const year = chunk.match(/<letterboxd:filmYear>(\d{4})<\/letterboxd:filmYear>/);
    const rating = chunk.match(/<letterboxd:memberRating>([\d.]+)<\/letterboxd:memberRating>/);
    if (!title) continue;
    out.push({
      title: unescapeXml(title[1]).trim(),
      year: year ? Number(year[1]) : null,
      rating: rating ? Number(rating[1]) : null,
    });
  }
  return out;
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: 'Storage not configured' }, 500);
  const user = await currentUser(env, request);
  if (!user) return json({ error: 'Not signed in' }, 401);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Bad request' }, 400);
  }
  const username = String(body.username || '').trim();
  if (!USERNAME.test(username)) return json({ error: 'Bad request' }, 400);

  const res = await fetch(`https://letterboxd.com/${username}/rss/`, {
    headers: { 'User-Agent': 'CinemaDNA/1.0 (+https://cinema-dna.pages.dev)' },
  });
  if (res.status === 404) return json({ error: 'No such username' }, 404);
  if (!res.ok) return json({ error: 'Letterboxd did not answer' }, 502);

  const entries = parseFeed(await res.text());
  if (!entries.length) return json({ error: 'No films in that feed' }, 404);

  const dbRes = await fetch(`${origin(request)}/final_classified_db.json`);
  const corpus = dbRes.ok ? await dbRes.json() : [];
  const byKey = new Map();
  for (const film of corpus) {
    const year = Number(film.year) || null;
    for (const t of [film.e_title, film.h_title]) {
      if (!t) continue;
      byKey.set(`${norm(t)}|${year}`, film);
    }
  }

  const matched = [];
  const unmatched = [];
  for (const entry of entries) {
    let film = byKey.get(`${norm(entry.title)}|${entry.year}`);
    if (!film && entry.year) {
      for (const dy of [-1, 1]) {
        film = byKey.get(`${norm(entry.title)}|${entry.year + dy}`);
        if (film) break;
      }
    }
    if (film) matched.push({ film_id: film.id, rating: entry.rating });
    else unmatched.push(entry.title + (entry.year ? ` (${entry.year})` : ''));
  }

  const rated = matched.filter((m) => m.rating != null);
  const stmt = env.DB.prepare(
    `INSERT INTO cdna_ratings (user_id, film_id, rating, source)
     VALUES (?, ?, ?, 'letterboxd')
     ON CONFLICT(user_id, film_id) DO UPDATE SET
       rating = excluded.rating,
       source = 'letterboxd',
       updated_at = datetime('now')
     WHERE cdna_ratings.source <> 'site'`
  );
  const batch = rated.map((m) => stmt.bind(user.id, m.film_id, m.rating));
  if (batch.length) await env.DB.batch(batch);

  await env.DB.prepare(
    `INSERT INTO cdna_imports (user_id, username, matched, unmatched, unmatched_json)
     VALUES (?, ?, ?, ?, ?)`
  )
    .bind(user.id, username, matched.length, unmatched.length, JSON.stringify(unmatched.slice(0, 200)))
    .run();

  return json({
    username,
    found: entries.length,
    matched: matched.length,
    unmatched: unmatched.length,
    unmatched_titles: unmatched.slice(0, 40),
    ratings: rated,
  });
}
