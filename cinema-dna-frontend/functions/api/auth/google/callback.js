// Cloudflare Pages Function: GET /api/auth/google/callback
// Exchanges the code for tokens, upserts the user, opens a session, returns to /account.
import {
  SESSION_COOKIE,
  STATE_COOKIE,
  clearCookie,
  cookie,
  createSession,
  json,
  origin,
  readCookie,
} from '../../../../lib/user-area.js';

const fail = (message, status = 400) =>
  json({ error: message }, status, { 'Set-Cookie': clearCookie(STATE_COOKIE) });

function decodeJwtPayload(token) {
  const part = String(token || '').split('.')[1];
  if (!part) return null;
  const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  try {
    const bytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return fail('Storage not configured', 500);
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return fail('Google sign-in not configured', 500);

  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const expected = readCookie(request, STATE_COOKIE);

  if (!code) return fail('Missing code');
  if (!state || !expected || state !== expected) return fail('State mismatch');

  const body = new URLSearchParams({
    code,
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    redirect_uri: `${origin(request)}/api/auth/google/callback`,
    grant_type: 'authorization_code',
  });

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!tokenRes.ok) return fail('Token exchange failed', 502);

  const tokens = await tokenRes.json();
  const claims = decodeJwtPayload(tokens.id_token);
  if (!claims || !claims.sub) return fail('No identity in token', 502);
  if (claims.aud !== env.GOOGLE_CLIENT_ID) return fail('Token audience mismatch', 400);

  const email = String(claims.email || '');
  const name = String(claims.name || '');
  const picture = String(claims.picture || '');

  await env.DB.prepare(
    `INSERT INTO cdna_users (google_sub, email, name, picture)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(google_sub) DO UPDATE SET
       email = excluded.email,
       name = excluded.name,
       picture = excluded.picture,
       last_seen_at = datetime('now')`
  )
    .bind(claims.sub, email, name, picture)
    .run();

  const user = await env.DB.prepare('SELECT id FROM cdna_users WHERE google_sub = ?').bind(claims.sub).first();
  if (!user) return fail('User not stored', 500);

  const session = await createSession(env, user.id);

  return new Response(null, {
    status: 302,
    headers: {
      Location: '/account',
      'Set-Cookie': `${cookie(SESSION_COOKIE, session.id, { maxAge: session.maxAge })}, ${clearCookie(STATE_COOKIE)}`,
      'Cache-Control': 'no-store',
    },
  });
}
