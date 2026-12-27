import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { resolveAssetUrl } from '../engine';
import {
  TMDB_POSTER_BASE,
  TMDB_POSTER_THUMB,
  fetchFilmDetails,
  findCorpusMovie,
  searchFilms,
  sendFilmRequest,
} from '../filmRequest';

const MAX_NOTE = 300;
const TITLE_REQUEST = 'בקשת סרט';
const TITLE_IN_CORPUS = 'הסרט כבר במאגר';

const Overlay = ({ children, onClose, align = 'center' }) => (
  <div
    className={`fixed inset-0 z-[70] flex justify-center bg-black/40 backdrop-blur-xs p-0 md:p-6 ${
      align === 'bottom' ? 'items-end md:items-center' : 'items-center'
    }`}
    dir="rtl"
    onMouseDown={(e) => {
      if (e.target === e.currentTarget) onClose();
    }}
  >
    {children}
  </div>
);

const FilmBlock = ({ film, inCorpus, onOpen }) => {
  const poster = film.poster || '';
  return (
    <div className="flex gap-4 items-start">
      {poster ? (
        <img
          src={poster}
          alt=""
          className="w-[96px] h-[144px] object-cover border border-[#DCD7CE] shrink-0"
        />
      ) : (
        <div className="w-[96px] h-[144px] border border-[#DCD7CE] shrink-0" />
      )}
      <div className="flex-1 min-w-0">
        <div className="text-lg md:text-xl font-semibold leading-tight text-[#141614]">
          {film.title_h}
        </div>
        {film.title_e && (
          <div className="font-mono-tech text-[11px] text-[#52574F] uppercase tracking-wider mt-1" dir="ltr" style={{ textAlign: 'right' }}>
            {film.title_e}
          </div>
        )}
        <div className="text-[11px] text-[#52574F] mt-2.5">
          {[film.year, film.director].filter(Boolean).join(' · ')}
        </div>
        <span
          className={`inline-block font-mono-tech text-[9px] tracking-[0.12em] uppercase border px-1.5 py-0.5 mt-2.5 ${
            inCorpus ? 'border-[#C5A059] text-[#8a6f34]' : 'border-[#B2ACA0] text-[#52574F]'
          }`}
          dir="ltr"
        >
          {inCorpus ? 'IN CORPUS' : 'NOT IN CORPUS'}
        </span>
        <div className="font-mono-tech text-[10px] text-[#858A81] mt-2.5 tracking-wider" dir="ltr" style={{ textAlign: 'right' }}>
          {inCorpus ? 'SCORED · 12 AXES' : film.tmdb_id ? `TMDB ${film.tmdb_id}` : ''}
        </div>
      </div>
      {onOpen && (
        <button
          type="button"
          onClick={onOpen}
          className="font-mono-tech text-[10px] tracking-wider text-[#52574F] border-b border-[#DCD7CE] hover:text-[#141614] whitespace-nowrap cursor-pointer shrink-0"
        >
          שנה סרט
        </button>
      )}
    </div>
  );
};

export function InCorpusModal({ movie, onClose, onOpenMovie }) {
  if (!movie) return null;
  const film = {
    title_h: movie.display_h || movie.h_title,
    title_e: movie.display_e || movie.e_title,
    year: movie.year,
    director: movie.display_dir || movie.director_h,
    poster: resolveAssetUrl(movie.local_poster),
  };
  return (
    <Overlay onClose={onClose}>
      <div className="bg-[#F7F5F0] border border-[#DCD7CE] shadow-2xl w-full max-w-[460px] max-h-[92vh] flex flex-col border-t md:border">
        <div className="flex items-start justify-between px-5 py-4 border-b border-[#DCD7CE]">
          <div className="text-sm font-semibold text-[#141614]">{TITLE_IN_CORPUS}</div>
          <button type="button" onClick={onClose} aria-label="סגור" className="text-[#858A81] hover:text-[#141614] p-0.5 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="px-5 py-5">
          <FilmBlock film={film} inCorpus />
        </div>
        <div className="border-t border-[#DCD7CE] px-5 py-3.5 flex justify-end">
          <button
            type="button"
            onClick={() => onOpenMovie(movie)}
            className="text-xs font-medium border border-[#141614] bg-[#141614] text-[#F7F5F0] px-4 py-1.5 cursor-pointer hover:bg-[#52574F] transition-colors"
          >
            פתח את הסרט
          </button>
        </div>
      </div>
    </Overlay>
  );
}

