/**
 * עמוד סרט לצפייה ולגוגל: HTML סטטי עם כותרת, תיאור, canonical וקישורים
 * אמיתיים (<a href>) לסרטים אחרים. גוגל קורא את זה בלי הרצת JS, וזה גם מה
 * שנותן לכל אחד מ-2,770 הסרטים כתובת משלו במאגר.
 */

const SITE = "https://cinema-dna.pages.dev";

export const esc = (s) =>
  String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const list = (v) => {
  if (Array.isArray(v)) return v.filter(Boolean).map(String);
  if (typeof v !== "string" || !v.trim()) return [];
  const t = v.trim();
  if (t.startsWith("[")) {
    try {
      const parsed = JSON.parse(t.replace(/'/g, '"'));
      if (Array.isArray(parsed)) return parsed.filter(Boolean).map(String);
    } catch {
      /* נשאר מחרוזת */
    }
  }
  return t.split(",").map((x) => x.trim()).filter(Boolean);
};

export const posterUrl = (p) => {
  if (!p) return "";
  const clean = String(p).replace(/^\/+/, "");
  return /^https?:\/\//i.test(clean) ? clean : `/${clean}`;
};

export function filmTitle(f) {
  return f.h_title || f.e_title || "סרט";
}

export function filmPath(f) {
  return `/film/${encodeURIComponent(String(f.id))}`;
}

export function description(f) {
  const bits = [];
  const t = filmTitle(f);
  const year = f.year ? ` (${f.year})` : "";
  const dir = f.director_h ? `, בימוי ${f.director_h}` : "";
  const genres = list(f.genres).slice(0, 3).join(", ");
  bits.push(`${t}${year}${dir}${genres ? ` — ${genres}` : ""}.`);
  const d = String(f.description || "").trim();
  if (d) bits.push(d.length > 160 ? `${d.slice(0, 157)}...` : d);
  bits.push("סרט בתוך מאגר Cinema DNA — מיפוי לפי צירים קולנועיים.");
  return bits.join(" ");
}

export function related(films, film, limit = 12) {
  const others = films.filter((x) => String(x.id) !== String(film.id));
  const sameDirector = others.filter(
    (x) => film.director_h && x.director_h && x.director_h === film.director_h
  );
  const genres = new Set(list(film.genres));
  const sameGenre = others.filter(
    (x) => !sameDirector.includes(x) && list(x.genres).some((g) => genres.has(g))
  );
  const rest = others.filter((x) => !sameDirector.includes(x) && !sameGenre.includes(x));
  return [...sameDirector, ...sameGenre, ...rest].slice(0, limit);
}

export function renderFilm(film, films) {
  const t = filmTitle(film);
  const title = `${t}${film.year ? ` (${film.year})` : ""} — Cinema DNA`;
  const desc = description(film);
  const canonical = `${SITE}${filmPath(film)}`;
  const poster = posterUrl(film.local_poster);
  const genres = list(film.genres);
  const themes = list(film.themes).slice(0, 6);
  const langs = list(film.languages);
  const countries = list(film.countries);
  const rel = related(films, film);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Movie",
    name: t,
    ...(film.e_title ? { alternateName: film.e_title } : {}),
    ...(film.year ? { datePublished: String(film.year) } : {}),
    ...(film.director_h ? { director: { "@type": "Person", name: film.director_h } } : {}),
    ...(genres.length ? { genre: genres } : {}),
    ...(poster ? { image: poster.startsWith("http") ? poster : `${SITE}${poster}` } : {}),
    ...(film.description ? { description: String(film.description).slice(0, 400) } : {}),
    ...(film.wiki_url ? { sameAs: film.wiki_url } : {}),
    url: canonical,
    inLanguage: "he",
  };

  const relHtml = rel
    .map(
      (r) =>
        `<li><a href="${esc(filmPath(r))}">${esc(filmTitle(r))}${r.year ? ` <span class="y">(${esc(r.year)})</span>` : ""}</a></li>`
    )
    .join("");

  return `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(canonical)}">
<meta name="robots" content="index, follow">
<meta property="og:type" content="video.movie">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(canonical)}">
${poster ? `<meta property="og:image" content="${esc(poster.startsWith("http") ? poster : SITE + poster)}">` : ""}
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
<style>
:root{--ink:#141614;--dim:#52574F;--paper:#F4F1EA;--line:#DCD7CE}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font-family:"Heebo","Segoe UI",system-ui,sans-serif;line-height:1.6}
a{color:var(--ink)}
header{border-bottom:1px solid var(--line);padding:18px 24px;display:flex;gap:24px;align-items:baseline}
header .brand{font-weight:700;letter-spacing:.06em;text-decoration:none}
header a{text-decoration:none;font-size:14px;color:var(--dim)}
header a:hover{color:var(--ink)}
main{max-width:920px;margin:0 auto;padding:40px 24px 80px}
.hero{display:flex;gap:28px;flex-wrap:wrap;align-items:flex-start}
.hero img{width:210px;border-radius:2px;display:block}
.hero .meta{flex:1;min-width:240px}
h1{font-size:30px;margin:0 0 6px;line-height:1.25}
.sub{color:var(--dim);font-size:15px;margin:0 0 18px}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 18px;padding:0;list-style:none}
.chips li{border:1px solid var(--line);border-radius:999px;padding:3px 10px;font-size:12px;color:var(--dim)}
p.desc{font-size:16px;margin:0 0 24px;max-width:70ch;text-align:start}
@media(max-width:520px){.hero img{width:150px}h1{font-size:24px}.hero{gap:18px}}
h2{font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:var(--dim);margin:36px 0 12px;font-weight:600}
ul.links{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:8px}
ul.links a{text-decoration:none;font-size:15px}
ul.links a:hover{text-decoration:underline}
.y{color:var(--dim);font-size:13px}
.cta{display:inline-block;margin-top:36px;border:1px solid var(--ink);padding:10px 20px;text-decoration:none;font-size:14px;letter-spacing:.06em}
footer{border-top:1px solid var(--line);padding:20px 24px;color:var(--dim);font-size:13px}
</style>
</head>
<body>
<header>
  <a class="brand" href="/">CINEMA DNA</a>
  <a href="/">הקטלוג</a>
  <a href="/theory">מאחורי הסינון</a>
</header>
<main>
  <div class="hero">
    ${poster ? `<img src="${esc(poster)}" alt="${esc(t)}" loading="lazy">` : ""}
    <div class="meta">
      <h1>${esc(t)}</h1>
      <p class="sub" dir="auto">${esc([film.year, film.director_h, film.e_title].filter(Boolean).join(" · "))}</p>
      ${genres.length ? `<ul class="chips">${genres.slice(0, 5).map((g) => `<li>${esc(g)}</li>`).join("")}</ul>` : ""}
      ${film.description ? `<p class="desc" dir="auto">${esc(film.description)}</p>` : ""}
      ${themes.length ? `<h2>נושאים</h2><ul class="chips">${themes.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
      ${langs.length || countries.length ? `<h2>שפה ומקור</h2><ul class="chips">${[...langs, ...countries].slice(0, 6).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
      ${film.wiki_url ? `<p class="sub"><a href="${esc(film.wiki_url)}" rel="nofollow noopener" target="_blank">ויקיפדיה</a></p>` : ""}
    </div>
  </div>
  ${rel.length ? `<h2>סרטים קרובים</h2><ul class="links">${relHtml}</ul>` : ""}
  <a class="cta" href="/">לקטלוג המלא — סינון לפי ה-DNA הקולנועי</a>
</main>
<footer>Cinema DNA — מאגר סרטים ממופה לפי צירים קולנועיים. ${esc(films.length)} סרטים.</footer>
</body>
</html>`;
}
