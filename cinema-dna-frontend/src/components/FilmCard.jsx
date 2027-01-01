/**
 * כרטיס סרט אחד — אותה עיצוב בדיוק בקטלוג ובשורות המצב רוח.
 *
 * כל סוגי הכרטיסים באתר (קטלוג, שורות מצב רוח, דף במאי) מרנדרים את הרכיב הזה,
 * כדי שהטיפוגרפיה, היישור, הריווח וכללי החיתוך יהיו זהים בכל מקום. מה שמשתנה
 * בין המקומות הוא רק מה שמסביב: רוחב, מספר סידורי, אחוז דמיון וכפתור השוואה.
 *
 * מטא-דאטה בכרטיס: שנה, שפה, במאי. אין מדינות — הן מופיעות רק בכרטיס הסרט עצמו.
 */
import { heLanguage } from '../locale';

const titleOf = (movie) => movie.display_h || movie.h_title || '';
const englishOf = (movie) => movie.display_e || movie.e_title || '';
const directorOf = (movie) => movie.display_dir || movie.director_h || '';

export default function FilmCard({
  movie,
  indexLabel = null,
  showOscar = true,
  matchScore = null,
  isCompared = false,
  showCompare = false,
  onSelect,
  onMouseEnter,
  onMouseLeave,
  onCompare,
  getImageUrl,
  onImgError,
  className = '',
  placeholder = false,
}) {
  // שלד בגודל הסופי: השורה שומרת על הגובה שלה לפני שהנתונים והפוסטרים מגיעים,
  // כך שהגלילה לא קופצת כששורה נטענת.
  if (placeholder) {
    return (
      <article aria-hidden="true" className={`group flex flex-col ${className}`}>
        <div className="relative aspect-[2/3] w-full border border-[#DCD7CE] bg-[#EFECE4] animate-pulse" />
        <div className="pt-2.5 space-y-1 h-24">
          <div className="h-[10px] w-2/3 rounded-sm bg-[#E7E3DA] animate-pulse" />
          <div className="h-[16px] w-full rounded-sm bg-[#E7E3DA] animate-pulse" />
          <div className="h-[12px] w-4/5 rounded-sm bg-[#E7E3DA] animate-pulse" />
          <div className="h-[10px] w-1/2 rounded-sm bg-[#E7E3DA] animate-pulse" />
        </div>
      </article>
    );
  }
  return (
    <article
      onClick={onSelect}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className={`group cursor-pointer flex flex-col ${className}`}
    >
      <div
        className={`relative aspect-[2/3] w-full border overflow-hidden bg-[#EFECE4] transition-colors ${
          isCompared ? 'border-[#141614]' : 'border-[#DCD7CE] group-hover:border-[#141614]'
        }`}
      >
        <img
          src={getImageUrl(movie.local_poster)}
          alt={titleOf(movie)}
          className="w-full h-full object-cover"
          loading="lazy"
          onError={onImgError}
        />

        {/* קישור אמיתי לעמוד הסרט: גוגל צריך <a href>, וגם מקלדת ופתיחה בטאב חדש */}
        <a
          href={`/film/${movie.orig_id || movie.id}`}
          aria-label={titleOf(movie)}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            if (onSelect) onSelect(e);
          }}
          className="absolute inset-0 z-0"
        />

        {showCompare && onCompare && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onCompare();
            }}
            className="hidden lg:block absolute bottom-2 left-2 z-10 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity font-mono-tech text-[9px] tracking-wider bg-[#141614] text-[#F7F5F0] px-2 py-1 cursor-pointer"
          >
            COMPARE →
          </button>
        )}
      </div>

      <div className="pt-2.5 space-y-1">
        <div className="flex items-baseline justify-between font-mono-tech text-[10px] text-[#858A81]" dir="ltr">
          <span>{indexLabel}</span>
          {showOscar && (movie.oscar_wins ?? 0) > 0 && (
            <span className="text-[#C5A059] font-medium tracking-wider">
              ★ OSCAR ×{movie.oscar_wins}
            </span>
          )}
        </div>

        <h4
          className="text-sm font-semibold text-[#141614] truncate leading-tight group-hover:underline"
          title={titleOf(movie)}
        >
          {titleOf(movie)}
        </h4>

        {englishOf(movie) && (
          <div
            className="movie-title-en font-mono-tech text-[11px] text-[#52574F] uppercase truncate"
            dir="ltr"
          >
            {englishOf(movie)}
          </div>
        )}

        <div className="flex items-baseline justify-between text-[11px] text-[#858A81] pt-0.5">
          <span className="truncate">{directorOf(movie)}</span>
        </div>

        <div className="font-mono-tech text-[10px] text-[#52574F] pt-0.5">
          {movie.year}
          {movie.languages && movie.languages.length > 0 && (
            <>
              <span className="text-[#B2ACA0]"> · </span>
              {heLanguage(movie.languages[0])}
            </>
          )}
        </div>

        {matchScore !== null && matchScore > 0 && (
          <div className="pt-1.5 border-t border-[#DCD7CE]/60 flex items-baseline justify-between" dir="ltr">
            <span className="font-mono-tech text-sm font-bold text-[#141614]">{matchScore}%</span>
            <span className="font-mono-tech text-[9px] tracking-widest text-[#858A81]">SIMILARITY</span>
          </div>
        )}
      </div>
    </article>
  );
}
