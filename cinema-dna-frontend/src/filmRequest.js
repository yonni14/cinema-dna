// Helpers for the film-request feature (search → request → admin approval).

export const TMDB_POSTER_BASE = 'https://image.tmdb.org/t/p/w342';
export const TMDB_POSTER_THUMB = 'https://image.tmdb.org/t/p/w92';

export function tmdbPoster(path, base = TMDB_POSTER_BASE) {
  return path ? `${base}${path}` : '';
}

export function normalizeTitle(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\u0590-\u05ff]+/g, ' ')
    .trim();
}

// A TMDB search hit is "already in the corpus" when a film with the same
// normalized title and a year within one is present.
export function findCorpusMovie(movies, result) {
  if (!result || !Array.isArray(movies) || movies.length === 0) return null;
  const titles = [result.title, result.original_title]
    .map(normalizeTitle)
    .filter(Boolean);
  if (titles.length === 0) return null;

  const candidates = movies.filter((m) => {
    const movieTitles = [normalizeTitle(m.e_title), normalizeTitle(m.h_title)];
    return titles.some((t) => movieTitles.includes(t));
  });
  if (candidates.length === 0) return null;

  const year = Number(result.year) || null;
  if (!year) return candidates[0];
  return candidates.find((m) => Math.abs((Number(m.year) || 0) - year) <= 1) || null;
}

export async function searchFilms(query) {
  const q = String(query || '').trim();
  if (q.length < 2) return [];
  const res = await fetch(`/api/film-search?q=${encodeURIComponent(q)}`);
  if (!res.ok) throw new Error('search failed');
  const data = await res.json();
  return Array.isArray(data.results) ? data.results : [];
}

export async function fetchFilmDetails(tmdbId) {
  const res = await fetch(`/api/film-search?id=${encodeURIComponent(tmdbId)}`);
  if (!res.ok) throw new Error('details failed');
  const data = await res.json();
  return data.result || null;
}

export async function sendFilmRequest(payload) {
  const res = await fetch('/api/film-request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'request failed');
    err.status = res.status;
    throw err;
  }
  return data;
}