function FilmRequestModal({ isOpen, onClose, initialFilm = null, initialQuery = '', allMovies = [], onOpenCorpus }) {
  const [view, setView] = useState(initialFilm ? 'request' : 'pick');
  const [film, setFilm] = useState(initialFilm || null);
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [note, setNote] = useState('');
  const [status, setStatus] = useState('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const [ticket, setTicket] = useState(null);
  const [hp, setHp] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    setView(initialFilm ? 'request' : 'pick');
    setFilm(initialFilm || null);
    setQuery(initialQuery || '');
    setResults([]);
    setNote('');
    setStatus('idle');
    setErrorMsg('');
    setTicket(null);
    setHp('');
  }, [isOpen, initialFilm, initialQuery]);

  // Film details (director, runtime) for a film picked in the header dropdown.
  useEffect(() => {
    if (!isOpen) return undefined;
    if (!film || !film.tmdb_id || film.director) return undefined;
    let alive = true;
    fetchFilmDetails(film.tmdb_id)
      .then((details) => {
        if (!alive || !details) return;
        setFilm((prev) =>
          prev && prev.tmdb_id === details.tmdb_id
            ? { ...prev, ...details, title: prev.title || details.title }
            : prev
        );
      })
      .catch(() => {
        /* director stays empty */
      });
    return () => {
      alive = false;
    };
  }, [isOpen, film?.tmdb_id, film?.director]);

  // Search inside the modal (pick view).
  useEffect(() => {
    if (!isOpen || view !== 'pick') return undefined;
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return undefined;
    }
    let alive = true;
    setSearching(true);
    const timer = setTimeout(() => {
      searchFilms(q)
        .then((rows) => {
          if (alive) setResults(rows);
        })
        .catch(() => {
          if (alive) setResults([]);
        })
        .finally(() => {
          if (alive) setSearching(false);
        });
    }, 350);
    return () => {
      alive = false;
      clearTimeout(timer);
      setSearching(false);
    };
  }, [isOpen, view, query]);

  if (!isOpen) return null;

  const pickResult = (result) => {
    const match = findCorpusMovie(allMovies, result);
    if (match) {
      onClose();
      onOpenCorpus(match);
      return;
    }
    setFilm(result);
    setView('request');
  };

  const submit = async () => {
    if (!film || status === 'sending') return;
    setStatus('sending');
    setErrorMsg('');
    try {
      const data = await sendFilmRequest({
        tmdb_id: film.tmdb_id || null,
        title_he: film.title || '',
        title_en: film.original_title || film.title || '',
        year: film.year || null,
        poster_path: film.poster_path || '',
        director: film.director || '',
        note: note.trim(),
        website: hp,
      });
      setTicket({ id: data.id, count: data.request_count || 1 });
      setStatus('done');
      setView('sent');
    } catch (err) {
      setErrorMsg(
        err.status === 429 ? 'נשלחו יותר מדי בקשות. נסה שוב מאוחר יותר.' : 'השליחה נכשלה. נסה שוב.'
      );
      setStatus('error');
    }
  };

  const filmForBlock = film
    ? {
        title_h: film.title || '',
        title_e: film.original_title || '',
        year: film.year,
        director: film.director || '',
        poster: film.poster || (film.poster_path ? `${TMDB_POSTER_BASE}${film.poster_path}` : ''),
        tmdb_id: film.tmdb_id,
      }
    : null;

  return (
    <Overlay onClose={onClose} align="bottom">
      <div className={`bg-[#F7F5F0] border border-[#DCD7CE] shadow-2xl w-full max-h-[92vh] flex flex-col border-t md:border ${view === 'sent' ? 'max-w-[460px]' : 'max-w-[460px] md:max-w-[560px]'}`}>
        <div className="flex items-start justify-between px-5 py-4 border-b border-[#DCD7CE]">
          <div className="text-sm font-semibold text-[#141614]">{TITLE_REQUEST}</div>
          <button type="button" onClick={onClose} aria-label="סגור" className="text-[#858A81] hover:text-[#141614] p-0.5 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {view === 'sent' ? (
          <div className="px-5 py-8 text-center">
            <div className="text-sm font-semibold text-[#141614]">תודה, הבקשה נשלחה.</div>
            <div className="inline-block mt-5 border border-[#DCD7CE] bg-[#EFECE4] px-4 py-2.5 font-mono-tech text-[10px] tracking-[0.16em] text-[#52574F] uppercase" dir="ltr">
              REQUEST {String(ticket?.id ?? 0).padStart(4, '0')} · PENDING
            </div>
            <div className="text-[11px] text-[#52574F] mt-4">
              {ticket?.count > 1 ? `התבקש ${ticket.count} פעמים` : 'התבקש פעם אחת'}
            </div>
          </div>
        ) : view === 'pick' ? (
          <div className="px-5 py-5 overflow-y-auto">
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="חיפוש סרט"
              autoFocus
              className="w-full h-[34px] bg-transparent border border-[#DCD7CE] focus:border-[#141614] rounded-none px-2.5 text-right text-xs font-medium text-[#141614] placeholder-[#858A81] focus:outline-none transition-colors"
            />
            {results.length > 0 && (
              <div className="mt-3 border border-[#DCD7CE]">
                {results.map((r) => (
                  <button
                    key={r.tmdb_id}
                    type="button"
                    onClick={() => pickResult(r)}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 text-right border-b border-[#DCD7CE]/60 last:border-b-0 hover:bg-[#EFECE4] cursor-pointer transition-colors"
                  >
                    {r.poster_path ? (
                      <img src={`${TMDB_POSTER_THUMB}${r.poster_path}`} alt="" className="w-[26px] h-[39px] object-cover border border-[#DCD7CE] shrink-0" />
                    ) : (
                      <div className="w-[26px] h-[39px] border border-[#DCD7CE] shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-semibold text-[#141614] truncate">{r.title}</div>
                      <div className="font-mono-tech text-[10px] text-[#52574F] uppercase tracking-wide truncate" dir="ltr" style={{ textAlign: 'right' }}>
                        {r.original_title}
                        {r.year ? ` · ${r.year}` : ''}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="px-5 py-5 overflow-y-auto">
              {filmForBlock && (
                <div className="pb-4 border-b border-[#DCD7CE]">
                  <FilmBlock film={filmForBlock} onOpen={() => setView('pick')} />
                </div>
              )}
              <div className="text-[11px] text-[#52574F] mt-5 mb-1.5">למה הסרט הזה? (לא חובה)</div>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value.slice(0, MAX_NOTE))}
                rows={3}
                className="w-full text-xs border border-[#DCD7CE] bg-white/60 p-2.5 focus:outline-none focus:border-[#141614] resize-none"
              />
              <div className="font-mono-tech text-[9px] text-[#858A81] mt-1" dir="ltr" style={{ textAlign: 'right' }}>
                {note.length} / {MAX_NOTE}
              </div>
              {status === 'error' && <p className="text-xs text-[#D93829] mt-2">{errorMsg}</p>}
              {/* honeypot */}
              <input
                type="text"
                name="website"
                value={hp}
                onChange={(e) => setHp(e.target.value)}
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, opacity: 0 }}
              />
            </div>
            <div className="border-t border-[#DCD7CE] px-5 py-3.5 flex justify-end">
              <button
                type="button"
                onClick={submit}
                disabled={!film || status === 'sending'}
                className={`text-xs font-medium px-4 py-1.5 border transition-colors ${
                  film && status !== 'sending'
                    ? 'border-[#141614] bg-[#141614] text-[#F7F5F0] cursor-pointer hover:bg-[#52574F]'
                    : 'border-[#DCD7CE] text-[#858A81] cursor-not-allowed'
                }`}
              >
                שלח בקשה
              </button>
            </div>
          </>
        )}

        {view === 'sent' && (
          <div className="border-t border-[#DCD7CE] px-5 py-3.5 flex justify-center">
            <button
              type="button"
              onClick={onClose}
              className="text-xs font-medium border border-[#141614] bg-[#141614] text-[#F7F5F0] px-6 py-1.5 cursor-pointer hover:bg-[#52574F] transition-colors"
            >
              סגור
            </button>
          </div>
        )}
      </div>
    </Overlay>
  );
}

export default FilmRequestModal;
