import React, { useEffect, useMemo, useRef, useState } from 'react';
import '../account.css';

const AXES = [
  'chamber_intimacy',
  'emotional_restraint',
  'plot_vs_mood',
  'raw_vs_stylized',
  'emotional_warmth',
  'psychological_depth',
  'irony_and_satire',
  'ambiguity_level',
  'grounded_vs_surreal',
  'emotional_heaviness',
  'violence_level',
  'sexuality_level',
];

const LABELS = [
  'קאמריות ואינטימיות פנימית',
  'איפוק רגשי וסאבטקסט',
  'עלילה מול הוויה',
  'ריאליזם מול סגנון מוקפד',
  'טמפרטורה רגשית וחמלה',
  'עומק פסיכולוגי וקיומי',
  'אירוניה וסאטירה',
  'עמימות מוסרית ונרטיבית',
  'האבסורד, אקראיות וחוסר פשר',
  'כובד רגשי ומועקה',
  'אלימות בסרט כולו',
  'מיניות בסרט כולו',
];

const RATE_TITLES = [
  'One Battle After Another',
  'Sentimental Value',
  'Anora',
  'The Brutalist',
  'Eddington',
  'Dreams',
  'The Phoenician Scheme',
  'Young Mothers',
];

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[’'`.,:;!?"()\-–—]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^the /, '');

function toFilm(raw) {
  const posterPath = String(raw.local_poster || '');
  return {
    id: raw.id,
    h: raw.h_title,
    e: raw.e_title,
    y: raw.year,
    d: raw.director_h,
    p: posterPath,
    a: AXES.map((k) => Number(raw.dna && raw.dna[k]) || 0),
  };
}

function parseCsv(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .filter((l) => l.trim().length);
  if (!lines.length) return [];
  const split = (line) => {
    const out = [];
    let cur = '';
    let q = false;
    for (const ch of line) {
      if (ch === '"') q = !q;
      else if (ch === ',' && !q) {
        out.push(cur);
        cur = '';
      } else cur += ch;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  };
  const head = split(lines[0]).map((h) => h.toLowerCase());
  const hasHeader = head.includes('name');
  const idxName = hasHeader ? head.indexOf('name') : 1;
  const idxYear = hasHeader ? head.indexOf('year') : 2;
  const idxRating = hasHeader ? head.indexOf('rating') : 4;
  const rows = hasHeader ? lines.slice(1) : lines;
  const out = [];
  for (const line of rows) {
    const c = split(line);
    const name = c[idxName];
    if (!name) continue;
    const year = idxYear >= 0 ? parseInt(c[idxYear], 10) : NaN;
    const rating = idxRating >= 0 ? parseFloat(c[idxRating]) : NaN;
    out.push({
      name,
      year: Number.isFinite(year) ? year : undefined,
      rating: Number.isFinite(rating) ? rating : undefined,
    });
  }
  return out;
}

function buildProfile(items) {
  if (!items.length) return null;
  const rated = items.filter((x) => x.rating != null);
  const use = rated.length >= 5 ? rated : items;
  const acc = new Array(12).fill(0);
  let wsum = 0;
  for (const it of use) {
    const w = it.rating != null ? it.rating - 2.5 : 0.6;
    for (let k = 0; k < 12; k += 1) acc[k] += w * it.film.a[k];
    wsum += w;
  }
  if (wsum <= 0.2) {
    const mean = new Array(12).fill(0);
    for (const it of use) for (let k = 0; k < 12; k += 1) mean[k] += it.film.a[k] / use.length;
    return mean;
  }
  return acc.map((v) => Math.max(0, Math.min(10, v / wsum)));
}

function matchPct(film, profile) {
  let d = 0;
  for (let k = 0; k < 12; k += 1) d += Math.abs(film.a[k] - profile[k]);
  d /= 12;
  return Math.round(Math.max(1, Math.min(99, 100 - d * 11)));
}

function closestAxes(film, profile) {
  let near = 0;
  let far = 0;
  let nearGap = 99;
  let farGap = -1;
  for (let k = 0; k < 12; k += 1) {
    const gap = Math.abs(film.a[k] - profile[k]);
    if (gap < nearGap) {
      nearGap = gap;
      near = k;
    }
    if (gap > farGap) {
      farGap = gap;
      far = k;
    }
  }
  return { near, far };
}

function Stars({ value, onPick, onClear }) {
  const set = value != null;
  return (
    <div className={'cd-stars' + (onPick ? ' pick' : '') + (set ? ' set' : '')}>
      {[1, 2, 3, 4, 5].map((n) => {
        const on = set && value >= n - 0.25;
        if (!onPick) {
          return (
            <span key={n} className={'cd-star' + (on ? ' on' : '')} aria-hidden="true">
              {on ? '★' : '☆'}
            </span>
          );
        }
        return (
          <button
            key={n}
            type="button"
            className={'cd-star' + (on ? ' on' : '')}
            onClick={() => onPick(n)}
            aria-label={`${n} כוכבים`}
            aria-pressed={set && value === n}
          >
            {on ? '★' : '☆'}
          </button>
        );
      })}
      {set && <b className="cd-val">{Number.isInteger(value) ? value : Number(value).toFixed(1)}</b>}
      {set && onClear && (
        <button type="button" className="cd-clear" onClick={onClear} aria-label="ביטול הדירוג">
          ×
        </button>
      )}
    </div>
  );
}

// סימון מצב ההתחברות לדף הבית (cinema-dna.pages.dev) דרך קוקי קריא על הדומיין המשותף.
const ME_COOKIE = 'cdna_me';
function writeMeCookie(user) {
  const shared = /(^|\.)cinema-dna\.pages\.dev$/.test(window.location.hostname)
    ? '; Domain=.cinema-dna.pages.dev'
    : '';
  if (!user) {
    document.cookie = `${ME_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${shared}`;
    return;
  }
  const value = encodeURIComponent(JSON.stringify({ n: user.name || '', p: user.picture || '' }));
  document.cookie = `${ME_COOKIE}=${value}; Path=/; Max-Age=${30 * 86400}; SameSite=Lax${shared}`;
}

// תמונות: הנתיב כמו שהוא במאגר (posters/N.webp או posters2/cXXXX.webp); תמונת ריק כשאין פוסטר.
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const poster = (p) => {
  const s = String(p || '');
  if (!s) return BLANK;
  return s.startsWith('/') ? s : `/${s}`;
};

export default function AccountPage() {
  const [corpus, setCorpus] = useState([]);
  const [user, setUser] = useState(null);
  const [ratings, setRatings] = useState({});
  const [screen, setScreen] = useState('films');
  const [selected, setSelected] = useState(null);
  const [unmatched, setUnmatched] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [username, setUsername] = useState('');
  const [tab, setTab] = useState('all');
  const [ready, setReady] = useState(false);
  const [authError, setAuthError] = useState(false);
  const fileRef = useRef(null);

  const byName = useMemo(() => {
    const map = new Map();
    for (const f of corpus) {
      for (const key of [norm(f.e), norm(f.h)]) {
        if (!key) continue;
        const list = map.get(key) || [];
        list.push(f);
        map.set(key, list);
      }
    }
    return map;
  }, [corpus]);

  const byId = useMemo(() => {
    const map = new Map();
    for (const f of corpus) map.set(f.id, f);
    return map;
  }, [corpus]);

  const findFilm = (name, year) => {
    const list = byName.get(norm(name));
    if (!list || !list.length) return null;
    if (year) {
      const exact = list.find((f) => f.y === year);
      if (exact) return exact;
      const near = list.find((f) => Math.abs(f.y - year) <= 1);
      if (near) return near;
    }
    return list[0];
  };

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('e')) setAuthError(true);
    fetch('/final_classified_db.json')
      .then((r) => r.json())
      .then((rows) => setCorpus(rows.map(toFilm)))
      .catch(() => setError('המאגר לא נטען'));
    fetch('/api/me')
      .then((r) => r.json())
      .then((data) => {
        setUser(data.user || null);
        writeMeCookie(data.user || null);
        const map = {};
        for (const row of data.ratings || []) map[row.film_id] = row.rating;
        setRatings(map);
        const want = new URLSearchParams(window.location.search).get('s');
        const allowed = ['films', 'rate', 'import'];
        setScreen(data.user ? (allowed.includes(want) ? want : 'films') : 'signin');
      })
      .catch(() => setScreen('signin'))
      .finally(() => setReady(true));
  }, []);

  const items = useMemo(() => {
    const out = [];
    for (const [id, rating] of Object.entries(ratings)) {
      const film = byId.get(id);
      if (film) out.push({ film, rating });
    }
    return out;
  }, [ratings, byId]);

  const profile = useMemo(() => buildProfile(items), [items]);
  const ratedCount = items.filter((x) => x.rating != null).length;

  const films = useMemo(
    () => (tab === 'rated' ? items.filter((x) => x.rating != null) : items),
    [items, tab]
  );
  const sortedFilms = useMemo(() => {
    if (!profile) return films;
    return [...films].sort((a, b) => matchPct(b.film, profile) - matchPct(a.film, profile));
  }, [films, profile]);

  const current = selected ? byId.get(selected) : null;

  async function saveRating(filmId, value) {
    setRatings((prev) => {
      const next = { ...prev };
      if (value == null) delete next[filmId];
      else next[filmId] = value;
      return next;
    });
    setError('');
    try {
      const res =
        value == null
          ? await fetch(`/api/ratings?film_id=${encodeURIComponent(filmId)}`, { method: 'DELETE' })
          : await fetch('/api/ratings', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ film_id: filmId, rating: value }),
            });
      if (!res.ok) throw new Error('save');
    } catch {
      setError('הדירוג לא נשמר');
    }
  }

  async function importUsername() {
    const name = username.trim();
    if (!name) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/import/letterboxd', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: name }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error === 'No such username' ? 'שם המשתמש לא נמצא' : 'הטעינה נכשלה');
        return;
      }
      setRatings((prev) => {
        const next = { ...prev };
        for (const r of data.ratings || []) next[r.film_id] = r.rating;
        return next;
      });
      setUnmatched(data.unmatched || 0);
      setScreen('films');
    } catch {
      setError('הטעינה נכשלה');
    } finally {
      setBusy(false);
    }
  }

  async function importCsv(file) {
    const text = await file.text();
    const rows = parseCsv(text);
    const seen = new Set();
    const payload = [];
    let miss = 0;
    const next = { ...ratings };
    for (const row of rows) {
      const film = findFilm(row.name, row.year);
      if (!film) {
        miss += 1;
        continue;
      }
      if (seen.has(film.id)) continue;
      seen.add(film.id);
      if (row.rating != null) {
        payload.push({ film_id: film.id, rating: row.rating });
        next[film.id] = row.rating;
      }
    }
    if (!payload.length) {
      setError('לא נמצאו סרטים במאגר');
      return;
    }
    setRatings(next);
    setUnmatched(miss);
    setError('');
    setScreen('films');
    try {
      await fetch('/api/ratings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: payload }),
      });
    } catch {
      setError('הדירוגים לא נשמרו');
    }
  }

  const rateCandidates = useMemo(
    () => RATE_TITLES.map((t) => findFilm(t)).filter(Boolean).slice(0, 8),
    [byName]
  );
  const pickedCount = rateCandidates.filter((f) => ratings[f.id] != null).length;

  if (!ready) return <div className="cd-app" />;

  return (
    <div className="cd-app">
      <div className="cd-top">
        <div className="cd-brand">
          <b>Cinema DNA</b>
          <span className="cd-num">02</span>
        </div>
        {user ? (
          <button
            type="button"
            className="cd-link"
            onClick={() => {
              writeMeCookie(null);
              window.location.href = '/api/auth/logout';
            }}
          >
            יציאה
          </button>
        ) : (
          <span className="cd-demo">DEMO</span>
        )}
      </div>

      {screen === 'signin' && (
        <div className="cd-welcome">
          <div className="cd-lbl">אזור אישי</div>
          <h1>הסרטים שלך, במקום אחד</h1>
          <a className="cd-btn" href="/api/auth/google/start">
            <svg className="cd-g" viewBox="0 0 48 48" aria-hidden="true">
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
              <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
            </svg>
            כניסה עם Google
          </a>
          {authError && <div className="cd-err">ההתחברות לא הושלמה</div>}
        </div>
      )}

      {screen === 'import' && (
        <div className="cd-page">
          <button type="button" className="cd-back" onClick={() => setScreen('films')}>
            הסרטים שלי
          </button>
          <div className="cd-lbl">ייבוא</div>
          <h2>היומן שלך</h2>

          <div className="cd-tabs">
            <button type="button" className="cd-tab on" onClick={() => {}}>
              Letterboxd
            </button>
            <button type="button" className="cd-tab" onClick={() => setScreen('rate')}>
              בלי Letterboxd
            </button>
          </div>

          <input
            className="cd-input"
            placeholder="שם משתמש ב-Letterboxd"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          <button type="button" className="cd-btn" disabled={busy} onClick={importUsername}>
            {busy ? 'טוען' : 'טען מ-Letterboxd'}
          </button>

          <div className="cd-or">או</div>

          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files && e.target.files[0];
              if (f) importCsv(f);
            }}
          />
          <button type="button" className="cd-btn ghost" onClick={() => fileRef.current && fileRef.current.click()}>
            העלאת קובץ CSV
          </button>

          {error && <div className="cd-err">{error}</div>}
        </div>
      )}

      {screen === 'rate' && (
        <div className="cd-page">
          <button type="button" className="cd-back" onClick={() => setScreen('import')}>
            חזרה
          </button>
          <div className="cd-lbl">דירוג</div>
          <h2>דרג 5 סרטים</h2>
          <div className="cd-count ltr">{pickedCount} / 5</div>
          <div className="cd-rate-list">
            {rateCandidates.map((f) => (
              <div className="cd-rate-row" key={f.id}>
                <img src={poster(f.p)} alt="" />
                <div className="cd-rate-info">
                  <div className="cd-ht">{f.h}</div>
                  <div className="cd-meta">{f.y}</div>
                  <Stars
                    value={ratings[f.id]}
                    onPick={(v) => saveRating(f.id, v)}
                    onClear={() => saveRating(f.id, null)}
                  />
                </div>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="cd-btn"
            disabled={pickedCount < 5}
            onClick={() => setScreen('films')}
          >
            בנה פרופיל טעם
          </button>
        </div>
      )}

      {screen === 'films' && (
        <div className="cd-page">
          <div className="cd-head-row">
            <h2>הסרטים שלי</h2>
            <span className="cd-lbl">{items.length}</span>
          </div>
          <div className="cd-stats">
            <div className="cd-stat">
              <div className="cd-n">{items.length}</div>
              <div className="cd-t">במאגר</div>
            </div>
            <div className="cd-stat">
              <div className="cd-n">{ratedCount}</div>
              <div className="cd-t">דורגו</div>
            </div>
            <div className="cd-stat">
              <div className="cd-n">{unmatched}</div>
              <div className="cd-t">לא נמצאו</div>
            </div>
          </div>

          <div className="cd-tabs">
            <button type="button" className={'cd-tab' + (tab === 'all' ? ' on' : '')} onClick={() => setTab('all')}>
              הכל
            </button>
            <button type="button" className={'cd-tab' + (tab === 'rated' ? ' on' : '')} onClick={() => setTab('rated')}>
              דורגו
            </button>
          </div>

          <div className="cd-list">
            {sortedFilms.map(({ film, rating }) => (
              <button
                type="button"
                className="cd-row"
                key={film.id}
                onClick={() => {
                  setSelected(film.id);
                  setScreen('match');
                }}
              >
                <img src={poster(film.p)} alt="" />
                <div className="cd-row-info">
                  <div className="cd-ht">{film.h}</div>
                  <div className="cd-meta">{film.y}</div>
                  {rating != null && <Stars value={rating} />}
                </div>
                {profile && <div className="cd-pct">{matchPct(film, profile)}%</div>}
              </button>
            ))}
          </div>

          {!items.length && <div className="cd-empty">אין סרטים</div>}

          <button type="button" className="cd-btn ghost" onClick={() => setScreen('import')}>
            ייבוא נוסף
          </button>
        </div>
      )}

      {screen === 'match' && current && profile && (
        <div className="cd-page">
          <button type="button" className="cd-back" onClick={() => setScreen('films')}>
            הסרטים שלי
          </button>
          <div className="cd-film-head">
            <img src={poster(current.p)} alt="" />
            <div>
              <h3>{current.h}</h3>
              <div className="cd-meta ltr">{current.e}</div>
              <div className="cd-meta">
                {current.d} · {current.y}
              </div>
            </div>
          </div>

          <div className="cd-match">
            <div>
              <div className="cd-lbl">התאמה לטעם שלך</div>
              <div className="cd-big">
                {matchPct(current, profile)}
                <span>%</span>
              </div>
            </div>
            <div className="cd-legend">
              <span>
                <i className="cd-sw" />
                הסרט
              </span>
              <span>
                <i className="cd-sw r" />
                אתה
              </span>
            </div>
          </div>

          <div className="cd-axes">
            {LABELS.map((label, k) => (
              <div className="cd-axis" key={label}>
                <div className="cd-axis-top">
                  <span className="cd-axis-name">{label}</span>
                  <span className="cd-axis-vals ltr">
                    {current.a[k].toFixed(1)} / <b>{profile[k].toFixed(1)}</b>
                  </span>
                </div>
                <div className="cd-track">
                  <div className="cd-fill" style={{ width: `${current.a[k] * 10}%` }} />
                  <div className="cd-you" style={{ right: `${profile[k] * 10}%` }} />
                </div>
              </div>
            ))}
          </div>

          <div className="cd-line">
            הכי קרוב אליך: {LABELS[closestAxes(current, profile).near]} · הכי רחוק: {LABELS[closestAxes(current, profile).far]}
          </div>

          <div className="cd-lbl" style={{ marginTop: 18 }}>
            דומים שהתאימו לך יותר
          </div>
          <div className="cd-similar">
            {items
              .filter((x) => x.film.id !== current.id)
              .sort((a, b) => matchPct(b.film, profile) - matchPct(a.film, profile))
              .slice(0, 3)
              .map(({ film }) => (
                <button
                  type="button"
                  className="cd-srow"
                  key={film.id}
                  onClick={() => setSelected(film.id)}
                >
                  <img src={poster(film.p)} alt="" />
                  <div className="cd-row-info">
                    <div className="cd-ht">{film.h}</div>
                    <div className="cd-meta">{film.y}</div>
                  </div>
                  <div className="cd-pct">{matchPct(film, profile)}%</div>
                </button>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
