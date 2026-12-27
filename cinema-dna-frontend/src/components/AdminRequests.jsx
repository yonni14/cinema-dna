import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { TMDB_POSTER_THUMB } from '../filmRequest';

const ENDPOINT = '/api/film-admin';

const STATUS_LABEL = {
  pending: 'ממתין לאישור',
  approved: 'אושר',
  rejected: 'נדחה',
};

const TABS = [
  { id: 'all', label: 'הכל' },
  { id: 'pending', label: 'ממתין לאישור' },
  { id: 'approved', label: 'אושר' },
  { id: 'rejected', label: 'נדחה' },
];

function fmtWhen(value) {
  if (!value) return '';
  const iso = String(value).replace(' ', 'T') + 'Z';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('he-IL', {
    timeZone: 'Asia/Jerusalem',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value || '';
  return `${get('day')}.${get('month')} ${get('hour')}:${get('minute')}`;
}

export default function AdminRequests({ filmsCount = 0 }) {
  const [authed, setAuthed] = useState(null);
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [requests, setRequests] = useState([]);
  const [stats, setStats] = useState({ pending: 0, approved: 0, rejected: 0, total: 0, requests: 0 });
  const [tab, setTab] = useState('all');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(ENDPOINT, { headers: { Accept: 'application/json' } });
      if (res.status === 401) {
        setAuthed(false);
        return;
      }
      const data = await res.json();
      setAuthed(!!data.authed);
      setRequests(Array.isArray(data.requests) ? data.requests : []);
      if (data.stats) setStats(data.stats);
    } catch {
      setAuthed(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const login = async (e) => {
    e.preventDefault();
    if (!password) return;
    setLoginError('');
    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'login', password }),
      });
      if (!res.ok) {
        setLoginError('סיסמה שגויה');
        return;
      }
      setPassword('');
      await load();
    } catch {
      setLoginError('סיסמה שגויה');
    }
  };

  const act = async (action, id) => {
    setBusy(true);
    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, id }),
      });
      if (res.ok) await load();
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'logout' }),
    });
    setAuthed(false);
    setRequests([]);
  };

  const visible = useMemo(
    () => (tab === 'all' ? requests : requests.filter((r) => r.status === tab)),
    [requests, tab]
  );

  const countOf = (id) => (id === 'all' ? stats.total : stats[id] || 0);

  if (authed === null) {
    return <div className="min-h-screen bg-[#F7F5F0]" />;
  }

  if (authed === false) {
    return (
      <div className="min-h-screen bg-[#F7F5F0] text-[#141614] flex items-center justify-center px-6">
        <form onSubmit={login} className="w-full max-w-[360px]">
          <div className="text-[10px] font-mono-tech tracking-[0.16em] text-[#858A81] uppercase mb-1.5">
            FILM REQUESTS
          </div>
          <h1 className="text-2xl font-semibold tracking-tight mb-6">בקשות להוספת סרטים</h1>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoFocus
            className="w-full h-[36px] bg-transparent border border-[#DCD7CE] focus:border-[#141614] rounded-none px-3 text-xs text-[#141614] focus:outline-none transition-colors"
            dir="ltr"
          />
          {loginError && <p className="text-xs text-[#D93829] mt-2">{loginError}</p>}
          <button
            type="submit"
            className="mt-4 w-full text-xs font-medium border border-[#141614] bg-[#141614] text-[#F7F5F0] px-4 py-2 cursor-pointer hover:bg-[#52574F] transition-colors"
          >
            כניסה
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F5F0] text-[#141614]">
      <div className="border-b border-[#DCD7CE] px-6 md:px-10 py-3 flex items-center justify-between gap-4">
        <div className="flex items-baseline gap-6">
          <div className="flex items-baseline gap-2">
            <span className="font-mono-tech text-[10px] text-[#858A81]">01</span>
            <span className="text-sm font-bold tracking-tight">Cinema DNA</span>
          </div>
          <div className="font-mono-tech text-[10px] tracking-[0.14em] uppercase flex items-center gap-2" dir="ltr">
            <span className="text-[#858A81]">ADMIN</span>
            <span className="text-[#858A81]">/</span>
            <span className="font-semibold">FILM REQUESTS</span>
          </div>
        </div>
        <div className="font-mono-tech text-[10px] tracking-[0.12em] uppercase flex items-center gap-3.5" dir="ltr">
          <span className="text-[#141614]">{filmsCount.toLocaleString()} FILMS</span>
          <span className="text-[#DCD7CE]">|</span>
          <button
            type="button"
            onClick={logout}
            className="border-b border-[#DCD7CE] hover:text-[#52574F] cursor-pointer"
          >
            [ LOGOUT ]
          </button>
        </div>
      </div>

      <div className="max-w-[1040px] mx-auto px-6 md:px-10 pt-7 pb-10">
        <div className="flex items-end justify-between gap-8 pb-4 border-b border-[#DCD7CE]">
          <div>
            <div className="font-mono-tech text-[10px] tracking-[0.16em] text-[#858A81] uppercase" dir="ltr" style={{ textAlign: 'right' }}>
              FILM REQUESTS
            </div>
            <h1 className="text-2xl md:text-[26px] font-semibold tracking-tight mt-1.5">בקשות להוספת סרטים</h1>
          </div>
          <div className="flex gap-5 md:gap-7 font-mono-tech" dir="ltr">
            {[
              ['PENDING', stats.pending],
              ['APPROVED', stats.approved],
              ['REJECTED', stats.rejected],
              ['TOTAL', stats.total],
            ].map(([k, v]) => (
              <div key={k} className="text-left">
                <div className="text-lg md:text-xl font-semibold leading-none">{v}</div>
                <div className="text-[9px] tracking-[0.14em] text-[#858A81] uppercase mt-1">{k}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-4 border border-[#DCD7CE] bg-white/60 px-3.5 py-2.5 flex items-center justify-between gap-4">
          <span className="text-[11px] text-[#52574F]">
            <b className="font-semibold text-[#141614]">{stats.approved}</b>{' '}
            {stats.approved === 1 ? 'ממתין לניקוד' : 'ממתינים לניקוד'}
          </span>
        </div>

        <div className="flex gap-5 md:gap-6 mt-6 border-b border-[#DCD7CE]">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`pb-2.5 text-xs border-b-2 -mb-px cursor-pointer transition-colors ${
                tab === t.id
                  ? 'font-semibold text-[#141614] border-[#141614]'
                  : 'text-[#858A81] border-transparent hover:text-[#52574F]'
              }`}
            >
              {t.label}
              <span className="font-mono-tech text-[10px] text-[#858A81] mr-1.5">{countOf(t.id)}</span>
            </button>
          ))}
        </div>

        <div className="hidden md:grid grid-cols-[26px_44px_1fr_96px_128px_148px] gap-4 items-center pt-3.5 pb-2 font-mono-tech text-[9px] tracking-[0.14em] text-[#858A81] uppercase" dir="ltr">
          <span>#</span>
          <span />
          <span>FILM</span>
          <span>REQUESTS</span>
          <span>STATUS</span>
          <span>ACTION</span>
        </div>

        {visible.length === 0 && (
          <div className="py-10 text-center font-mono-tech text-[10px] tracking-[0.14em] text-[#858A81] uppercase" dir="ltr">
            0 REQUESTS
          </div>
        )}

        {visible.map((r, i) => (
          <div
            key={r.id}
            className="border-t border-[#DCD7CE]/80 py-3 md:py-2.5 flex flex-wrap md:grid md:grid-cols-[26px_44px_1fr_96px_128px_148px] gap-3 md:gap-4 items-center hover:bg-white/50"
          >
            <div className="font-mono-tech text-[10px] text-[#858A81] w-6">{String(i + 1).padStart(2, '0')}</div>
            {r.poster_path ? (
              <img
                src={`${TMDB_POSTER_THUMB}${r.poster_path}`}
                alt=""
                className="w-[44px] h-[66px] object-cover border border-[#DCD7CE]"
              />
            ) : (
              <div className="w-[44px] h-[66px] border border-[#DCD7CE]" />
            )}
            <div className="flex-1 min-w-0">
              <div className="text-[13px] font-semibold text-[#141614]">{r.title_he || r.title_en}</div>
              {r.title_en && (
                <div className="font-mono-tech text-[10px] text-[#52574F] uppercase tracking-wide mt-0.5" dir="ltr" style={{ textAlign: 'right' }}>
                  {r.title_en}
                </div>
              )}
              <div className="text-[10px] text-[#858A81] mt-0.5" dir="rtl">
                {[r.year, r.director].filter(Boolean).join(' · ')}
                {r.tmdb_id ? <span className="font-mono-tech"> · TMDB {r.tmdb_id}</span> : null}
                <span className="font-mono-tech"> · {fmtWhen(r.updated_at || r.created_at)}</span>
              </div>
              {r.note && (
                <div className="text-[11px] text-[#52574F] mt-1.5 pr-2 border-r-2 border-[#DCD7CE] leading-snug">
                  {r.note}
                </div>
              )}
            </div>
            <div className="font-mono-tech text-[13px] font-semibold" dir="ltr">
              ×{r.request_count}
              <span className="block text-[9px] tracking-[0.12em] text-[#858A81] font-normal mt-0.5 uppercase">
                REQUESTS
              </span>
            </div>
            <div className="text-[10px] tracking-wide">
              <span
                className={
                  r.status === 'pending'
                    ? 'text-[#141614]'
                    : r.status === 'approved'
                    ? 'text-[#8a6f34]'
                    : 'text-[#858A81] line-through'
                }
              >
                {STATUS_LABEL[r.status] || r.status}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {r.status === 'pending' && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => act('approve', r.id)}
                    className="text-[11px] font-medium border border-[#141614] bg-[#141614] text-[#F7F5F0] px-3 py-1 cursor-pointer hover:bg-[#52574F] transition-colors disabled:opacity-50"
                  >
                    אשר
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => act('reject', r.id)}
                    className="text-[11px] font-medium border border-[#DCD7CE] text-[#52574F] px-3 py-1 cursor-pointer hover:border-[#141614] hover:text-[#141614] transition-colors disabled:opacity-50"
                  >
                    דחה
                  </button>
                </>
              )}
              {r.status === 'approved' && (
                <span className="font-mono-tech text-[9px] tracking-[0.14em] text-[#8a6f34] uppercase" dir="ltr">
                  QUEUED
                </span>
              )}
              {r.status === 'rejected' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => act('restore', r.id)}
                  className="text-[11px] font-medium border border-[#DCD7CE] text-[#52574F] px-3 py-1 cursor-pointer hover:border-[#141614] hover:text-[#141614] transition-colors disabled:opacity-50"
                >
                  החזר לתור
                </button>
              )}
            </div>
          </div>
        ))}

        <div className="mt-6 pt-3 border-t border-[#DCD7CE] flex flex-wrap items-center justify-between gap-2 font-mono-tech text-[10px] tracking-[0.12em] text-[#858A81] uppercase" dir="ltr">
          <span>
            {stats.total} REQUESTS · {stats.pending} PENDING · {stats.approved} APPROVED · {stats.rejected} REJECTED
          </span>
        </div>
      </div>
    </div>
  );
}
