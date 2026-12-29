// Cloudflare Pages Function: /posters2/<key>
// The user-area branch carries the full 1,870-film corpus, whose newer films use posters2/.
// Those image files live in the main site's build, so this proxies them from there instead of
// duplicating ~43MB of webp into this branch.
const MAIN_ORIGIN = 'https://cinema-dna.pages.dev';
const CACHE_CONTROL = 'public, max-age=86400, s-maxage=86400';

export async function onRequest({ request, params }) {
  if (!['GET', 'HEAD'].includes(request.method)) {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const key = String(params.key || '');
  if (!/^[a-z0-9_]+\.webp$/.test(key)) {
    return new Response('Image not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }

  const cacheKey = new Request(request.url, { method: 'GET' });
  const cache = globalThis.caches?.default;
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return request.method === 'HEAD' ? new Response(null, { status: 200, headers: hit.headers }) : hit;
  }

  const upstream = await fetch(`${MAIN_ORIGIN}/posters2/${key}`, {
    method: 'GET',
    headers: { Accept: 'image/webp,image/*' },
  });
  if (!upstream.ok || !/^image\//.test(upstream.headers.get('content-type') || '')) {
    return new Response('Image not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }

  const body = await upstream.arrayBuffer();
  const res = new Response(body, {
    status: 200,
    headers: {
      'Content-Type': upstream.headers.get('content-type') || 'image/webp',
      'Cache-Control': CACHE_CONTROL,
      'X-Content-Type-Options': 'nosniff',
    },
  });
  if (cache) await cache.put(cacheKey, res.clone());
  return request.method === 'HEAD' ? new Response(null, { status: 200, headers: res.headers }) : res;
}
