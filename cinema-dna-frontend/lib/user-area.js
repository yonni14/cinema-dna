// Shared helpers for the Cinema DNA user area Pages Functions.
// Sessions live in D1 (table cdna_sessions) and ride in an HttpOnly cookie.

export const SESSION_COOKIE = 'cdna_session';
export const STATE_COOKIE = 'cdna_oauth_state';
export const SESSION_DAYS = 30;

export const json = (body, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });

export function readCookie(request, name) {
  const raw = request.headers.get('Cookie') || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

export function cookie(name, value, { maxAge, secure = true, httpOnly = true, sameSite = 'Lax' } = {}) {
  const bits = [`${name}=${encodeURIComponent(value)}`, 'Path=/', `SameSite=${sameSite}`];
  if (httpOnly) bits.push('HttpOnly');
  if (secure) bits.push('Secure');
  if (typeof maxAge === 'number') bits.push(`Max-Age=${maxAge}`);
  return bits.join('; ');
}

export const clearCookie = (name) => cookie(name, '', { maxAge: 0 });

export function randomToken(bytes = 32) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function createSession(env, userId) {
  const id = randomToken(32);
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  await env.DB.prepare('INSERT INTO cdna_sessions (id, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(id, userId, expires)
    .run();
  return { id, expires, maxAge: SESSION_DAYS * 86400 };
}

export async function currentUser(env, request) {
  const sid = readCookie(request, SESSION_COOKIE);
  if (!sid) return null;
  const row = await env.DB.prepare(
    `SELECT s.id AS session_id, s.expires_at, u.id, u.email, u.name, u.picture
       FROM cdna_sessions s JOIN cdna_users u ON u.id = s.user_id
      WHERE s.id = ?`
  )
    .bind(sid)
    .first();
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await env.DB.prepare('DELETE FROM cdna_sessions WHERE id = ?').bind(sid).run();
    return null;
  }
  return { sessionId: row.session_id, id: row.id, email: row.email, name: row.name, picture: row.picture };
}

export async function destroySession(env, request) {
  const sid = readCookie(request, SESSION_COOKIE);
  if (sid) await env.DB.prepare('DELETE FROM cdna_sessions WHERE id = ?').bind(sid).run();
}

export const origin = (request) => new URL(request.url).origin;
