/**
 * שורות מצב רוח: סקשן בית של מסילות פוסטרים אופקיות, שורה לכל מצב רוח.
 *
 * כל מסילה מבקשת מהשרת עמוד אחד של הסרטים בשורה (מזהים וציוני דמיון בלבד),
 * ומבקשת את העמוד הבא כשהגולילה מגיעה לקצה — כמו הקטלוג, בלי מערכי ציונים.
 * השורה הראשונה נטענת מיד; שורה שמתחת לקיפול נטענת כשהיא מתקרבת למסך.
 *
 * RTL: המסילה מתחילה בקצה הימני וגוללת שמאלה, ולכן הסרט הראשון בשורה יושב
 * בימין. פס הגלילה מוסתר (index.css) והכרטיס האחרון נחתך בקצה כסימן גלילה.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { MOOD_ROW_NAMES, ROW_CHUNK, ROW_INITIAL } from '../moodPresets';
import { heCountry, heLanguage } from '../locale';

const titleOf = (movie) => movie.display_h || movie.h_title || '';
const englishOf = (movie) => movie.display_e || movie.e_title || '';

// כמה קרוב לקצה המסילה (בפיקסלים) צריך להגיע כדי לבקש את ההמשך.
const APPEND_THRESHOLD = 480;

function MoodRail({ movies, getImageUrl, onImgError, onSelect, railRef, onScroll }) {
  return (
    <div
      ref={railRef}
      onScroll={onScroll}
      className="mood-rail flex gap-3 sm:gap-4 overflow-x-auto overflow-y-hidden pt-4 md:pt-5"
    >
      {movies.map((movie) => (
        <article
          key={movie.id}
          onClick={() => onSelect(movie.id)}
          className="group cursor-pointer flex flex-col flex-none w-[112px] sm:w-[124px]"
        >
          <div className="relative aspect-[2/3] w-full border border-[#DCD7CE] group-hover:border-[#141614] overflow-hidden bg-[#EFECE4] transition-colors">
            <img
              src={getImageUrl(movie.local_poster)}
              alt={titleOf(movie)}
              className="w-full h-full object-cover"
              loading="lazy"
              onError={onImgError}
            />
          </div>

          <h4
            className="pt-2.5 text-[12.5px] sm:text-sm font-semibold text-[#141614] truncate leading-tight group-hover:underline"
            title={titleOf(movie)}
          >
            {titleOf(movie)}
          </h4>

          {englishOf(movie) && (
            <div
              className="movie-title-en font-mono-tech text-[9.5px] sm:text-[11px] text-[#52574F] uppercase truncate"
              dir="ltr"
            >
              {englishOf(movie)}
            </div>
          )}

          {movie.display_dir && (
            <div className="text-[10.5px] text-[#858A81] truncate pt-0.5" title={movie.display_dir}>
              {movie.display_dir}
            </div>
          )}

          <div className="font-mono-tech text-[9.5px] text-[#52574F] pt-0.5">
            {movie.year}
            {movie.languages && movie.languages.length > 0 && (
              <>
                <span className="text-[#B2ACA0]"> · </span>
                {heLanguage(movie.languages[0])}
              </>
            )}
          </div>

          {movie.countries && movie.countries.length > 0 && (
            <div className="text-[10px] text-[#52574F] leading-snug truncate">
              {[...new Set(movie.countries.map(heCountry))].join(' · ')}
            </div>
          )}
        </article>
      ))}
    </div>
  );
}

function MoodRow({ index, name, movieById, fetchRow, getImageUrl, onImgError, onSelect }) {
  const [entries, setEntries] = useState([]);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const railRef = useRef(null);
  const sectionRef = useRef(null);
  const startedRef = useRef(false);
  const loadingRef = useRef(false);
  const doneRef = useRef(false);
  const countRef = useRef(0);

  const load = useCallback(
    async (offset) => {
      if (loadingRef.current || doneRef.current) return;
      loadingRef.current = true;
      setLoading(true);
      try {
        const data = await fetchRow(index, offset, offset === 0 ? ROW_INITIAL : ROW_CHUNK);
        if (!data || !Array.isArray(data.items)) {
          setFailed(true);
          return;
        }
        const page = data.items
          .map(([id]) => movieById.get(id))
          .filter(Boolean);
        setEntries((prev) => (offset === 0 ? page : [...prev, ...page]));
        countRef.current = (offset === 0 ? 0 : countRef.current) + data.items.length;
        doneRef.current = !!data.done;
        setDone(!!data.done);
        setFailed(false);
      } catch {
        setFailed(true);
      } finally {
        loadingRef.current = false;
        setLoading(false);
      }
    },
    [fetchRow, index, movieById]
  );

  // השורה נטענת כשהקצה שלה מתקרב למסך — ולא כולן בבת אחת בטעינת העמוד.
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return undefined;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting) && !startedRef.current) {
          startedRef.current = true;
          load(0);
          io.disconnect();
        }
      },
      { rootMargin: '400px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [load]);

  const handleScroll = () => {
    const rail = railRef.current;
    if (!rail || doneRef.current || loadingRef.current) return;
    const travelled = Math.abs(rail.scrollLeft) + rail.clientWidth;
    if (travelled >= rail.scrollWidth - APPEND_THRESHOLD) {
      load(countRef.current);
    }
  };

  if (failed && entries.length === 0) return null;

  return (
    <section ref={sectionRef}>
      <div className="flex items-baseline pb-3 border-b border-[#DCD7CE]">
        <h2 className="text-base md:text-[20px] font-bold tracking-tight text-[#141614]">{name}</h2>
        {loading && (
          <span className="font-mono-tech text-[10px] tracking-widest text-[#858A81] uppercase pl-3 animate-pulse">
            LOADING
          </span>
        )}
      </div>

      <MoodRail
        movies={entries}
        getImageUrl={getImageUrl}
        onImgError={onImgError}
        onSelect={onSelect}
        railRef={railRef}
        onScroll={handleScroll}
      />
    </section>
  );
}

export default function MoodRows({ movieById, fetchRow, getImageUrl, onImgError, onSelect }) {
  if (!movieById || movieById.size === 0) return null;

  return (
    <div className="space-y-8 md:space-y-10">
      {MOOD_ROW_NAMES.map((name, index) => (
        <MoodRow
          key={name}
          index={index}
          name={name}
          movieById={movieById}
          fetchRow={fetchRow}
          getImageUrl={getImageUrl}
          onImgError={onImgError}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}
