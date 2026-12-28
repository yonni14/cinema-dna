// Cloudflare Pages Function: GET /api/me
// Returns the signed-in user and their ratings, or { user: null }.
import { currentUser, json } from '../../lib/user-area.js';

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ user: null, ratings: [], configured: false });

  const user = await currentUser(env, request);
  if (!user) return json({ user: null, ratings: [], configured: true });

  const { results } = await env.DB.prepare(
    'SELECT film_id, rating, source FROM cdna_ratings WHERE user_id = ?'
  )
    .bind(user.id)
    .all();

  return json({
    user: { id: user.id, email: user.email, name: user.name, picture: user.picture },
    ratings: results || [],
    configured: true,
  });
}
