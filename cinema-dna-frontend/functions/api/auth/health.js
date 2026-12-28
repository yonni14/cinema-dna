// Cloudflare Pages Function: GET /api/auth/health
// Temporary diagnostics for the preview: booleans and row counts only, never values.
import { currentUser } from '../../../lib/user-area.js';

const json = (body) =>
  new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

export async function onRequestGet({ request, env }) {
  const out = {
    db: !!env.DB,
    clientId: !!env.GOOGLE_CLIENT_ID,
    clientSecret: !!env.GOOGLE_CLIENT_SECRET,
    users: null,
    sessions: null,
    signedIn: false,
  };
  if (env.DB) {
    try {
      const u = await env.DB.prepare('SELECT COUNT(*) AS n FROM cdna_users').first();
      const s = await env.DB.prepare('SELECT COUNT(*) AS n FROM cdna_sessions').first();
      out.users = u ? u.n : null;
      out.sessions = s ? s.n : null;
      const me = await currentUser(env, request);
      out.signedIn = !!me;
    } catch (err) {
      out.error = String((err && err.message) || err).slice(0, 200);
    }
  }
  return json(out);
}
