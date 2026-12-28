// Cloudflare Pages Function: /api/ratings
// POST { film_id, rating }            -> upsert one rating for the signed-in user
// POST { items: [{film_id, rating}] } -> batch upsert (CSV import), up to 1000 rows
// DELETE ?film_id=...                 -> remove one rating
import { currentUser, json } from '../../lib/user-area.js';

const FILM_ID = /^[A-Za-z0-9_-]{1,64}$/;

const validRating = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  if (n < 0.5 || n > 5) return null;
  return Math.round(n * 2) / 2;
};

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

  const stmt = env.DB.prepare(
    `INSERT INTO cdna_ratings (user_id, film_id, rating, source)
     VALUES (?, ?, ?, 'site')
     ON CONFLICT(user_id, film_id) DO UPDATE SET
       rating = excluded.rating,
       source = 'site',
       updated_at = datetime('now')`
  );

  if (Array.isArray(body.items)) {
    const rows = [];
    for (const item of body.items.slice(0, 1000)) {
      const id = String(item && item.film_id || '');
      const value = validRating(item && item.rating);
      if (!FILM_ID.test(id) || value == null) continue;
      rows.push(stmt.bind(user.id, id, value));
    }
    if (!rows.length) return json({ error: 'Bad request' }, 400);
    await env.DB.batch(rows);
    return json({ ok: true, saved: rows.length });
  }

  const filmId = String(body.film_id || '');
  const rating = validRating(body.rating);
  if (!FILM_ID.test(filmId) || rating == null) return json({ error: 'Bad request' }, 400);

  await stmt.bind(user.id, filmId, rating).run();

  return json({ ok: true, film_id: filmId, rating });
}

export async function onRequestDelete({ request, env }) {
  if (!env.DB) return json({ error: 'Storage not configured' }, 500);
  const user = await currentUser(env, request);
  if (!user) return json({ error: 'Not signed in' }, 401);

  const filmId = new URL(request.url).searchParams.get('film_id') || '';
  if (!FILM_ID.test(filmId)) return json({ error: 'Bad request' }, 400);

  await env.DB.prepare('DELETE FROM cdna_ratings WHERE user_id = ? AND film_id = ?')
    .bind(user.id, filmId)
    .run();

  return json({ ok: true });
}
