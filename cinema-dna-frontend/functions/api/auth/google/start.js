// Cloudflare Pages Function: GET /api/auth/google/start
// Starts the Google OAuth code flow. Needs env.GOOGLE_CLIENT_ID.
import { cookie, json, origin, randomToken, STATE_COOKIE } from '../../../../lib/user-area.js';

export function onRequestGet({ request, env }) {
  if (!env.GOOGLE_CLIENT_ID) return json({ error: 'Google sign-in not configured' }, 500);

  const state = randomToken(16);
  const redirectUri = `${origin(request)}/api/auth/google/callback`;
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', env.GOOGLE_CLIENT_ID);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('state', state);
  url.searchParams.set('prompt', 'select_account');

  return new Response(null, {
    status: 302,
    headers: {
      Location: url.toString(),
      'Set-Cookie': cookie(STATE_COOKIE, state, { maxAge: 600 }),
      'Cache-Control': 'no-store',
    },
  });
}
