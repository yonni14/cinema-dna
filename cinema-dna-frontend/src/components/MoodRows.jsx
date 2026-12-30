/**
 * Mood rows: a home section of horizontal poster rails, one per mood.
 *
 * RTL: the rail starts at the right edge and scrolls leftwards, so the first
 * film of a row sits at the right. The scrollbar is hidden (the site never shows
 * a native one) and the last visible card is cut by the edge as the scroll cue.
 * Only the mood name, the poster cards and the site's own chrome appear here.
 */
const titleOf = (movie) => movie.display_h || movie.h_title || '';
const englishOf = (movie) => movie.display_e || movie.e_title || '';

export default function MoodRows({ rows, getImageUrl, onImgError, onSelect }) {
  if (!rows || rows.length === 0) return null;

  return (
    <div className="space-y-8 md:space-y-10">
      {rows.map((row) => (
        <section key={row.name}>
          <div className="flex items-baseline pb-3 border-b border-[#DCD7CE]">
            <h2 className="text-base md:text-[20px] font-bold tracking-tight text-[#141614]">
              {row.name}
            </h2>
          </div>

          <div className="mood-rail flex gap-3 sm:gap-4 overflow-x-auto overflow-y-hidden pt-4 md:pt-5">
            {row.films.map((movie) => (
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
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
