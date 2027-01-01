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
import FilmCard from './FilmCard';

// כמה קרוב לקצה המסילה (בפיקסלים) צריך להגיע כדי לבקש את ההמשך.
const APPEND_THRESHOLD = 480;

// מספר השלדים שממלאים שורה שעוד לא נטענה — מספיק כדי למלא את רוחב המסך.
const SKELETON_CARDS = 6;

function MoodRail({ movies, failed, getImageUrl, onImgError, onSelect, railRef, onScroll }) {
  // שורה שעוד אין לה כרטיסים (לפני שהנתונים הגיעו, או לפני שהקטלוג נטען) מציירת
  // שלדים בגודל הכרטיס הסופי. בלי זה השורה הייתה שטוחה ואז קופצת לגובה מלא.
  const items = movies.length
    ? movies.map((movie) => ({ movie }))
    : failed
      ? []
      : Array.from({ length: SKELETON_CARDS }, () => ({ movie: null }));
  return (
    <div
      ref={railRef}
      onScroll={onScroll}
      className="mood-rail flex gap-3 sm:gap-4 overflow-x-auto overflow-y-hidden pt-4 md:pt-5"
    >
      {items.map((item, i) =>
        item.movie ? (
          <FilmCard
            key={item.movie.id}
            movie={item.movie}
            className="flex-none w-[112px] sm:w-[124px]"
            showOscar={false}
            onSelect={() => onSelect(item.movie.id)}
            getImageUrl={getImageUrl}
            onImgError={onImgError}
          />
        ) : (
          <FilmCard
            key={`skeleton-${i}`}
            placeholder
            movie={{}}
            className="flex-none w-[112px] sm:w-[124px]"
          />
        )
      )}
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
        // שומרים מזהים בלבד; הכרטיסים נבנים מהקטלוג כשהוא מגיע, כך שהשורות
        // מתחילות להיטען במקביל לקטלוג ולא אחריו.
        const page = data.items.map(([id, sim]) => ({ id, sim }));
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
    [fetchRow, index]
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

  const cards = entries.map((e) => movieById.get(e.id)).filter(Boolean);

  return (
    <section ref={sectionRef}>
      <div className="flex items-baseline pb-3 border-b border-[#DCD7CE]">
        <h2 className="text-base md:text-[20px] font-bold tracking-tight text-[#141614]">{name}</h2>
        {loading && (
          <span className="font-mono-tech text-[10px] tracking-widest text-[#858A81] uppercase pl-3 animate-pulse">
            LOADING
          </span>
        )}
        {failed && !loading && (
          <span className="font-mono-tech text-[10px] tracking-widest text-[#8B3A2F] uppercase pl-3">
            שגיאה בטעינה
          </span>
        )}
      </div>

      <MoodRail
        movies={cards}
        failed={failed && !loading}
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
