// Cloudflare Pages Function: /api/auth/logout
import { SESSION_COOKIE, clearCookie, destroySession } from '../../../../lib/user-area.js';

export async function onRequest({ request, env }) {
  if (env.DB) await destroySession(env, request);
  return new Response(null, {
    status: 302,
    headers: {
      Location: '/account',
      'Set-Cookie': clearCookie(SESSION_COOKIE),
      'Cache-Control': 'no-store',
    },
  });
}
