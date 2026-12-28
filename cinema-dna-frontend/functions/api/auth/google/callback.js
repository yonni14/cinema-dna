// Cloudflare Pages Function: GET /api/auth/google/callback
// Exchanges the code for tokens, upserts the user, opens a session, returns to /account.
import {
  SESSION_COOKIE,
  STATE_COOKIE,
  clearCookie,
  cookie,
  createSession,
  origin,
  readCookie,
} from '../../../../lib/user-area.js';

// Every failure ends on /account with a short code, so the visitor never sees raw JSON.
const fail = (code) => {
  const headers = new Headers({ Location: `/account?e=${code}`, 'Cache-Control': 'no-store' });
  headers.append('Set-Cookie', clearCookie(STATE_COOKIE));
  return new Response(null, { status: 302, headers });
};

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
  if (!env.DB) return fail('storage');
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return fail('config');

  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const expected = readCookie(request, STATE_COOKIE);

  if (!code) return fail('nocode');
  if (!state || !expected || state !== expected) return fail('state');

  const body = new URLSearchParams({
    code,
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    redirect_uri: `${origin(request)}/api/auth/google/callback`,
    grant_type: 'authorization_code',
  });

  let tokens;
  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!tokenRes.ok) return fail('token');
    tokens = await tokenRes.json();
  } catch {
    return fail('token');
  }

  const claims = decodeJwtPayload(tokens.id_token);
  if (!claims || !claims.sub) return fail('identity');
  if (claims.aud !== env.GOOGLE_CLIENT_ID) return fail('audience');

  try {
    await env.DB.prepare(
      `INSERT INTO cdna_users (google_sub, email, name, picture)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(google_sub) DO UPDATE SET
         email = excluded.email,
         name = excluded.name,
         picture = excluded.picture,
         last_seen_at = datetime('now')`
    )
      .bind(claims.sub, String(claims.email || ''), String(claims.name || ''), String(claims.picture || ''))
      .run();
  } catch {
    return fail('user');
  }

  const user = await env.DB.prepare('SELECT id FROM cdna_users WHERE google_sub = ?').bind(claims.sub).first();
  if (!user) return fail('user');

  let session;
  try {
    session = await createSession(env, user.id);
  } catch {
    return fail('session');
  }

  const headers = new Headers({ Location: '/account', 'Cache-Control': 'no-store' });
  headers.append('Set-Cookie', cookie(SESSION_COOKIE, session.id, { maxAge: session.maxAge }));
  headers.append('Set-Cookie', clearCookie(STATE_COOKIE));
  return new Response(null, { status: 302, headers });
}
