import React, { lazy, Suspense, useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Settings, X, SlidersHorizontal, ArrowRight, ArrowLeft, ArrowUp, User } from 'lucide-react';
import Slider from 'rc-slider';
import 'rc-slider/assets/index.css';
import { processPublicFilms, buildSchemaFromMeta, getVectorKeys, DEFAULT_WEIGHTS, resolveAssetUrl } from './engine';
import { THEME_TRANSLATIONS } from './themes';
import MoodRows from './components/MoodRows';
import { MOOD_ROW_NAMES, ROW_INITIAL } from './moodPresets';
import FilmCard from './components/FilmCard';
import { getTurnstileToken } from './turnstile';
import { findCorpusMovie, searchFilms, TMDB_POSTER_THUMB } from './filmRequest';
import { useViewHistory } from './viewHistory';
import { heCountry, heLanguage } from './locale';

// ---- קוד שנטען רק כשצריך ----
// המודלים, עמוד התיאוריה ועמוד הניהול לא נמצאים בחבילה הראשונה: כל אחד
// נטען בבקשה נפרדת ברגע הפתיחה שלו. משאיר את הטעינה הראשונה קלה יותר.
const WeightsSettingsModal = lazy(() => import('./components/WeightsSettingsModal'));
const RatingSuggestionModal = lazy(() => import('./components/RatingSuggestionModal'));
const TheoryPage = lazy(() => import('./components/TheoryPage'));
const FilmRequestModal = lazy(() => import('./components/FilmRequestModal'));
const InCorpusModal = lazy(() =>
  import('./components/FilmRequestModal').then((m) => ({ default: m.InCorpusModal }))
);
const AdminRequests = lazy(() => import('./components/AdminRequests'));

// האזור האישי (כניסה, דירוג אישי, ייבוא מועדפים) מתארח באפליקציית user-area.
const ACCOUNT_URL = 'https://user-area.cinema-dna.pages.dev';

// ---- סשן API ----
// כל בקשה שנוגעת בציונים דורשת סשן (קוקי HttpOnly) שנוצר אחרי טרנסטיל
// בלתי-נראה. 403 עם challenge_required = סשן חסר או מכסה נגמרה: מבקשים טוקן
// חדש, פותחים סשן, ומנסים שוב — בלי שהמשתמש יראה משהו.
let sessionReady = false;
let sessionInflight = null;

async function ensureSession(force = false) {
  if (sessionReady && !force) return true;
  if (sessionInflight) return sessionInflight;
  sessionInflight = (async () => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const token = await getTurnstileToken();
        const res = await fetch('/api/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });
        if (res.ok) {
          sessionReady = true;
          return true;
        }
        if (res.status === 429) return false;
      } catch {
        /* ניסיון נוסף */
      }
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
    return false;
  })().finally(() => {
    sessionInflight = null;
  });
  return sessionInflight;
}

// קריאת API עם ניסיון חוזר קצר: isolate קר של Cloudflare עלול לדחות את הבקשה
// הראשונה, וניסיון שני (על isolate חם) מצליח.
const apiFetch = async (url, init, attempt = 0) => {
  try {
    const res = await fetch(url, init);
    if (res.ok || res.status === 429 || res.status === 404) return res;
    if (res.status === 403 && attempt < 2) {
      let payload = null;
      try {
        payload = await res.clone().json();
      } catch {
        payload = null;
      }
      const challenge = payload && (payload.error === 'challenge_required' || payload.error === 'session_required');
      if (challenge) {
        const ok = await ensureSession(true);
        if (ok) return apiFetch(url, init, attempt + 1);
        return res;
      }
      return res;
    }
    if (attempt >= 2) return res;
    throw new Error(`HTTP ${res.status}`);
  } catch (err) {
    if (attempt >= 2) throw err;
    await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
    return apiFetch(url, init, attempt + 1);
  }
};

// מסנני ה-DNA נשלחים לשרת רק כשיש בהם סינון אמיתי (טווח מלא = אין סינון)
const buildDnaFilterPayload = (filters, schemaList) => {
  const out = {};
  schemaList.forEach((axis) => {
    const range = filters[axis.key];
    if (!range) return;
    if (range[0] <= (axis.min ?? 1) && range[1] >= (axis.max ?? 10)) return;
    out[axis.key] = range;
  });
  return out;
};

// העשרת סרט מהמאגר לשדות התצוגה (כותרות, במאי ווקטור ה-DNA)
const enrichMovie = (movie) => ({
  ...movie,
  display_h: movie.h_title || movie.display_h,
  display_e: movie.e_title || movie.display_e,
  display_dir: movie.director_h || movie.display_dir,
  ...movie.dna,
});

// גלגלת שנים לגלילה חופשית (FROM / TO). שנת הבחירה יושבת בין שני הקווים במרכז.
const YEAR_ITEM_H = 26.4;

function YearWheel({ years, value, onChange }) {
  const ref = useRef(null);
  const timer = useRef(null);

  useEffect(() => {
    const onScroll = () => setShowBackToTop(window.scrollY > 700);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const i = years.indexOf(value);
    if (i < 0) return;
    const target = i * YEAR_ITEM_H;
    if (Math.abs(el.scrollTop - target) > 1) el.scrollTop = target;
  }, [value, years]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const handleScroll = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const el = ref.current;
      if (!el) return;
      const i = Math.min(Math.max(Math.round(el.scrollTop / YEAR_ITEM_H), 0), years.length - 1);
      const target = i * YEAR_ITEM_H;
      if (Math.abs(el.scrollTop - target) > 0.5) el.scrollTop = target;
      const y = years[i];
      if (y !== undefined && y !== value) onChange(y);
    }, 140);
  };

  return (
    <div className="year-wheel-wrap">
      <div className="year-wheel" ref={ref} onScroll={handleScroll}>
        <div style={{ height: 3 * YEAR_ITEM_H }} />
        {years.map((y) => (
          <div key={y} className={`year-wheel-item${y === value ? ' is-on' : ''}`}>
            {y}
          </div>
        ))}
        <div style={{ height: 3 * YEAR_ITEM_H }} />
      </div>
      <div className="year-wheel-band" />
    </div>
  );
}

// חלוקת 12 הצירים ל-3 קטגוריות
// כותרות לשינוי בקלות: אזור תגיות סינון התוכן לצפייה, וקטגוריה 02 (בסרגל הצד, בגרפים ובפירוט; כוללת בסרגל גם אלימות ומיניות)
const TRIGGER_FILTERS_HEADING = 'מסנני סף וצפייה';
const TONE_CATEGORY_HEADING = 'המבט, הטון והחוויה';

// הבהרות ניסוח: סליידרי אלימות/מיניות (קטגוריה 02) מתארים את הסרט כולו; התגיות הן שער לפי סצנת שיא
const WHOLE_FILM_NOTE = 'רמה כוללת של הסרט כולו, לא סצנה בודדת.';
const TRIGGER_FILTERS_NOTE = 'חוסם סרט עם סצנת שיא קיצונית אחת, גם אם הסרט כולו מתון.';
const SUGGEST_BUTTON_LABEL = 'להצעת שינוי הדירוג';
// הצעות שינוי דירוג יהפכו לזמינות רק למי שמחובר לאזור האישי. עד שזה עולה,
// הכפתור מוסתר כדי שלא ייווצרו הצעות אנונימיות (ההצעות הקיימות נשמרות כפי שהן).
const RATING_SUGGESTIONS_ENABLED = false;
const WHOLE_FILM_NOTE_KEYS = ['violence_level', 'sexuality_level'];

// כותרת פאנל פירוט ההשוואה (קבוע אחד, קל לשינוי)
// סימן פתיחה/סגירה אחיד בכל האפליקציה: v = סגור (לחיצה תפתח), ^ = פתוח (לחיצה תסגור)
const TOGGLE_CLOSED = 'v';
const TOGGLE_OPEN = '^';
// כפתור פתיחת 12 הצירים של הסרט במחשב
const AXES_BUTTON_SHOW = (n) => `פתח את ${n} הצירים של הסרט`;
const AXES_BUTTON_HIDE = (n) => `סגור את ${n} הצירים`;
const COMPARE_PANEL_TITLE = 'פירוט ההשוואה';
const COMPARE_ORIGIN_SUFFIX = '';
const COMPARE_FALLBACK_SUFFIX = ' (הדומה ביותר)';
const SIMILAR_HEADER_HINT = 'לחץ על סרט להשוואה';
// ניסוחי מחשב (כפתור COMPARE + ריחוף)

const CATEGORIES_CONFIG = [
  {
    id: 'form',
    index: '01',
    heTitle: 'הזירה והמבע הקולנועי',
    keys: ['chamber_intimacy', 'emotional_restraint', 'plot_vs_mood', 'raw_vs_stylized'],
  },
  {
    id: 'tone',
    index: '02',
    heTitle: TONE_CATEGORY_HEADING,
    keys: [
      'emotional_warmth',
      'psychological_depth',
      'irony_and_satire',
      'ambiguity_level',
      'grounded_vs_surreal',
      'emotional_heaviness',
      // צירים חדשים (מופיעים רק כשקיימים במאגר)
      'cognitive_effort',
      'closing_resonance',
    ],
  },
  {
    id: 'thresholds',
    index: '03',
    heTitle: 'מסנני סף וצפייה',
    keys: ['violence_level', 'sexuality_level'],
  },
];

// קבוצות הסליידרים בסרגל הצד: שני סליידרי האלימות והמיניות הועלו לרשימה הראשית
// (קבוצה 02) במקום קטגוריית סף נפרדת. CATEGORIES_CONFIG עצמה לא משתנה (גרפים, פירוט 12 צירים).
// SHOW_WHOLE_FILM_SLIDERS: המפרט v2.0 מבקש להסיר את שני הסליידרים האלה (ולהשאיר רק את בקרות הסף בנפרד).
// true = נשארים כפי שאושר קודם. false = מוסרים מהסרגל.
const SHOW_WHOLE_FILM_SLIDERS = true;
// גם בכרטיס הצירים של הסרט הנבחר: אלימות ומיניות בקבוצה 02 (אין קבוצה 03 נפרדת של צירים)
const TRIGGER_TAG_LABELS = {
  sexual_assault: 'תקיפה מינית',
  animal_harm: 'פגיעה בבעלי חיים',
  suicide: 'התאבדות',
};
const SIDEBAR_CATEGORIES = [
  CATEGORIES_CONFIG[0],
  { ...CATEGORIES_CONFIG[1], keys: [...CATEGORIES_CONFIG[1].keys, ...(SHOW_WHOLE_FILM_SLIDERS ? CATEGORIES_CONFIG[2].keys : [])] },
];

// בקרות סף לסינון לפי סצנת שיא (1-4): מקסימום מותר. 4 = הכל. מסדר המפרט: הכל, עד רמה 2, עד רמה 3
const PEAK_LEVEL_OPTIONS = [
  { value: 4, label: 'הכל' },
  { value: 2, label: 'עד רמה 2' },
  { value: 3, label: 'עד רמה 3' },
];
const SENSITIVITY_TOGGLE_LABEL = 'סינון רגישויות נוסף';
const SENSITIVITY_OPTIONS = [
  { key: 'noSexualAssault', trigger: 'sexual_assault', label: 'ללא תקיפה מינית' },
  { key: 'noAnimalHarm', trigger: 'animal_harm', label: 'ללא פגיעה בבעלי חיים' },
  { key: 'noSuicide', trigger: 'suicide', label: 'ללא התאבדות' },
];
const DEFAULT_CONTENT_FILTERS = {
  maxViolence: 4,
  maxSexual: 4,
  noSexualAssault: false,
  noAnimalHarm: false,
  noSuicide: false,
};

// דיאגרמה מעגלית שווייצרית (Circular Gauge)
const CircularGauge = ({
  value = 0,
  size = 96,
  strokeWidth = 2.5,
  label = '',
  color = '#141614',
  bgColor = '#DCD7CE',
}) => {
  const radius = (size - strokeWidth * 2) / 2;
  const circumference = radius * 2 * Math.PI;
  const strokeDashoffset = circumference - (Math.min(100, Math.max(0, value)) / 100) * circumference;

  return (
    <div className="flex flex-col items-center justify-center relative select-none" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="transform -rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={bgColor}
          strokeWidth={strokeWidth}
          fill="transparent"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={color}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          fill="transparent"
          className="transition-all duration-700 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-1">
        <span className="font-mono-tech font-bold text-base md:text-lg text-[#141614] leading-none">
          {value}%
        </span>
        {label && (
          <span className="font-mono-tech text-[8px] tracking-widest text-[#858A81] uppercase mt-1">
            {label}
          </span>
        )}
      </div>
    </div>
  );
};

// דיאגרמה מעגלית קטנה לכותרת של פאנל ההשוואה (מוצגת גם כשהפאנל סגור)
const MiniGauge = ({ value = 0, size = 44, strokeWidth = 2.5 }) => {
  const radius = (size - strokeWidth * 2) / 2;
  const circumference = radius * 2 * Math.PI;
  const clamped = Math.min(100, Math.max(0, value));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} dir="ltr">
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} stroke="#DCD7CE" strokeWidth={strokeWidth} fill="transparent" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="#141614"
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={circumference - (clamped / 100) * circumference}
          strokeLinecap="round"
          fill="transparent"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center font-mono-tech text-[10px] font-bold text-[#141614]">
        {Math.round(clamped)}%
      </span>
    </div>
  );
};

function App() {
  const [allMovies, setAllMovies] = useState([]);
  const [schema, setSchema] = useState([]);
  const [vectorKeys, setVectorKeys] = useState([]);
  const [selectedMovie, setSelectedMovie] = useState(null);
  const [isSuggestOpen, setIsSuggestOpen] = useState(false);
  const [pinnedComparisonMovie, setPinnedComparisonMovie] = useState(null);
  const [hoveredMovieId, setHoveredMovieId] = useState(null);
  // מחשב (lg ומעלה): כפתור COMPARE ותצוגת ריחוף. במובייל: השוואה אוטומטית לסרט שממנו הגעת
  const [isDesktop, setIsDesktop] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches
  );
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e) => setIsDesktop(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const [navigationHistory, setNavigationHistory] = useState([]);
  const [selectedDirector, setSelectedDirector] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);
  // בקשת הוספת סרט למאגר (חיפוש TMDB → בקשה → אישור בהמשך)
  const [tmdbResults, setTmdbResults] = useState([]);
  const [requestOpen, setRequestOpen] = useState(false);
  const [requestFilm, setRequestFilm] = useState(null);
  const [requestQuery, setRequestQuery] = useState('');
  const [corpusTarget, setCorpusTarget] = useState(null);
  const [displayLimit, setDisplayLimit] = useState(200);
  const [loading, setLoading] = useState(true);
  const [corpusMeta, setCorpusMeta] = useState(null);
  const [rank, setRank] = useState(null);
  const [rankLoading, setRankLoading] = useState(false);
  const [rankMore, setRankMore] = useState(false);
  const [compareData, setCompareData] = useState(null);
  const [directorAvg, setDirectorAvg] = useState(null);
  const rankSeqRef = useRef(0);
  const rankBodyRef = useRef(null);
  const compareCacheRef = useRef(new Map());
  const sentinelRef = useRef(null);
  const catalogSentinelRef = useRef(null);
  const movieIndexRef = useRef(new Map());
  const [numFilters, setNumFilters] = useState({});
  // סינון שפה ושנה: שפות נבחרות מתוך המאגר + טווח שנים (null = כל הטווח שקיים בנתונים)
  const [selectedLanguages, setSelectedLanguages] = useState([]);
  const [yearRange, setYearRange] = useState(null);
  const [showAllLanguages, setShowAllLanguages] = useState(false);
  // חיפוש בתוך הכרטיסייה: מסנן את צ'יפי השפה והעשורים בלי לשנות את הסינון עצמו
  const [langYearQuery, setLangYearQuery] = useState('');
  // כפתור "חזרה למעלה": מופיע אחרי גלילה של מסך אחד
  const [showBackToTop, setShowBackToTop] = useState(false);
  // שפה ושנה יושבות בכרטיסייה סגורה שאפשר להרחיב (ברירת מחדל: סגור)
  const [isLangYearOpen, setIsLangYearOpen] = useState(false);

  // קטגוריות סינון סגורות כברירת מחדל
  const [openCategories, setOpenCategories] = useState({
    form: false,
    tone: false,
    thresholds: false,
  });

  const [showFullDnaBreakdown, setShowFullDnaBreakdown] = useState(false);
  const [showDirectorFullDna, setShowDirectorFullDna] = useState(false);
  const [isComparePanelOpen, setIsComparePanelOpen] = useState(false);
  const [isAxesOpen, setIsAxesOpen] = useState(false);
  // מסנני סף וצפייה: אקורדיון סגור כברירת מחדל
  const [isTriggerFiltersOpen, setIsTriggerFiltersOpen] = useState(false);
  // תגיות סינון תוכן לצפייה (שער בוליאני קשיח על שדות peak_*)
  const [contentFilters, setContentFilters] = useState(DEFAULT_CONTENT_FILTERS);
  const [isSensitivityOpen, setIsSensitivityOpen] = useState(false);
  const pageFromPath = () => {
    const path = window.location.pathname.replace(/\/$/, '');
    if (path === '/theory') return 'theory';
    if (path === '/admin') return 'admin';
    return 'home';
  };
  const [currentPage, setCurrentPage] = useState(pageFromPath);
  const navigateToPage = (page) => {
    setCurrentPage(page);
    setShowSearchDropdown(false);
    setIsMobileFiltersOpen(false);
    window.scrollTo({ top: 0 });
  };
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isMobileFiltersOpen, setIsMobileFiltersOpen] = useState(false);
  const [weights, setWeights] = useState(DEFAULT_WEIGHTS);

  // ---- כניסת חשבון: מצב מחובר/לא מחובר נקרא מקוקי שהאזור האישי כותב ----
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const [me, setMe] = useState(null);
  const accountRef = useRef(null);
  useEffect(() => {
    const read = () => {
      const hit = document.cookie.match(/(?:^|;\s*)cdna_me=([^;]*)/);
      if (!hit) {
        setMe(null);
        return;
      }
      try {
        setMe(JSON.parse(decodeURIComponent(hit[1])));
      } catch {
        setMe(null);
      }
    };
    read();
    window.addEventListener('focus', read);
    return () => window.removeEventListener('focus', read);
  }, []);
  useEffect(() => {
    if (!isAccountOpen) return undefined;
    const close = (e) => {
      if (accountRef.current && !accountRef.current.contains(e.target)) setIsAccountOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [isAccountOpen]);

  // ---- היסטוריית תצוגה: כפתור "אחורה" מחזיר למצב הקודם ולא מוציא מהאתר ----
  const findMovieById = (id) => allMovies.find((m) => String(m.id) === String(id)) || null;

  const applyView = (v) => {
    if (!v) return;
    setShowSearchDropdown(false);
    setSearchQuery('');
    setHoveredMovieId(null);
    setCurrentPage(v.page === 'theory' || v.page === 'admin' ? v.page : 'home');
    if (v.path && window.location.pathname !== v.path) {
      window.history.replaceState(window.history.state, '', v.path);
    }
    setIsSuggestOpen(!!v.suggest);
    setIsSettingsOpen(!!v.settings);
    setRequestOpen(!!v.request);
    setIsMobileFiltersOpen(!!v.mobileFilters);
    setCorpusTarget(v.corpusId != null ? findMovieById(v.corpusId) : null);

    const movie = v.movieId != null ? findMovieById(v.movieId) : null;
    if (movie) {
      handleMovieSelect(movie.id, { isBackNavigation: true, keepScroll: true });
      setNavigationHistory(
        (v.nav || [])
          .map(([id, prevId]) => {
            const entryMovie = findMovieById(id);
            if (!entryMovie) return null;
            const prevMovie = prevId != null ? findMovieById(prevId) : null;
            return {
              movie: enrichMovie(entryMovie),
              previousComparison: prevMovie ? enrichMovie(prevMovie) : null,
            };
          })
          .filter(Boolean)
      );
      const pinned = v.pinnedId != null ? findMovieById(v.pinnedId) : null;
      setPinnedComparisonMovie(pinned ? enrichMovie(pinned) : null);
    } else {
      setSelectedMovie(null);
      setNavigationHistory([]);
      setPinnedComparisonMovie(null);
      setSelectedDirector(v.director || null);
    }
  };

  const viewKey = [
    currentPage,
    selectedMovie && selectedMovie.movie ? selectedMovie.movie.id : '',
    selectedDirector || '',
    navigationHistory.map((e) => `${e.movie ? e.movie.id : ''}>${e.previousComparison ? e.previousComparison.id : ''}`).join(','),
    pinnedComparisonMovie ? pinnedComparisonMovie.id : '',
    isSuggestOpen ? 'suggest' : '',
    isSettingsOpen ? 'settings' : '',
    requestOpen ? 'request' : '',
    corpusTarget ? `corpus:${corpusTarget.id}` : '',
    isMobileFiltersOpen ? 'filters' : '',
  ].join('|');

  const viewDepth =
    (selectedMovie ? 1 + navigationHistory.length : 0) +
    (selectedDirector ? 1 : 0) +
    (currentPage !== 'home' ? 1 : 0) +
    (isSuggestOpen || isSettingsOpen || requestOpen || corpusTarget || isMobileFiltersOpen ? 1 : 0);

  useViewHistory({
    viewKey,
    depth: viewDepth,
    buildSnapshot: () => ({
      key: viewKey,
      path: currentPage === 'home' ? '/' : `/${currentPage}`,
      page: currentPage,
      movieId: selectedMovie && selectedMovie.movie ? selectedMovie.movie.id : null,
      director: selectedDirector || null,
      nav: navigationHistory.map((e) => [
        e.movie ? e.movie.id : null,
        e.previousComparison ? e.previousComparison.id : null,
      ]),
      pinnedId: pinnedComparisonMovie ? pinnedComparisonMovie.id : null,
      suggest: !!isSuggestOpen,
      settings: !!isSettingsOpen,
      request: !!requestOpen,
      corpusId: corpusTarget ? corpusTarget.id : null,
      mobileFilters: !!isMobileFiltersOpen,
      scrollY: 0,
    }),
    apply: applyView,
  });

  useEffect(() => {
    const titles = {
      home: 'Cinema DNA — סינון סרטים לפי ה-DNA הקולנועי',
      theory: 'מאחורי הסינון — Cinema DNA',
      admin: 'ניהול בקשות — Cinema DNA',
    };
    document.title = titles[currentPage] || titles.home;
  }, [currentPage]);

  const searchContainerRef = useRef(null);

  // הטעינה הראשונה: קטלוג פומבי (בלי ציונים) + מטא-דאטה של המאגר מהשרת
  useEffect(() => {
    const load = async () => {
      try {
        const [catalogRes, metaRes] = await Promise.all([
          apiFetch('/api/catalog'),
          apiFetch('/api/meta'),
        ]);
        const catalog = await catalogRes.json();
        const meta = await metaRes.json();
        if (!catalog || !meta || meta.error) throw new Error(meta && meta.error ? meta.error : 'catalog failed');
        const rawData = Array.isArray(catalog) ? catalog : catalog.films;
        const sch = buildSchemaFromMeta(meta);
        const processed = processPublicFilms(rawData, sch);
        movieIndexRef.current = new Map(processed.map((m) => [m.orig_id, m]));
        setAllMovies(processed);
        setCorpusMeta(meta);
        setSchema(sch);
        setVectorKeys(getVectorKeys(sch));

        const initialFilters = {};
        sch.forEach((item) => {
          initialFilters[item.key] = [item.min ?? 1, item.max ?? 10];
        });
        setNumFilters(initialFilters);
      } catch (err) {
        console.error('שגיאה בטעינת נתונים:', err);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target)) {
        setShowSearchDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // ממוצע וסטיית תקן לכל ציר — מגיעים מהשרת (/api/meta), לא מחישוב בדפדפן
  const corpusStats = useMemo(() => {
    if (!corpusMeta || !schema.length) return {};
    const stats = {};
    schema.forEach((axis) => {
      const mean = Number(corpusMeta.means?.[axis.key]);
      const std = Number(corpusMeta.stds?.[axis.key]);
      stats[axis.key] = {
        mean: Number.isFinite(mean) ? mean : 5,
        std: Number.isFinite(std) && std > 0 ? std : 1,
      };
    });
    return stats;
  }, [corpusMeta, schema]);

  // הצירים שנכנסים לוקטור הדמיון ולפירוט 12 הצירים (בלי אלימות/מיניות כשהצירים החדשים קיימים)
  const vectorSchema = useMemo(() => schema.filter((a) => vectorKeys.includes(a.key)), [schema, vectorKeys]);

  const computeVectorDistance = (movieA, movieB) => {
    if (!movieA || !movieB || !vectorSchema.length) return 0;
    let sumAbs = 0;
    vectorSchema.forEach((axis) => {
      const w = weights[axis.key] ?? axis.weight ?? 1.0;
      if (w <= 0) return;
      const stat = corpusStats[axis.key] || { mean: 5, std: 1 };
      const valA = Number(movieA.dna?.[axis.key] ?? movieA[axis.key] ?? axis.min ?? 1);
      const valB = Number(movieB.dna?.[axis.key] ?? movieB[axis.key] ?? axis.min ?? 1);
      const zA = (valA - stat.mean) / stat.std;
      const zB = (valB - stat.mean) / stat.std;
      sumAbs += w * Math.abs(zA - zB);
    });
    return sumAbs;
  };

  const schemaMap = useMemo(() => {
    const map = {};
    schema.forEach((item) => {
      map[item.key] = item;
    });
    return map;
  }, [schema]);

  const resetFilters = () => {
    const reset = {};
    schema.forEach((item) => {
      reset[item.key] = [item.min ?? 1, item.max ?? 10];
    });
    setNumFilters(reset);
    setContentFilters(DEFAULT_CONTENT_FILTERS);
    setSelectedLanguages([]);
    setYearRange(null);
    setDisplayLimit(40);
  };

  const activeTriggerCount =
    (contentFilters.maxViolence < 4 ? 1 : 0) +
    (contentFilters.maxSexual < 4 ? 1 : 0) +
    SENSITIVITY_OPTIONS.filter((o) => contentFilters[o.key]).length;
  // האם שדות הסף החדשים כבר קיימים במאגר (אחרת תגיות הסינון מושבתות)
  const hasPeakData = !!(corpusMeta && corpusMeta.hasPeak);

  // האם קיימים במאגר נתוני trigger_warnings (אחרת תיבות הרגישויות מושבתות)
  const hasTriggerData = useMemo(() => allMovies.some((m) => m.trigger_warnings !== null), [allMovies]);

  // אפשרויות סינון מתוך המאגר עצמו: כל שפה שקיימת בסרט אחד לפחות, עם מספר הסרטים
  const languageOptions = useMemo(() => {
    const counts = new Map();
    allMovies.forEach((m) => {
      // ממוזג לפי התווית בעברית: כמה ערכי מקור לאותה שפה אינם יוצרים שני צ'יפים
      new Set((m.languages || []).map(heLanguage)).forEach((label) =>
        counts.set(label, (counts.get(label) || 0) + 1)
      );
    });
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [allMovies]);

  // טווח השנים נגזר מהנתונים ולא מקודד, כדי שסרטים ישנים יותר ייכנסו אוטומטית
  const yearBounds = useMemo(() => {
    const ys = allMovies.map((m) => Number(m.year)).filter((y) => Number.isFinite(y) && y > 0);
    if (!ys.length) return [0, 0];
    return [Math.min(...ys), Math.max(...ys)];
  }, [allMovies]);

  const yearsDesc = useMemo(() => {
    const out = [];
    for (let y = yearBounds[1]; y >= yearBounds[0]; y -= 1) out.push(y);
    return out;
  }, [yearBounds]);

  const [yearFrom, yearTo] = yearRange || yearBounds;

  // קיצורי עשורים לסינון השנים: טווחי השנים במאגר נגזרים מהנתונים, והעשורים מקלים לקפוץ לטווח
  const decadeOptions = useMemo(() => {
    const counts = new Map();
    for (const mv of allMovies) {
      const y = Number(mv.year);
      if (!Number.isFinite(y) || y <= 0) continue;
      const d = Math.floor(y / 10) * 10;
      counts.set(d, (counts.get(d) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[0] - a[0]);
  }, [allMovies]);
  // צ'יפים מסוננים לפי החיפוש שבכרטיסייה (תצוגה בלבד — הסינון בפועל לא משתנה)
  const langYearSearch = langYearQuery.trim().toLowerCase();
  const visibleLanguageOptions = useMemo(() => {
    if (!langYearSearch) return showAllLanguages ? languageOptions : languageOptions.slice(0, 12);
    return languageOptions.filter(([lang]) => lang.toLowerCase().includes(langYearSearch));
  }, [langYearSearch, showAllLanguages, languageOptions]);
  const visibleDecadeOptions = useMemo(() => {
    if (!langYearSearch) return decadeOptions;
    if (/^\d+$/.test(langYearSearch)) {
      const n = Number(langYearSearch);
      return decadeOptions.filter(([decade]) => {
        const lo = Math.max(yearBounds[0], decade);
        const hi = Math.min(yearBounds[1], decade + 9);
        return (n >= lo && n <= hi) || String(decade).includes(langYearSearch);
      });
    }
    return decadeOptions.filter(([decade]) => String(decade).includes(langYearSearch));
  }, [langYearSearch, decadeOptions, yearBounds]);


  const yearCount = useMemo(
    () =>
      allMovies.filter((mv) => {
        const y = Number(mv.year);
        return Number.isFinite(y) && y >= yearFrom && y <= yearTo;
      }).length,
    [allMovies, yearFrom, yearTo]
  );

  const setYearFrom = (y) => setYearRange([Math.min(y, yearTo), yearTo]);
  const setYearTo = (y) => setYearRange([yearFrom, Math.max(y, yearFrom)]);
  const toggleLanguage = (lang) =>
    setSelectedLanguages((prev) => (prev.includes(lang) ? prev.filter((l) => l !== lang) : [...prev, lang]));
  const hasLanguageYearFilters =
    selectedLanguages.length > 0 ||
    (yearRange !== null && (yearRange[0] !== yearBounds[0] || yearRange[1] !== yearBounds[1]));
  const resetLanguageYear = () => {
    setSelectedLanguages([]);
    setYearRange(null);
    setDisplayLimit(40);
  };

  const hasActiveFilters = useMemo(() => {
    if (activeTriggerCount > 0) return true;
    if (selectedLanguages.length > 0) return true;
    if (yearRange !== null && (yearRange[0] !== yearBounds[0] || yearRange[1] !== yearBounds[1])) return true;
    return schema.some((item) => {
      const range = numFilters[item.key];
      if (!range) return false;
      return range[0] > (item.min ?? 1) || range[1] < (item.max ?? 10);
    });
  }, [schema, numFilters, activeTriggerCount, selectedLanguages, yearRange, yearBounds]);

  const handleMovieSelect = (id, options = {}) => {
    if (id === undefined || id === null) return;
    const movie = allMovies.find((m) => String(m.id) === String(id));
    if (!movie) return;

    setDisplayLimit(40);
    setSearchQuery('');
    setShowSearchDropdown(false);
    setSelectedDirector(null);

    const { isBackNavigation = false, explicitComparisonTarget = null, keepScroll = false } = options;

    if (!isBackNavigation) {
      if (selectedMovie) {
        setNavigationHistory((prev) => [
          ...prev,
          {
            movie: selectedMovie.movie,
            previousComparison: pinnedComparisonMovie,
          },
        ]);
        setPinnedComparisonMovie(explicitComparisonTarget || selectedMovie.movie);
      } else {
        setNavigationHistory([]);
        setPinnedComparisonMovie(explicitComparisonTarget || null);
      }
    }

    // הציונים עצמם לא יורדים לדפדפן: הכרטיס נפתח מיד, והשרת מחזיר את
    // וקטור הסרט הנבחר ואת עמוד הסרטים הדומים (useEffect שלמטה).
    setSelectedMovie({
      movie: {
        ...enrichMovie(movie),
        dna: {},
        dnaReady: false,
      },
    });

    setShowFullDnaBreakdown(false);
    setHoveredMovieId(null);
    if (!keepScroll) window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleGoBack = () => {
    if (navigationHistory.length === 0) {
      handleClearSelection();
      return;
    }
    const lastEntry = navigationHistory[navigationHistory.length - 1];
    const newHistory = navigationHistory.slice(0, -1);
    setNavigationHistory(newHistory);
    setPinnedComparisonMovie(lastEntry.previousComparison);
    handleMovieSelect(lastEntry.movie.id, { isBackNavigation: true });
  };

  const handleClearSelection = () => {
    setSelectedMovie(null);
    setPinnedComparisonMovie(null);
    setNavigationHistory([]);
    setHoveredMovieId(null);
    setSelectedDirector(null);
  };

  const handleDirectorSelect = (directorName) => {
    if (!directorName || directorName === 'לא ידוע') return;
    setSelectedDirector(directorName);
    setSelectedMovie(null);
    setPinnedComparisonMovie(null);
    setSearchQuery('');
    setShowSearchDropdown(false);
    setDisplayLimit(40);
    setShowDirectorFullDna(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // ---- חישוב הדמיון בצד השרת ----
  // השרת מחזיר עמוד אחד של הסרטים הדומים (מזהים וציונים) ואת וקטור הסרט
  // הנבחר. אין בדפדפן מערך ציונים לכל המאגר, וגם לא וקטורים של סרטים אחרים.
  const selectedOrigId = selectedMovie && selectedMovie.movie ? selectedMovie.movie.orig_id : null;
  const RANK_PAGE = 40;

  const dnaPayload = useMemo(() => buildDnaFilterPayload(numFilters, schema), [numFilters, schema]);
  const needsServerRank = !!selectedOrigId || Object.keys(dnaPayload).length > 0;

  useEffect(() => {
    if (!corpusMeta || !allMovies.length) return undefined;
    if (!needsServerRank) {
      setRank(null);
      return undefined;
    }
    let cancelled = false;
    const delay = selectedOrigId ? 120 : 40;

    const timer = setTimeout(async () => {
      const seq = ++rankSeqRef.current;
      setRankLoading(true);
      const body = {
        v: corpusMeta.v,
        film: selectedOrigId,
        weights,
        dna: dnaPayload,
        content: {
          maxViolence: contentFilters.maxViolence,
          maxSexual: contentFilters.maxSexual,
        },
        offset: 0,
        limit: RANK_PAGE,
      };
      rankBodyRef.current = body;
      try {
        const res = await apiFetch('/api/rank', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const data = await res.json();
        if (cancelled || seq !== rankSeqRef.current) return;
        if (!res.ok || !data || data.error) throw new Error((data && data.error) || 'rank failed');

        const items = (data.items || []).map(([id, sim]) => ({ id, sim }));
        setRank({ version: data.v, total: data.total, items, done: !!data.done });

        if (data.target && data.target.dna) {
          const targetDna = data.target.dna;
          const targetId = data.target.id;
          setSelectedMovie((prev) => {
            if (!prev || !prev.movie || prev.movie.orig_id !== targetId) return prev;
            return {
              ...prev,
              movie: {
                ...prev.movie,
                ...(data.target.detail || {}),
                ...targetDna,
                dna: targetDna,
                dnaReady: true,
              },
            };
          });
        }
      } catch (err) {
        console.error('שגיאה בחישוב הדמיון:', err);
        if (!cancelled) setRank((prev) => prev || { items: [], total: 0, done: true, version: null });
      } finally {
        if (!cancelled && seq === rankSeqRef.current) setRankLoading(false);
      }
    }, delay);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [corpusMeta, selectedOrigId, weights, dnaPayload, contentFilters, allMovies, needsServerRank]);

  // העמוד הבא של הרשימה: נטען בגלילה (IntersectionObserver) או בלחיצה.
  const loadMoreRank = useCallback(async () => {
    const body = rankBodyRef.current;
    if (!body || !rank || rank.done || rankLoading || rankMore) return;
    setRankMore(true);
    try {
      const seq = rankSeqRef.current;
      const res = await apiFetch('/api/rank', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, offset: rank.items.length, limit: RANK_PAGE }),
      });
      const data = await res.json();
      if (seq !== rankSeqRef.current || !res.ok || !data || data.error) return;
      const items = (data.items || []).map(([id, sim]) => ({ id, sim }));
      setRank((prev) =>
        prev
          ? { ...prev, total: data.total, done: !!data.done, items: [...prev.items, ...items] }
          : prev
      );
    } catch {
      /* ניסיון הבא יקרה בגלילה הבאה */
    } finally {
      setRankMore(false);
    }
  }, [rank, rankLoading, rankMore]);

  // שורה אחת של מצב רוח: עמוד של מזהים וציוני דמיון מהשרת
  const fetchMoodRow = useCallback(async (preset, offset, limit) => {
    try {
      const res = await apiFetch('/api/mood', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preset, offset, limit }),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }, []);

  // שורות מצב הרוח מגיעות בבקשה אחת (/api/moods) שמוקדמת עם עליית האפליקציה,
  // במקביל לקטלוג: בדיקת קצב וסשן אחת לשבע שורות, לא שבע.
  const moodBatchRef = useRef(null);
  useEffect(() => {
    if (!moodBatchRef.current) {
      moodBatchRef.current = apiFetch('/api/moods', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit: ROW_INITIAL }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null);
    }
  }, []);

  const fetchRowWithPrefetch = useCallback(
    async (preset, offset, limit) => {
      if (offset === 0) {
        const batch = await moodBatchRef.current;
        const row = batch && Array.isArray(batch.rows) ? batch.rows.find((r) => r.preset === preset) : null;
        if (row) {
          return {
            v: batch.v,
            preset,
            name: row.name,
            total: row.total,
            offset: 0,
            limit,
            done: row.done,
            items: row.items,
          };
        }
      }
      return fetchMoodRow(preset, offset, limit);
    },
    [fetchMoodRow]
  );

  // גלילה: כשהקצה של הרשימה מתקרב למסך מבקשים את העמוד הבא מהשרת
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !rank || rank.done) return undefined;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMoreRank();
      },
      { rootMargin: '600px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [rank, loadMoreRank]);

  // סשן ה-API נפתח ברקע מיד בטעינה, כדי שהבקשה הראשונה לציונים כבר תוכל לעבור
  useEffect(() => {
    ensureSession();
  }, []);

  // ממוצע הצירים של הבמאי מגיע מהשרת (מצרפית, לא ציונים פר סרט)
  useEffect(() => {
    if (!selectedDirector || !corpusMeta) {
      setDirectorAvg(null);
      return undefined;
    }
    let cancelled = false;
    apiFetch(`/api/director?name=${encodeURIComponent(selectedDirector)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled) setDirectorAvg(data && data.avg ? data : null);
      })
      .catch(() => {
        if (!cancelled) setDirectorAvg(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedDirector, corpusMeta]);

  const searchDropdownData = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return { movies: [], directors: [] };

    const matchedMovies = allMovies
      .filter(
        (m) =>
          (m.h_title || '').toLowerCase().includes(q) ||
          (m.e_title || '').toLowerCase().includes(q) ||
          (m.director_h || '').toLowerCase().includes(q) ||
          (m.director_e || '').toLowerCase().includes(q)
      )
      .slice(0, 6);

    const directorSet = new Map();
    allMovies.forEach((m) => {
      const dirH = m.director_h || '';
      const dirE = m.director_e || '';
      if (
        (dirH && dirH !== 'לא ידוע' && dirH.toLowerCase().includes(q)) ||
        (dirE && dirE.toLowerCase().includes(q))
      ) {
        if (!directorSet.has(dirH)) {
          directorSet.set(dirH, { nameH: dirH, nameE: dirE, count: 1 });
        } else {
          directorSet.get(dirH).count += 1;
        }
      }
    });

    return {
      movies: matchedMovies,
      directors: Array.from(directorSet.values()).slice(0, 4),
    };
  }, [searchQuery, allMovies]);

  // חיפוש TMDB מוצג רק כשהחיפוש המקומי לא מצא סרטים
  const tmdbSearchEnabled =
    searchQuery.trim().length >= 2 && searchDropdownData.movies.length === 0;

  useEffect(() => {
    if (!tmdbSearchEnabled) {
      setTmdbResults([]);
      return undefined;
    }
    let alive = true;
    const timer = setTimeout(() => {
      searchFilms(searchQuery.trim())
        .then((rows) => {
          if (alive) setTmdbResults(rows.slice(0, 4));
        })
        .catch(() => {
          if (alive) setTmdbResults([]);
        });
    }, 350);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [searchQuery, tmdbSearchEnabled]);

  const openRequestForQuery = (q) => {
    setRequestFilm(null);
    setRequestQuery(q || '');
    setRequestOpen(true);
    setShowSearchDropdown(false);
  };

  const handleTmdbPick = (result) => {
    const match = findCorpusMovie(allMovies, result);
    setShowSearchDropdown(false);
    if (match) {
      setCorpusTarget(match);
      return;
    }
    setRequestFilm(result);
    setRequestQuery('');
    setRequestOpen(true);
  };

  const directorStats = useMemo(() => {
    if (!selectedDirector || !allMovies.length || !schema.length) return null;

    const dMovies = allMovies.filter(
      (m) =>
        (m.director_h && m.director_h.toLowerCase() === selectedDirector.toLowerCase()) ||
        (m.director_e && m.director_e.toLowerCase() === selectedDirector.toLowerCase())
    );

    if (dMovies.length === 0) return null;

    const directorH = dMovies[0].director_h || selectedDirector;
    const directorE = dMovies[0].director_e || '';

    const avgDna = (directorAvg && directorAvg.avg) || {};
    if (!Object.keys(avgDna).length) return null;

    const pillars = CATEGORIES_CONFIG.map((cat) => {
      let totalNormalized = 0;
      let count = 0;
      cat.keys.forEach((k) => {
        const item = schemaMap[k];
        if (!item) return;
        const val = avgDna[k] ?? item.min ?? 1;
        const min = item.min ?? 1;
        const max = item.max ?? 10;
        totalNormalized += (val - min) / (max - min);
        count += 1;
      });
      const avgScore = count > 0 ? Math.round((totalNormalized / count) * 100) : 50;
      return {
        id: cat.id,
        index: cat.index,
        title: cat.heTitle,
        score: avgScore,
      };
    });

    // דירוג תכונות חתימה לפי מרחק סטיות תקן מהקורפוס (|Z-Score|)
    const traits = schema
      .map((axis) => {
        const val = avgDna[axis.key];
        const stat = corpusStats[axis.key] || { mean: 5, std: 1 };
        const zScore = (val - stat.mean) / stat.std;
        const absZ = Math.abs(zScore);

        return {
          ...axis,
          avgVal: val,
          zScore: Number(zScore.toFixed(2)),
          absZ,
        };
      })
      .sort((a, b) => b.absZ - a.absZ);

    const searchTarget = directorE || directorH;

   // שליפת הנתונים המאומתים ישירות מרשימת הסרטים של הבמאי
  const matchedMovie = dMovies.find((m) => m.director_nm_id && m.director_nm_id.startsWith('nm'));

  // ויקיפדיה מאומתת בלבד מה-JSON
  const wikiUrl = matchedMovie?.director_wiki_url || null;

  // קישור ישיר לפרופיל IMDb של הבמאי לפי ה-nm_id המאומת
  const imdbUrl = matchedMovie?.director_nm_id
    ? `https://www.imdb.com/name/${matchedMovie.director_nm_id}/`
    : null;

  // קישור מנוקה ל-Letterboxd
  const cleanLbName = (directorE || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  const lbUrl = cleanLbName ? `https://letterboxd.com/director/${cleanLbName}/` : null;

    return {
      directorH,
      directorE,
      movieCount: dMovies.length,
      avgDna,
      pillars,
      topTraits: traits.slice(0, 4),
      wikiUrl,
      lbUrl,
      imdbUrl,
    };
    }, [selectedDirector, allMovies, schema, schemaMap, corpusStats, directorAvg]);


  // ציוני הדמיון שהגיעו מהשרת לעמוד הנוכחי (מזהה → אחוז)
  const rankSims = useMemo(() => {
    const map = new Map();
    if (rank && rank.items) {
      rank.items.forEach((item) => {
        if (Number.isFinite(item.sim)) map.set(item.id, item.sim);
      });
    }
    return map;
  }, [rank]);

  const filteredAndSortedMovies = useMemo(() => {
    let result = [...allMovies];

    if (selectedDirector) {
      result = result.filter(
        (m) =>
          (m.director_h && m.director_h.toLowerCase() === selectedDirector.toLowerCase()) ||
          (m.director_e && m.director_e.toLowerCase() === selectedDirector.toLowerCase())
      );
    }

    if (selectedLanguages.length) {
      result = result.filter((m) => (m.languages || []).some((l) => selectedLanguages.includes(heLanguage(l))));
    }

    result = result.filter((m) => {
      const y = Number(m.year);
      return !Number.isFinite(y) || y <= 0 || (y >= yearFrom && y <= yearTo);
    });

    // הרשימה שמגיעה מהשרת (עמוד אחרי עמוד) קובעת גם מי עובר את מסנני ה-DNA
    // וגם את הסדר. כאן מיושרים אליה המזהים ומוחלים עליהם סינון השפה/שנה/במאי.
    if (rank && rank.items && rank.items.length) {
      const byId = new Map(result.map((m) => [m.orig_id, m]));
      result = rank.items.map((item) => byId.get(item.id)).filter(Boolean);
    }

    // שלב A (שער קשיח, לפני הצגת הדמיון): סרט שחורג מהמקסימום שנבחר, או מכיל אזהרה שנבחרה, מוסר מהרשימה.
    // סרט בלי נתון (null / אין trigger_warnings) לא מוסר.
    result = result.filter((m) => {
      if (m.peak_violence_threshold != null && m.peak_violence_threshold > contentFilters.maxViolence) return false;
      if (m.peak_sexuality_threshold != null && m.peak_sexuality_threshold > contentFilters.maxSexual) return false;
      for (const o of SENSITIVITY_OPTIONS) {
        if (contentFilters[o.key] && m.trigger_warnings && m.trigger_warnings.includes(o.trigger)) return false;
      }
      return true;
    });

    if (selectedMovie) {
      const activeId = selectedMovie.movie.id;
      const scores = rankSims;

      result = result
        .filter((m) => m.id !== activeId)
        .map((m) => {
          const sameDirector =
            m.director_h &&
            m.director_h !== 'לא ידוע' &&
            m.director_h === selectedMovie.movie.display_dir;

          return {
            ...m,
            display_h: m.h_title,
            display_e: m.e_title,
            display_dir: m.director_h,
            matchScore: scores.get(m.orig_id) || 0,
            vectorDistance: null,
            directorBonus: sameDirector ? 6 : 0,
          };
        });
      result.sort((a, b) => b.matchScore - a.matchScore);
    } else {
      result = result.map((m) => ({
        ...m,
        display_h: m.h_title,
        display_e: m.e_title,
        display_dir: m.director_h,
      }));
      result.sort((a, b) => b.year - a.year);
    }

    return result;
  }, [allMovies, schema, rank, rankSims, contentFilters, selectedMovie, selectedDirector, selectedLanguages, yearFrom, yearTo]);

  // רק חלון של כרטיסים מורכב ל-DOM; הגלילה מוסיפה עוד. 2,770 כרטיסים בבת אחת
  // היו הופכים את הציור הראשון לאיטי בלי שום תועלת.
  const visibleMovies = filteredAndSortedMovies.slice(0, displayLimit);
  // סך הסרטים ברשימה: מהשרת כשיש דירוג, אחרת מהקטלוג המקומי
  const listTotal = rank ? rank.total : filteredAndSortedMovies.length;

  // גלילת הקטלוג: כשהקצה של החלון המוצג מתקרב, מוסיפים עוד 300 כרטיסים ל-DOM.
  useEffect(() => {
    const el = catalogSentinelRef.current;
    if (!el) return undefined;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setDisplayLimit((n) => Math.min(filteredAndSortedMovies.length, n + 300));
        }
      },
      { rootMargin: '900px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [filteredAndSortedMovies.length, displayLimit]);

  // סינון מקומי (שפה/שנה/במאי) יכול לרוקן עמוד שלם — ממשיכים לבקש עד שיש מה להציג
  useEffect(() => {
    if (!rank || rank.done || rankLoading || rankMore) return;
    if (filteredAndSortedMovies.length < 12 && rank.items.length < rank.total) loadMoreRank();
  }, [filteredAndSortedMovies.length, rank, rankLoading, rankMore, loadMoreRank]);

  // הסרט שאליו משווים (ריחוף בדסקטופ / סרט קודם / הדומה ביותר).
  // הווקטור שלו נשלף מהשרת לפי דרישה, ולכן ההשוואה מוצגת כשהציונים כבר כאן.
  const compareTargetId = useMemo(() => {
    if (!selectedMovie) return null;
    if (isDesktop && hoveredMovieId !== null) {
      const hovered = allMovies.find((m) => m.id === hoveredMovieId);
      if (hovered && hovered.id !== selectedMovie.movie.id) return hovered.id;
    }
    if (pinnedComparisonMovie && pinnedComparisonMovie.id !== selectedMovie.movie.id) {
      return pinnedComparisonMovie.id;
    }
    if (filteredAndSortedMovies.length > 0) return filteredAndSortedMovies[0].id;
    return null;
  }, [selectedMovie, filteredAndSortedMovies, hoveredMovieId, isDesktop, pinnedComparisonMovie, allMovies]);

  // ההשוואה מגיעה מהשרת לפי דרישה: בקשה קטנה שמחזירה רק את הפערים בכל ציר
  // ואת ציון הדמיון, בלי וקטורים של סרטים אחרים. נשמרת בזיכרון לסשן.
  useEffect(() => {
    if (!selectedMovie || compareTargetId == null) {
      setCompareData(null);
      return undefined;
    }
    const a = selectedMovie.movie.orig_id;
    const target = allMovies.find((m) => m.id === compareTargetId);
    const b = target && target.orig_id;
    if (!a || !b || a === b) {
      setCompareData(null);
      return undefined;
    }
    const key = `${a}|${b}`;
    const cached = compareCacheRef.current.get(key);
    if (cached) {
      setCompareData(cached);
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch(
          `/api/compare?film=${encodeURIComponent(a)}&with=${encodeURIComponent(b)}`
        );
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled || !data || data.error) return;
        compareCacheRef.current.set(key, data);
        setCompareData(data);
      } catch {
        /* אין השוואה */
      }
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [selectedMovie, compareTargetId, allMovies]);

  const comparisonMovie = useMemo(() => {
    if (!selectedMovie) return null;

    const pick = (movie, source) => {
      if (!movie) return null;
      return {
        ...movie,
        display_h: movie.h_title,
        display_e: movie.e_title,
        display_dir: movie.director_h,
        comparisonSource: source,
      };
    };

    let base = null;
    if (isDesktop && hoveredMovieId !== null) {
      const hovered = allMovies.find((m) => m.id === hoveredMovieId);
      if (hovered && hovered.id !== selectedMovie.movie.id) base = pick(hovered, 'hover');
    }
    if (!base && pinnedComparisonMovie && pinnedComparisonMovie.id !== selectedMovie.movie.id) {
      base = pick(allMovies.find((m) => m.id === pinnedComparisonMovie.id), 'origin');
    }
    if (!base && filteredAndSortedMovies.length > 0) {
      const top =
        allMovies.find((m) => m.id === filteredAndSortedMovies[0].id) || filteredAndSortedMovies[0];
      base = pick(top, 'top_match');
    }
    if (!base) return null;

    const samePair = compareData && base.orig_id && compareData.with === base.orig_id;
    const deltas = samePair && compareData.axes ? compareData.axes : null;

    return {
      ...base,
      deltaAxes: deltas,
      matchScore: samePair && Number.isFinite(compareData.sim)
        ? compareData.sim
        : rankSims.get(base.orig_id) || 0,
      vectorDistance: samePair ? compareData.distance : null,
      directorBonus: samePair ? compareData.bonus : 0,
    };
  }, [
    selectedMovie,
    filteredAndSortedMovies,
    hoveredMovieId,
    isDesktop,
    pinnedComparisonMovie,
    allMovies,
    compareData,
    rankSims,
  ]);

  const matchAnalysisData = useMemo(() => {
    if (!selectedMovie || !comparisonMovie || !vectorSchema.length) return null;

    let zeroCount = 0;
    let closeCount = 0;
    let diffCount = 0;
    const deltas = comparisonMovie.deltaAxes;

    const allAxes = vectorSchema.map((axis) => {
      const valSelected = Number(selectedMovie.movie[axis.key] ?? axis.min ?? 1);
      // הפער מגיע מהשרת (סרט נבחר פחות סרט השוואה); הערך של סרט ההשוואה
      // נגזר ממנו לתצוגה, ואין כאן וקטור מלא של סרט אחר.
      const rawDelta = deltas && Number.isFinite(deltas[axis.key]) ? deltas[axis.key] : 0;
      const absDelta = Math.abs(rawDelta);
      const valTarget = Math.round((valSelected - rawDelta) * 10) / 10;

      const bucket = Math.round(absDelta);
      if (bucket === 0) zeroCount += 1;
      else if (bucket === 1) closeCount += 1;
      else diffCount += 1;

      return {
        key: axis.key,
        label: axis.label,
        valSelected,
        valTarget,
        max: axis.max ?? 10,
        rawDelta,
        absDelta,
      };
    });

    const sortedAxes = [...allAxes].sort((a, b) => b.absDelta - a.absDelta);

    return {
      axes: sortedAxes,
      targetMovie: comparisonMovie,
      zeroCount,
      closeCount,
      diffCount,
      ready: !!deltas,
    };
  }, [selectedMovie, comparisonMovie, vectorSchema]);

  // תשתית לשימוש עתידי (אשכולות): ציון ממוצע לכל קטגוריה. כרגע לא מוצג בשום מקום.
  // eslint-disable-next-line no-unused-vars
  const categoryPillars = useMemo(() => {
    if (!selectedMovie || !schema.length) return [];

    // בכרטיס הסרט מוצגות רק שתי הקטגוריות הראשונות; קטגוריית הסף (03) נשארת בחישוב הדמיון בלבד
    return CATEGORIES_CONFIG.filter((cat) => cat.id !== 'thresholds').map((cat) => {
      let totalNormalized = 0;
      let count = 0;

      cat.keys.forEach((k) => {
        const item = schemaMap[k];
        if (!item) return;
        const val = Number(selectedMovie.movie[k] ?? item.min ?? 1);
        const min = item.min ?? 1;
        const max = item.max ?? 10;
        const norm = (val - min) / (max - min);
        totalNormalized += norm;
        count += 1;
      });

      const avgScore = count > 0 ? Math.round((totalNormalized / count) * 100) : 50;
      return {
        id: cat.id,
        index: cat.index,
        title: cat.heTitle,
        score: avgScore,
      };
    });
  }, [selectedMovie, schema, schemaMap]);

  // פלייסהולדר מקומי (data URI) — שירות חיצוני כמו via.placeholder.com נופל ומשאיר אייקון תמונה שבורה
  const PLACEHOLDER_IMG =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450" viewBox="0 0 300 450">' +
        '<rect width="300" height="450" fill="#EFECE4"/>' +
        '<text x="150" y="225" font-family="monospace" font-size="15" letter-spacing="2" fill="#858A81" text-anchor="middle">NO IMAGE</text>' +
        '</svg>'
    );

  const getImageUrl = (localPath) => {
    const resolved = resolveAssetUrl(localPath);
    if (!resolved) return PLACEHOLDER_IMG;
    return resolved;
  };

  // אם קובץ המדיה לא קיים (למשל אחרי מעבר ל-R2 או מחיקת תיקיות מקומיות),
  // מחליפים לפלייסהולדר במקום אייקון תמונה שבורה.
  // לפני מעבר לפלייסהולדר מנסים לטעון שוב את התמונה (עד 3 ניסיונות, בהשהיה גדלה),
  // כי כשל חד-פעמי (למשל הגבלת קצב של r2.dev בעת טעינת הרבה פוסטרים יחד) לא אומר שהקובץ חסר.
  const IMG_RETRY_DELAYS_MS = [800, 2000, 4500, 8000, 12000];

  const handleImgError = (e) => {
    const img = e.currentTarget;
    if (img.dataset.placeholder === '1') return;
    const baseSrc = img.src.replace(/([?&])imgretry=\d+&?/, '$1').replace(/[?&]$/, '');
    if (img.dataset.retryBase !== baseSrc) {
      img.dataset.retryBase = baseSrc;
      img.dataset.retryCount = '0';
    }
    const attempt = Number(img.dataset.retryCount || '0');
    if (attempt >= IMG_RETRY_DELAYS_MS.length) {
      img.dataset.placeholder = '1';
      img.src = PLACEHOLDER_IMG;
      return;
    }
    img.dataset.retryCount = String(attempt + 1);
    setTimeout(() => {
      if (!img.isConnected || img.dataset.retryBase !== baseSrc) return;
      img.src = baseSrc + (baseSrc.includes('?') ? '&' : '?') + 'imgretry=' + (attempt + 1);
    }, IMG_RETRY_DELAYS_MS[attempt]);
  };

  // גוף ניתוח ההשוואה - משותף לפאנל הצד (מחשב) ולפאנל הנפתח מתחת לעמודות הממוצעים
  const renderMatchAnalysisBody = () => (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={getImageUrl(selectedMovie.movie.local_poster)}
            alt={selectedMovie.movie.display_h}
            className="w-[42px] h-[63px] object-cover border border-[#DCD7CE] shrink-0"
            onError={handleImgError}
          />
          <div className="min-w-0">
            <span className="font-mono-tech text-[9px] text-[#858A81] uppercase block">
              SELECTED
            </span>
            <h4 className="text-xs font-semibold text-[#141614] truncate">
              {selectedMovie.movie.display_h}
            </h4>
          </div>
        </div>

        <span className="font-mono-tech text-[10px] text-[#858A81] shrink-0">VS</span>

        <div className="flex items-center gap-2.5 min-w-0 justify-end">
          <div className="min-w-0 text-left">
            <span className="font-mono-tech text-[9px] text-[#858A81] uppercase block">
              {isDesktop ? 'COMPARE' : matchAnalysisData.targetMovie.comparisonSource === 'origin' ? 'FROM' : 'TOP MATCH'}
            </span>
            <button
              type="button"
              onClick={() => handleMovieSelect(matchAnalysisData.targetMovie.id)}
              className="text-xs font-semibold text-[#141614] hover:underline truncate block"
              title={matchAnalysisData.targetMovie.display_h}
            >
              {matchAnalysisData.targetMovie.display_h}
            </button>
          </div>
          <img
            src={getImageUrl(matchAnalysisData.targetMovie.local_poster)}
            alt={matchAnalysisData.targetMovie.display_h}
            className="w-[42px] h-[63px] object-cover border border-[#DCD7CE] shrink-0"
            onError={handleImgError}
          />
        </div>
      </div>

      <div className="flex flex-col items-center justify-center py-4 border-y border-[#DCD7CE]">
        <CircularGauge
          value={matchAnalysisData.targetMovie.matchScore}
          size={110}
          strokeWidth={3}
          label="SIMILARITY"
        />
      </div>

      <div className="grid grid-cols-3 gap-2 border-b border-[#DCD7CE] pb-4 text-center" dir="ltr">
        <div>
          <div className="font-mono-tech text-base font-bold text-[#141614]">
            {String(matchAnalysisData.zeroCount).padStart(2, '0')}
          </div>
          <div className="font-mono-tech text-[8px] tracking-wider text-[#858A81] uppercase">
            IDENTICAL
          </div>
        </div>
        <div>
          <div className="font-mono-tech text-base font-bold text-[#141614]">
            {String(matchAnalysisData.closeCount).padStart(2, '0')}
          </div>
          <div className="font-mono-tech text-[8px] tracking-wider text-[#858A81] uppercase">
            CLOSE (±1)
          </div>
        </div>
        <div>
          <div className="font-mono-tech text-base font-bold text-[#D93829]">
            {String(matchAnalysisData.diffCount).padStart(2, '0')}
          </div>
          <div className="font-mono-tech text-[8px] tracking-wider text-[#D93829] uppercase">
            DIFFERENT (≥2)
          </div>
        </div>
      </div>

      {/* 12 הצירים - צבע אדום בלעדי לפער של 2 ומעלה */}
      <div className="space-y-4">
        <div className="flex items-baseline justify-between font-mono-tech text-[10px] text-[#858A81] uppercase" dir="ltr">
          <span>{vectorKeys.length} AXES DELTA</span>
          <span>LARGEST FIRST</span>
        </div>

        <div className="space-y-3">
          {matchAnalysisData.axes.map((dim) => {
            // עיגול לספרה אחת: הציונים שבריים, וחיסור גולמי מייצר שאריות כמו -1.2999999999999998
            const deltaVal = Math.round(dim.rawDelta * 10) / 10;
            const deltaNum = Number.isInteger(deltaVal) ? String(deltaVal) : deltaVal.toFixed(1);
            const deltaStr =
              deltaVal > 0 ? `+${deltaNum}` : deltaVal === 0 ? '0' : deltaNum;
            const isHighDiff = dim.absDelta >= 2;

            return (
              <div key={dim.key} className="space-y-1">
                <div className="flex justify-between items-baseline text-xs">
                  <span className="text-[#141614] truncate">{dim.label}</span>
                  <span
                    className={`font-mono-tech text-xs shrink-0 ${
                      isHighDiff
                        ? 'text-[#D93829] font-bold'
                        : 'text-[#141614] font-medium'
                    }`}
                    dir="ltr"
                  >
                    {dim.valTarget} → {dim.valSelected} ({deltaStr})
                  </span>
                </div>

                <div className="w-full h-[1px] bg-[#DCD7CE] relative">
                  {dim.absDelta > 0 && (
                    <div
                      className={`h-full absolute ${
                        isHighDiff ? 'bg-[#D93829]' : 'bg-[#141614]'
                      }`}
                      style={{ width: `${Math.min(100, (dim.absDelta / 9) * 100)}%` }}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="pt-4 border-t border-[#DCD7CE] space-y-1.5 font-mono-tech text-[10px]" dir="ltr">
        <div className="flex justify-between">
          <span className="text-[#858A81]">VECTOR DISTANCE</span>
          <span className="text-[#141614]">
            {(matchAnalysisData.targetMovie.vectorDistance ?? 0).toFixed(3)}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#858A81]">DIRECTOR BONUS</span>
          <span className="text-[#141614]">
            +{matchAnalysisData.targetMovie.directorBonus ?? 0}%
          </span>
        </div>
      </div>
    </div>
  );

  const toggleSidebarCategory = (catId) => {
    setOpenCategories((prev) => ({
      ...prev,
      [catId]: !prev[catId],
    }));
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F5F0] text-[#141614]">
        <div className="flex flex-col items-center gap-3">
          <span className="font-mono-tech text-xs tracking-[0.2em] text-[#858A81] uppercase">
            LOADING FILM DATABASE
          </span>
          <div className="w-48 h-[1px] bg-[#DCD7CE] relative overflow-hidden">
            <div className="w-1/2 h-full bg-[#141614] animate-pulse" />
          </div>
          <span className="font-mono-tech text-[10px] text-[#858A81]">1,053 RECORDS</span>
        </div>
      </div>
    );
  }

  const renderSidebarContent = () => (
    <div className="space-y-8">
      <div className="pb-2">
        <div className="flex items-baseline justify-between pt-3 pb-3 border-b border-[#DCD7CE]/60" dir="ltr">
          <div>
            <h2 className="font-mono-tech text-xs font-semibold tracking-[0.14em] text-[#141614] uppercase">
              DNA PROFILE
            </h2>
            <p className="font-mono-tech text-[10px] tracking-[0.12em] text-[#858A81] mt-0.5">
              {vectorKeys.length} DIMENSIONS
            </p>
          </div>

          <div className="flex items-center gap-3">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="font-mono-tech text-[10px] tracking-wider text-[#52574F] hover:text-[#141614] hover:underline cursor-pointer uppercase"
              >
                [ RESET ]
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="font-mono-tech text-[10px] tracking-wider text-[#52574F] hover:text-[#141614] cursor-pointer uppercase flex items-center gap-1"
              title="כיול משקולות DNA"
            >
              <Settings className="w-3 h-3" />
              <span>WEIGHTS</span>
            </button>
          </div>
        </div>
      </div>

      {SIDEBAR_CATEGORIES.map((cat) => {
        const isOpen = openCategories[cat.id] ?? false;
        const items = cat.keys.map((k) => schemaMap[k]).filter(Boolean);

        return (
          <div key={cat.id} className="pb-2">
            <button
              type="button"
              onClick={() => toggleSidebarCategory(cat.id)}
              className="w-full flex items-baseline justify-between text-right pt-3 pb-3 border-b border-[#DCD7CE]/60 cursor-pointer group select-none"
              dir="rtl"
            >
              <div>
                <span className="font-mono-tech text-[10px] text-[#858A81] block mb-0.5">
                  {cat.index}
                </span>
                <span className="text-sm font-semibold text-[#141614] group-hover:text-[#52574F] transition-colors">
                  {cat.heTitle}
                </span>
              </div>
              <span className="font-mono-tech text-xs text-[#858A81] group-hover:text-[#141614]">
                {isOpen ? TOGGLE_OPEN : TOGGLE_CLOSED}
              </span>
            </button>

            {isOpen && (
              <div className="space-y-6 pt-1">
                {items.map((item) => {
                  const minVal = item.min ?? 1;
                  const maxVal = item.max ?? 10;
                  const currentRange = numFilters[item.key] || [minVal, maxVal];
                  const isFiltered = currentRange[0] > minVal || currentRange[1] < maxVal;
                  const axisWeight = weights[item.key] ?? item.weight ?? 1.0;

                  return (
                    <div
                      key={item.key}
                      className={`space-y-1.5 ${axisWeight === 0 ? 'opacity-35' : ''}`}
                    >
                      <div className="flex justify-between items-baseline" dir="rtl">
                        <span className="text-xs font-medium text-[#141614]">{item.label}</span>
                        <span
                          className={`font-mono-tech text-xs font-semibold ${
                            isFiltered ? 'text-[#141614] underline' : 'text-[#141614]'
                          }`}
                          dir="ltr"
                        >
                          {currentRange[0]}—{currentRange[1]}
                        </span>
                      </div>

                      {WHOLE_FILM_NOTE_KEYS.includes(item.key) && (
                        <p className="text-[10px] text-[#858A81]" dir="rtl">{WHOLE_FILM_NOTE}</p>
                      )}

                      <div
                        className="flex justify-between items-center text-[10px] text-[#52574F] pt-0.5"
                        dir="ltr"
                      >
                        <span>{item.low_label}</span>
                        <span>{item.high_label}</span>
                      </div>

                      <div dir="ltr" className="pt-0.5">
                        <Slider
                          range={true}
                          min={minVal}
                          max={maxVal}
                          value={currentRange}
                          onChange={(val) => {
                            setNumFilters((prev) => ({ ...prev, [item.key]: val }));
                            setDisplayLimit(40);
                          }}
                        />
                      </div>

                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      {/* תגיות סינון תוכן לצפייה */}
      <div className="pb-2" dir="rtl">
        <button
          type="button"
          onClick={() => setIsTriggerFiltersOpen((prev) => !prev)}
          aria-expanded={isTriggerFiltersOpen}
          className="w-full flex items-baseline justify-between text-right pt-3 pb-3 border-b border-[#DCD7CE]/60 cursor-pointer group select-none"
          dir="rtl"
        >
          <span className="text-sm font-semibold text-[#141614] group-hover:text-[#52574F] transition-colors">
            {TRIGGER_FILTERS_HEADING}
            {activeTriggerCount > 0 && (
              <span className="font-mono-tech text-[10px] text-[#858A81] mr-2" dir="ltr">({activeTriggerCount})</span>
            )}
          </span>
          <span className="font-mono-tech text-xs text-[#858A81] group-hover:text-[#141614]">
            {isTriggerFiltersOpen ? TOGGLE_OPEN : TOGGLE_CLOSED}
          </span>
        </button>
        {isTriggerFiltersOpen && (
        <div className="space-y-4 pt-4">
        {[
          { key: 'maxViolence', label: 'אלימות מרבית בסצנת שיא' },
          { key: 'maxSexual', label: 'מיניות מרבית בסצנת שיא' },
        ].map((row) => (
          <div key={row.key} className="space-y-1.5">
            <span className="text-xs font-medium text-[#141614] block">{row.label}</span>
            <div className="flex" role="group" aria-label={row.label}>
              {PEAK_LEVEL_OPTIONS.map((opt) => {
                const active = contentFilters[row.key] === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={!hasPeakData}
                    aria-pressed={active}
                    onClick={() => {
                      setContentFilters((prev) => ({ ...prev, [row.key]: opt.value }));
                      setDisplayLimit(40);
                    }}
                    className={`flex-1 text-xs px-2 py-1.5 border -mr-px first:mr-0 transition-colors ${
                      !hasPeakData
                        ? 'border-[#DCD7CE] text-[#858A81] cursor-not-allowed'
                        : active
                        ? 'bg-[#141614] text-[#F7F5F0] border-[#141614] cursor-pointer'
                        : 'border-[#DCD7CE] text-[#141614] hover:border-[#141614] cursor-pointer'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        <p className="text-[10px] text-[#858A81] leading-relaxed">{TRIGGER_FILTERS_NOTE}</p>

        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setIsSensitivityOpen((prev) => !prev)}
            aria-expanded={isSensitivityOpen}
            className="w-full flex items-baseline justify-between text-right cursor-pointer select-none group"
            dir="rtl"
          >
            <span className="text-xs font-medium text-[#141614] group-hover:text-[#52574F]">{SENSITIVITY_TOGGLE_LABEL}</span>
            <span className="font-mono-tech text-xs text-[#858A81] group-hover:text-[#141614]">
              {isSensitivityOpen ? TOGGLE_OPEN : TOGGLE_CLOSED}
            </span>
          </button>
          {isSensitivityOpen && (
            <div className="space-y-2 pt-1">
              {SENSITIVITY_OPTIONS.map((o) => (
                <label
                  key={o.key}
                  className={`flex items-center gap-2 text-xs ${hasTriggerData ? 'text-[#141614] cursor-pointer' : 'text-[#858A81] cursor-not-allowed'}`}
                >
                  <input
                    type="checkbox"
                    disabled={!hasTriggerData}
                    checked={!!contentFilters[o.key]}
                    onChange={() => {
                      setContentFilters((prev) => ({ ...prev, [o.key]: !prev[o.key] }));
                      setDisplayLimit(40);
                    }}
                    className="accent-[#141614]"
                  />
                  <span>{o.label}</span>
                </label>
              ))}
              {!hasTriggerData && (
                <p className="text-[10px] text-[#858A81]">נתוני הרגישויות טרם נוספו למאגר.</p>
              )}
            </div>
          )}
        </div>
        {!hasPeakData && (
          <p className="text-[10px] text-[#858A81]">נתוני הסף לסינון תוכן טרם נוספו למאגר.</p>
        )}
        </div>
        )}
      </div>

      {/* שפה ושנה — בתחתית כרטיס ה-DNA, מתחת לצירים */}
      <div className="pb-2" dir="rtl">
        <button
          type="button"
          onClick={() => setIsLangYearOpen((prev) => !prev)}
          aria-expanded={isLangYearOpen}
          className="w-full flex items-baseline justify-between text-right pt-3 pb-3 border-b border-[#DCD7CE]/60 cursor-pointer group select-none"
          dir="rtl"
        >
          <span className="text-sm font-semibold text-[#141614] group-hover:text-[#52574F] transition-colors">
            שפה ושנה
          </span>
          <span className="font-mono-tech text-xs text-[#858A81] group-hover:text-[#141614]">
            {isLangYearOpen ? TOGGLE_OPEN : TOGGLE_CLOSED}
          </span>
        </button>

        {hasLanguageYearFilters && (
          <button
            type="button"
            onClick={resetLanguageYear}
            className="font-mono-tech text-[10px] tracking-wider text-[#52574F] hover:text-[#141614] border-b border-[#DCD7CE] cursor-pointer mb-2"
          >
            איפוס
          </button>
        )}

        {isLangYearOpen && (
          <>
        <div className="pt-4">
        <input
          type="search"
          value={langYearQuery}
          onChange={(e) => setLangYearQuery(e.target.value)}
          placeholder="חיפוש שפה או שנה…"
          aria-label="חיפוש שפה או שנה"
          dir="rtl"
          className="w-full mb-3 text-[11px] px-2 py-[5px] border border-[#DCD7CE] bg-transparent text-[#141614] placeholder:text-[#858A81] focus:border-[#141614] outline-none"
        />
        <div className="text-[11px] text-[#52574F] mb-2">שפה</div>
        <div className="flex flex-wrap gap-1.5">
          {visibleLanguageOptions.map(([lang, count]) => {
            const isOn = selectedLanguages.includes(lang);
            return (
              <button
                key={lang}
                type="button"
                onClick={() => toggleLanguage(lang)}
                aria-pressed={isOn}
                className={`text-[11px] px-2 py-[3px] border cursor-pointer transition-colors ${
                  isOn
                    ? 'bg-[#141614] border-[#141614] text-[#F7F5F0]'
                    : 'bg-transparent border-[#DCD7CE] text-[#52574F] hover:border-[#141614]'
                }`}
              >
                {lang}
                <span className={`font-mono-tech text-[9px] mr-1.5 ${isOn ? 'text-[#B9BDB6]' : 'text-[#858A81]'}`}>
                  {count}
                </span>
              </button>
            );
          })}
          {!langYearSearch && languageOptions.length > 12 && (
            <button
              type="button"
              onClick={() => setShowAllLanguages((v) => !v)}
              className="text-[11px] px-2 py-[3px] text-[#858A81] hover:text-[#141614] underline cursor-pointer"
            >
              {showAllLanguages ? 'פחות' : `עוד ${languageOptions.length - 12}`}
            </button>
          )}
        </div>

        <div className="flex items-baseline justify-between mt-4 mb-2">
          <span className="text-[11px] text-[#52574F]">שנה</span>
          <span className="font-mono-tech text-[10px] tracking-wider text-[#858A81]" dir="ltr">
            {yearCount.toLocaleString()} FILMS
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5 mb-3">
          {visibleDecadeOptions.map(([decade, count]) => {
            const lo = Math.max(yearBounds[0], decade);
            const hi = Math.min(yearBounds[1], decade + 9);
            const isOn = yearFrom === lo && yearTo === hi;
            return (
              <button
                key={decade}
                type="button"
                onClick={() => {
                  setYearRange(isOn ? null : [lo, hi]);
                  setDisplayLimit(40);
                }}
                aria-pressed={isOn}
                className={`font-mono-tech text-[10px] tracking-wider px-2 py-[3px] border cursor-pointer transition-colors ${
                  isOn
                    ? 'bg-[#141614] border-[#141614] text-[#F7F5F0]'
                    : 'bg-transparent border-[#DCD7CE] text-[#52574F] hover:border-[#141614]'
                }`}
                dir="ltr"
              >
                {decade}s
                <span className={`text-[9px] mr-1.5 ${isOn ? 'text-[#B9BDB6]' : 'text-[#858A81]'}`}>{count}</span>
              </button>
            );
          })}
        </div>
        <div className="flex gap-2.5 items-start">
          <div className="flex-1 flex flex-col gap-1.5">
            <span className="font-mono-tech text-[9px] tracking-[0.14em] text-[#858A81]">FROM</span>
            <YearWheel years={yearsDesc} value={yearFrom} onChange={setYearFrom} />
          </div>
          <div className="flex-1 flex flex-col gap-1.5">
            <span className="font-mono-tech text-[9px] tracking-[0.14em] text-[#858A81]">TO</span>
            <YearWheel years={yearsDesc} value={yearTo} onChange={setYearTo} />
          </div>
        </div>
        </div>
          </>
        )}
      </div>
    </div>
  );

  if (currentPage === 'admin') {
    return (
      <Suspense fallback={null}>
        <AdminRequests filmsCount={allMovies.length} />
      </Suspense>
    );
  }

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden lg:flex lg:flex-col bg-[#F7F5F0] text-[#141614]">
      {/* HEADER */}
      <header className="sticky top-0 z-40 bg-[#F7F5F0] min-h-[72px] py-4 md:py-0 border-b border-[#DCD7CE] px-6 md:px-10 flex flex-wrap md:flex-nowrap items-center justify-between gap-4 md:gap-6">
        <div className="flex items-baseline gap-3">
          <button
            type="button"
            onClick={() => { handleClearSelection(); navigateToPage('home'); }}
            className="text-right cursor-pointer group flex items-baseline gap-2"
          >
            <span className="font-mono-tech text-xs text-[#858A81]">01</span>
            <span className="text-lg font-bold tracking-tight text-[#141614] group-hover:text-[#52574F] transition-colors">
              Cinema DNA
            </span>
          </button>
        </div>

        {/* SEARCH */}
        <div className="relative order-3 md:order-none w-full md:w-auto md:flex-1 md:max-w-md" ref={searchContainerRef}>
          <input
            type="text"
            placeholder="⌕  חיפוש סרט, במאי..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setShowSearchDropdown(true);
            }}
            onFocus={() => setShowSearchDropdown(true)}
            className="w-full h-[36px] bg-transparent border border-[#DCD7CE] focus:border-[#141614] rounded-none px-3 text-right text-xs font-medium text-[#141614] placeholder-[#858A81] focus:outline-none transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setShowSearchDropdown(false);
              }}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#858A81] hover:text-[#141614] text-xs cursor-pointer"
            >
              ×
            </button>
          )}

          {showSearchDropdown &&
            (searchDropdownData.movies.length > 0 ||
              searchDropdownData.directors.length > 0 ||
              tmdbResults.length > 0 ||
              searchQuery.trim().length >= 2) && (
              <div className="absolute z-50 w-full mt-[1px] bg-[#F7F5F0] border border-[#B2ACA0] shadow-sm rounded-none max-h-80 overflow-y-auto">
                {searchDropdownData.movies.length > 0 && (
                  <div>
                    <div
                      className="px-3 py-1.5 border-b border-[#DCD7CE] font-mono-tech text-[9px] tracking-widest text-[#858A81] uppercase"
                      dir="ltr"
                    >
                      FILMS
                    </div>
                    {searchDropdownData.movies.map((movie) => (
                      <button
                        key={movie.id}
                        type="button"
                        onClick={() => handleMovieSelect(movie.id)}
                        className="w-full px-3 py-2 text-right hover:bg-[#EFECE4] border-b border-[#DCD7CE]/60 last:border-b-0 flex items-baseline justify-between gap-3 cursor-pointer transition-colors"
                      >
                        <span className="text-xs font-medium text-[#141614] truncate">
                          {movie.h_title}
                        </span>
                        <span
                          className="font-mono-tech text-[10px] text-[#52574F] truncate shrink-0 movie-title-en"
                          dir="ltr"
                        >
                          {movie.e_title} ({movie.year})
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {searchDropdownData.directors.length > 0 && (
                  <div>
                    <div
                      className="px-3 py-1.5 border-y border-[#DCD7CE] font-mono-tech text-[9px] tracking-widest text-[#858A81] uppercase"
                      dir="ltr"
                    >
                      DIRECTORS
                    </div>
                    {searchDropdownData.directors.map((dir) => (
                      <button
                        key={dir.nameH}
                        type="button"
                        onClick={() => handleDirectorSelect(dir.nameH)}
                        className="w-full px-3 py-2 text-right hover:bg-[#EFECE4] border-b border-[#DCD7CE]/60 last:border-b-0 flex items-baseline justify-between gap-3 cursor-pointer transition-colors"
                      >
                        <span className="text-xs font-semibold text-[#141614]">{dir.nameH}</span>
                        <span className="font-mono-tech text-[10px] text-[#858A81]">
                          {dir.count} FILMS
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {tmdbResults.length > 0 && (
                  <div>
                    <div
                      className="px-3 py-1.5 border-y border-[#DCD7CE] font-mono-tech text-[9px] tracking-widest text-[#858A81] uppercase"
                      dir="ltr"
                    >
                      NOT IN CORPUS · TMDB · {tmdbResults.length} RESULTS
                    </div>
                    {tmdbResults.map((r) => (
                      <button
                        key={r.tmdb_id}
                        type="button"
                        onClick={() => handleTmdbPick(r)}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-right hover:bg-[#EFECE4] border-b border-[#DCD7CE]/60 last:border-b-0 cursor-pointer transition-colors"
                      >
                        {r.poster_path ? (
                          <img
                            src={`${TMDB_POSTER_THUMB}${r.poster_path}`}
                            alt=""
                            className="w-[26px] h-[39px] object-cover border border-[#DCD7CE] shrink-0"
                          />
                        ) : (
                          <div className="w-[26px] h-[39px] border border-[#DCD7CE] shrink-0" />
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-semibold text-[#141614] truncate">{r.title}</div>
                          <div
                            className="font-mono-tech text-[10px] text-[#52574F] uppercase truncate"
                            dir="ltr"
                            style={{ textAlign: 'right' }}
                          >
                            {r.original_title}
                            {r.year ? ` · ${r.year}` : ''}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {searchQuery.trim().length >= 2 && (
                  <button
                    type="button"
                    onClick={() => openRequestForQuery(searchQuery.trim())}
                    className="w-full flex items-center justify-between gap-3 px-3 py-2.5 bg-[#EFECE4] hover:bg-[#E7E3D9] border-t border-[#DCD7CE] cursor-pointer transition-colors"
                  >
                    <span className="text-[11px] font-semibold text-[#141614]">
                      בקש להוסיף את «{searchQuery.trim()}» למאגר
                    </span>
                    <span className="font-mono-tech text-[10px] text-[#858A81]" dir="ltr">
                      ← REQUEST
                    </span>
                  </button>
                )}
              </div>
            )}
        </div>

        {/* DATASET METADATA */}
        <div className="flex items-center flex-wrap gap-3 max-w-full" dir="ltr">
          <div className="relative" ref={accountRef}>
            <button
              type="button"
              onClick={() => setIsAccountOpen((v) => !v)}
              aria-label="חשבון"
              aria-expanded={isAccountOpen}
              className="w-[30px] h-[30px] border border-[#DCD7CE] hover:border-[#141614] transition-colors flex items-center justify-center overflow-hidden cursor-pointer"
            >
              {me?.p ? (
                <img src={me.p} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              ) : (
                <User className={me ? 'w-4 h-4 text-[#141614]' : 'w-4 h-4 text-[#858A81]'} />
              )}
            </button>

            {isAccountOpen && (
              <div
                className="absolute z-50 top-[36px] left-0 min-w-[176px] bg-[#F7F5F0] border border-[#B2ACA0] shadow-sm"
                dir="rtl"
              >
                {me?.n && (
                  <div className="px-3 py-2 border-b border-[#DCD7CE] text-[11px] font-semibold text-[#141614] truncate">
                    {me.n}
                  </div>
                )}
                {!me && (
                  <a
                    href={`${ACCOUNT_URL}/account`}
                    className="block px-3 py-2 text-[11px] font-semibold text-[#141614] hover:bg-[#EFECE4] border-b border-[#DCD7CE]/60"
                  >
                    כניסה לחשבון
                  </a>
                )}
                <a
                  href={`${ACCOUNT_URL}/account?s=films`}
                  className="block px-3 py-2 text-[11px] text-[#141614] hover:bg-[#EFECE4] border-b border-[#DCD7CE]/60"
                >
                  הסרטים שלי
                </a>
                <a
                  href={`${ACCOUNT_URL}/account?s=rate`}
                  className="block px-3 py-2 text-[11px] text-[#141614] hover:bg-[#EFECE4] border-b border-[#DCD7CE]/60"
                >
                  דירוג אישי
                </a>
                <a
                  href={`${ACCOUNT_URL}/account?s=import`}
                  className="block px-3 py-2 text-[11px] text-[#141614] hover:bg-[#EFECE4] border-b border-[#DCD7CE]/60"
                >
                  ייבוא מועדפים
                </a>
                {me && (
                  <a
                    href={`${ACCOUNT_URL}/api/auth/logout`}
                    className="block px-3 py-2 text-[11px] text-[#858A81] hover:bg-[#EFECE4]"
                  >
                    יציאה
                  </a>
                )}
              </div>
            )}
          </div>
          {/* קישור אמיתי ולא כפתור: גוגל צריך <a href> כדי לגלות את /theory */}
          <a
            href={currentPage === 'theory' ? '/' : '/theory'}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              navigateToPage(currentPage === 'theory' ? 'home' : 'theory');
              window.scrollTo({ top: 0 });
            }}
            className="font-mono-tech text-[10px] tracking-wider text-[#141614] hover:text-[#52574F] border border-[#DCD7CE] px-2.5 py-1.5 cursor-pointer transition-colors"
            aria-pressed={currentPage === 'theory'}
          >
            {currentPage === 'theory' ? '[ חזרה לסרטים ]' : '[ מאחורי הסינון ]'}
          </a>

          <button
            type="button"
            onClick={() => setIsMobileFiltersOpen(true)}
            className="lg:hidden font-mono-tech text-[10px] tracking-wider text-[#141614] border border-[#DCD7CE] px-2 py-1.5 flex items-center gap-1.5 cursor-pointer"
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>[ FILTERS ]</span>
          </button>

          <div className="text-left font-mono-tech text-[10px] tracking-wider text-[#858A81] uppercase">
            <span className="block text-[8px] text-[#858A81]">DATABASE</span>
            <span className="text-[#141614] font-medium">{allMovies.length.toLocaleString()} FILMS</span>
          </div>
        </div>
      </header>

            {currentPage === 'theory' ? (
        <Suspense fallback={null}>
          <TheoryPage
            onBack={() => {
              navigateToPage('home');
              window.scrollTo({ top: 0 });
            }}
          />
        </Suspense>
      ) : (
      <>
      {/* MAIN GRID */}
      <main className="px-6 md:px-10 py-8 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start lg:h-full lg:items-stretch">
          {/* COLUMN 1: SIDEBAR */}
          <aside className="hidden lg:block lg:col-span-3 lg:pl-6 lg:border-l lg:border-[#DCD7CE] lg:h-full lg:overflow-y-auto">
            {renderSidebarContent()}
          </aside>

          {/* COLUMN 2: MAIN CONTENT */}
          <section className="lg:col-span-6 space-y-10 lg:h-full lg:overflow-y-auto lg:pr-2">
            {/* DIRECTOR SPECIMEN */}
            {selectedDirector && directorStats && (
              <div className="pb-10 border-b border-[#DCD7CE] space-y-8">
                <div className="flex items-baseline justify-between pb-3 border-b border-[#DCD7CE]" dir="ltr">
                  <span className="font-mono-tech text-[10px] font-semibold tracking-widest text-[#858A81] uppercase">
                    DIRECTOR SPECIMEN
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedDirector(null)}
                    className="font-mono-tech text-[10px] tracking-wider text-[#141614] hover:text-[#52574F] cursor-pointer uppercase flex items-center gap-1"
                  >
                    <ArrowLeft className="w-3 h-3" />
                    <span>ALL FILMS</span>
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row items-start gap-6">
                  {directorStats.directorE && (
                    <div className="shrink-0 w-[125px] h-[165px] border border-[#DCD7CE] bg-[#EFECE4] overflow-hidden">
                      <img
                        src={getImageUrl(`directors/${directorStats.directorE.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}.webp`)}
                        alt={directorStats.directorH}
                        className="w-full h-full object-cover"
                        loading="lazy"
                        onError={(e) => {
                          e.currentTarget.parentElement.style.display = 'none';
                        }}
                      />
                    </div>
                  )}

                  <div className="flex-1 min-w-0">
                    <h1 className="text-3xl md:text-4xl font-bold text-[#141614] leading-tight">
                      {directorStats.directorH}
                    </h1>
                    {directorStats.directorE && (
                      <h2 className="movie-title-en font-mono-tech text-xs tracking-widest text-[#52574F] uppercase mt-1" dir="ltr">
                        {directorStats.directorE}
                      </h2>
                    )}
                    <p className="font-mono-tech text-xs tracking-wider text-[#858A81] uppercase mt-2">
                      {directorStats.movieCount} FILMS IN CORPUS
                    </p>

                    <div className="mt-4 font-mono-tech text-[10px] tracking-widest text-[#52574F] flex items-center gap-2.5" dir="ltr">
                      <a
                        href={directorStats.wikiUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:text-[#141614] hover:underline"
                      >
                        WIKIPEDIA
                      </a>
                      <span>{'/'}</span>
                      <a
                        href={
                          filteredAndSortedMovies[0]?.director_nm_id
                            ? `https://www.imdb.com/name/${filteredAndSortedMovies[0].director_nm_id}/`
                            : directorStats.imdbUrl
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:text-[#141614] hover:underline"
                      >
                        IMDb
                      </a>
                      <span>{'/'}</span>
                      <a
                        href={
                          directorStats.directorE
                            ? `https://letterboxd.com/director/${directorStats.directorE
                                .toLowerCase()
                                .normalize('NFD')
                                .replace(/[\u0300-\u036f]/g, '')
                                .replace(/[^a-z0-9]+/g, '-')
                                .replace(/^-+|-+$/g, '')}/`
                            : directorStats.lbUrl
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:text-[#141614] hover:underline"
                      >
                        LETTERBOXD
                      </a>
                    </div>
                  </div>
                </div>

                {/* 3 הדיאגרמות של הבמאי */}
                <div className="pt-6 border-t border-[#DCD7CE] space-y-6">
                  <div className="flex items-baseline justify-between">
                    <span className="font-mono-tech text-[10px] tracking-widest text-[#858A81] uppercase">
                      DIRECTOR SIGNATURE DNA / 3 PILLARS
                    </span>
                    <span className="text-xs text-[#52574F]">
                      סגנון משוקלל מכלל {directorStats.movieCount} הסרטים
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-8 py-2">
                    {directorStats.pillars.map((pil) => (
                      <div key={pil.id} className="flex flex-col items-center text-center space-y-2">
                        <CircularGauge
                          value={pil.score}
                          size={96}
                          strokeWidth={2.5}
                          label={pil.index}
                        />
                        <div>
                          <span className="text-xs font-semibold text-[#141614] block">
                            {pil.title}
                          </span>
                          <span className="font-mono-tech text-[10px] text-[#858A81]">
                            ממוצע פילמוגרפי
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* KEY SIGNATURE TRAITS וכפתור פתיחת הפירוט המלא */}
                  <div className="pt-4 border-t border-[#DCD7CE]/60">
                    <div className="flex items-baseline justify-between mb-3">
                      <span className="font-mono-tech text-[10px] tracking-widest text-[#858A81] uppercase">
                        KEY SIGNATURE TRAITS
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowDirectorFullDna((prev) => !prev)}
                        className="font-mono-tech text-xs font-semibold tracking-wider text-[#141614] hover:text-[#52574F] underline cursor-pointer transition-colors"
                      >
                        {showDirectorFullDna
                          ? `הסתר את ${vectorKeys.length} הצירים המלאים  ${TOGGLE_OPEN}`
                          : `הצג את ${vectorKeys.length} הצירים המלאים  ${TOGGLE_CLOSED}`}
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-4">
                      {directorStats.topTraits.map((trait) => {
                        const val = Number(trait.avgVal ?? 1);
                        const min = trait.min ?? 1;
                        const max = trait.max ?? 10;
                        const pct = Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100));

                        return (
                          <div key={trait.key} className="space-y-1">
                            <div className="flex justify-between items-baseline text-xs">
                              <span className="text-[#141614] font-medium truncate">{trait.label}</span>
                              <span className="font-mono-tech font-semibold text-[#141614]">{val}</span>
                            </div>

                            <div className="text-[10px] text-[#858A81] flex justify-between pt-0.5" dir="ltr">
                              <span>{trait.low_label}</span>
                              <span>{trait.high_label}</span>
                            </div>

                            <div className="relative h-2 flex items-center" dir="ltr">
                              <div className="w-full h-[2px] bg-[#DCD7CE]" />
                              <div
                                className="absolute h-[2px] bg-[#141614]"
                                style={{ width: `${pct}%`, left: 0 }}
                              />
                              <div
                                className="absolute w-2 h-2 rounded-full bg-[#141614] -translate-x-1/2"
                                style={{ left: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  {/* פירוט 12 הצירים המלאים של ממוצע הבמאי (סגור בברירת מחדל) */}
                  {showDirectorFullDna && (
                    <div className="pt-6 border-t border-[#DCD7CE] space-y-8">
                      {SIDEBAR_CATEGORIES.map((cat) => {
                        const catItems = cat.keys.filter((k) => vectorKeys.includes(k)).map((k) => schemaMap[k]).filter(Boolean);
                        if (catItems.length === 0) return null;

                        return (
                          <div key={cat.id} className="space-y-4">
                            <div className="flex items-baseline gap-2 font-mono-tech text-xs text-[#858A81] pb-1 border-b border-[#DCD7CE]/60">
                              <span>{cat.index} {'/'}</span>
                              <span className="text-[#141614] font-semibold">{cat.heTitle}</span>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-5">
                              {catItems.map((item) => {
                                const val = Number(directorStats.avgDna[item.key] ?? item.min ?? 1);
                                const min = item.min ?? 1;
                                const max = item.max ?? 10;
                                const pct = Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100));

                                return (
                                  <div key={item.key} className="space-y-1.5">
                                    <div className="flex justify-between items-baseline" dir="rtl">
                                      <span className="text-xs font-medium text-[#141614]">{item.label}</span>
                                      <span className="font-mono-tech text-xs font-semibold text-[#141614]" dir="ltr">
                                        {val}
                                        <span className="text-[10px] text-[#858A81]">/{max}</span>
                                      </span>
                                    </div>

                                    <div className="flex justify-between items-center text-[10px] text-[#52574F] pt-0.5" dir="ltr">
                                      <span>{item.low_label}</span>
                                      <span>{item.high_label}</span>
                                    </div>

                                    <div className="relative h-2 flex items-center" dir="ltr">
                                      <div className="w-full h-[2px] bg-[#DCD7CE]" />
                                      <div
                                        className="absolute h-[2px] bg-[#141614]"
                                        style={{ width: `${pct}%`, left: 0 }}
                                      />
                                      <div
                                        className="absolute w-2.5 h-2.5 rounded-full bg-[#141614] -translate-x-1/2 shadow-xs"
                                        style={{ left: `${pct}%` }}
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* SELECTED FILM */}
            {selectedMovie && (
            <div className="space-y-3 lg:space-y-10">
              <div className={`pb-0 ${showFullDnaBreakdown ? 'lg:pb-10' : 'lg:pb-2'} ${showFullDnaBreakdown ? 'lg:border-b' : ''} border-[#DCD7CE] space-y-8`}>
                {/* Breadcrumbs */}
                <div className="flex items-center justify-between pb-2.5 border-b border-[#DCD7CE]" dir="ltr">
                  <div className="flex items-center gap-2 font-mono-tech text-[10px] tracking-wider text-[#858A81] uppercase truncate">
                    <button
                      type="button"
                      onClick={handleClearSelection}
                      className="hover:text-[#141614] cursor-pointer"
                    >
                      ALL FILMS
                    </button>
                    {navigationHistory.length > 0 && (
                      <>
                        <span>{'/'}</span>
                        <button
                          type="button"
                          onClick={handleGoBack}
                          className="hover:text-[#141614] cursor-pointer truncate max-w-[120px]"
                        >
                          {navigationHistory[navigationHistory.length - 1].movie.display_e ||
                            navigationHistory[navigationHistory.length - 1].movie.display_h}
                        </button>
                      </>
                    )}
                    <span>{'/'}</span>
                    <span className="text-[#141614] font-semibold truncate max-w-[140px]">
                      {selectedMovie.movie.display_e || selectedMovie.movie.display_h}
                    </span>
                  </div>

                  <div className="flex items-center gap-4">
                    {navigationHistory.length > 0 && (
                      <button
                        type="button"
                        onClick={handleGoBack}
                        className="font-mono-tech text-[10px] tracking-wider text-[#141614] hover:text-[#52574F] cursor-pointer uppercase flex items-center gap-1"
                      >
                        <ArrowRight className="w-3 h-3" />
                        <span>PREVIOUS</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleClearSelection}
                      className="font-mono-tech text-[10px] tracking-wider text-[#858A81] hover:text-[#141614] cursor-pointer uppercase"
                    >
                      [ CLOSE ]
                    </button>
                  </div>
                </div>

                {/* פרטי הסרט */}
                <div className="flex flex-col sm:flex-row gap-8 items-start">
                  <div className="shrink-0">
                    <img
                      src={getImageUrl(selectedMovie.movie.local_poster)}
                      alt={selectedMovie.movie.display_h}
                      className="w-[175px] h-[260px] object-cover border border-[#DCD7CE]"
                      onError={handleImgError}
                    />
                  </div>

                  <div className="flex-1 min-w-0 flex flex-col justify-between self-stretch">
                    <div>
                      <div className="flex items-center gap-3">
                        <h1 className="text-3xl md:text-[34px] font-semibold text-[#141614] leading-tight tracking-tight">
                          {selectedMovie.movie.display_h}
                        </h1>
                      </div>
                      {selectedMovie.movie.display_e && (
                        <h2
                          className="movie-title-en font-mono-tech text-xs tracking-widest text-[#52574F] uppercase mt-1"
                          dir="ltr"
                        >
                          {selectedMovie.movie.display_e}
                        </h2>
                      )}

                      <div className="mt-4 flex items-baseline gap-2 text-xs text-[#52574F]">
                        <span className="font-mono-tech text-[#141614]">{selectedMovie.movie.year}</span>
                        <span>·</span>
                        <span>במאי:</span>
                        <button
                          type="button"
                          onClick={() => handleDirectorSelect(selectedMovie.movie.display_dir)}
                          className="text-[#141614] font-medium underline hover:no-underline cursor-pointer"
                        >
                          {selectedMovie.movie.display_dir}
                        </button>
                      </div>

                      {selectedMovie.movie.themes && selectedMovie.movie.themes.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5" dir="rtl">
                          {selectedMovie.movie.themes.map((t) => (
                            <span key={t} className="text-[11px] px-2 py-0.5 border border-[#DCD7CE] text-[#52574F]">
                              {THEME_TRANSLATIONS[t] || t}
                            </span>
                          ))}
                        </div>
                      )}

                      {selectedMovie.movie.description && (
                        <p
                          dir="auto"
                          className="mt-4 text-[13px] font-normal text-[#141614] leading-relaxed max-w-xl"
                        >
                          {selectedMovie.movie.description}
                        </p>
                      )}
                    </div>

                    <div className={`mt-6 pt-4 lg:border-t-0 lg:pt-0 border-t border-[#DCD7CE] flex flex-wrap items-center justify-between gap-4 text-xs`}>
                      {((selectedMovie.movie.oscar_wins ?? 0) > 0 ||
                        (selectedMovie.movie.oscar_nominations ?? 0) > 0) && (
                        <div className="font-mono-tech text-[10px] tracking-wider text-[#C5A059] uppercase flex items-center gap-1.5">
                          <span className="font-bold">★ OSCAR</span>
                          <span>
                            {selectedMovie.movie.oscar_wins ?? 0} WINS ·{' '}
                            {selectedMovie.movie.oscar_nominations ?? 0} NOM.
                          </span>
                        </div>
                      )}

                      <div
                        className="font-mono-tech text-[10px] tracking-widest text-[#858A81] flex items-center gap-2 mr-auto"
                        dir="ltr"
                      >
                        {selectedMovie.movie.wiki_url && (
                          <a
                            href={selectedMovie.movie.wiki_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:text-[#141614] transition-colors"
                          >
                            WIKI
                          </a>
                        )}
                        {selectedMovie.movie.wiki_url &&
                          (selectedMovie.movie.imdb_id ||
                            selectedMovie.movie.orig_id?.startsWith('tt')) && <span>·</span>}
                        {(selectedMovie.movie.imdb_id ||
                          selectedMovie.movie.orig_id?.startsWith('tt')) && (
                          <>
                            <a
                              href={`https://letterboxd.com/imdb/${
                                selectedMovie.movie.imdb_id || selectedMovie.movie.orig_id
                              }/`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="hover:text-[#141614] transition-colors"
                            >
                              LETTERBOXD
                            </a>
                            <span>·</span>
                            <a
                              href={`https://www.imdb.com/title/${
                                selectedMovie.movie.imdb_id || selectedMovie.movie.orig_id
                              }/`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="hover:text-[#141614] transition-colors"
                            >
                              IMDb
                            </a>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-3 lg:space-y-0">
                {/* גרפי הקטגוריות (2 העיגולים) הוסרו מהתצוגה. החישוב categoryPillars נשמר למעלה לשימוש עתידי (אשכולות). במחשב: כפתור פתיחת 12 הצירים */}
                <div className="hidden lg:block mt-6">
                  <button
                    type="button"
                    onClick={() => setShowFullDnaBreakdown((prev) => !prev)}
                    aria-expanded={showFullDnaBreakdown}
                    className="w-full flex items-center justify-between gap-3 px-4 py-3 border border-[#DCD7CE] text-right cursor-pointer hover:bg-[#EFECE4] transition-colors"
                    dir="rtl"
                  >
                    <span className="text-xs font-semibold text-[#141614]">
                      {showFullDnaBreakdown ? AXES_BUTTON_HIDE(vectorKeys.length) : AXES_BUTTON_SHOW(vectorKeys.length)}
                    </span>
                    <span className="font-mono-tech text-xs text-[#141614] shrink-0" dir="ltr">
                      {showFullDnaBreakdown ? `[ ${TOGGLE_OPEN} ]` : `[ ${TOGGLE_CLOSED} ]`}
                    </span>
                  </button>
                </div>

                {/* מובייל: אקורדיון סגור לציוני הסרט עצמו (12 הצירים). במחשב: הכפתור "הצג את 12 הצירים" */}
                <button
                  type="button"
                  onClick={() => setIsAxesOpen((prev) => !prev)}
                  aria-expanded={isAxesOpen}
                  className="lg:hidden w-full flex items-center justify-between gap-3 px-4 py-3 border border-[#DCD7CE] text-right cursor-pointer hover:bg-[#EFECE4] transition-colors"
                  dir="rtl"
                >
                  <span className="text-xs font-semibold text-[#141614]">{vectorKeys.length} הצירים של הסרט</span>
                  <span className="font-mono-tech text-xs text-[#141614] shrink-0" dir="ltr">
                    {isAxesOpen ? `[ ${TOGGLE_OPEN} ]` : `[ ${TOGGLE_CLOSED} ]`}
                  </span>
                </button>

                {/* פירוט מלא של 12 הצירים בתצורה תואמת לסרגל הצד */}
                  <div className={`${isAxesOpen ? 'block' : 'hidden'} ${showFullDnaBreakdown ? 'lg:block' : 'lg:hidden'} lg:mt-8 pt-6 border-t border-[#DCD7CE] space-y-8 ${selectedMovie.movie.dnaReady ? '' : 'opacity-30'}`}>
                    {!selectedMovie.movie.dnaReady && (
                      <div className="font-mono-tech text-[10px] tracking-[0.2em] text-[#858A81] uppercase animate-pulse">
                        LOADING DNA PROFILE
                      </div>
                    )}
                    {SIDEBAR_CATEGORIES.map((cat) => {
                      const catItems = cat.keys.filter((k) => vectorKeys.includes(k)).map((k) => schemaMap[k]).filter(Boolean);
                      if (catItems.length === 0) return null;

                      return (
                        <div key={cat.id} className="space-y-4">
                          <div className="flex items-baseline gap-2 font-mono-tech text-xs text-[#858A81] pb-1 border-b border-[#DCD7CE]/60">
                            <span>{cat.index} {'/'}</span>
                            <span className="text-[#141614] font-semibold">{cat.heTitle}</span>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-5">
                            {catItems.map((item) => {
                              const val = Number(selectedMovie.movie[item.key] ?? item.min ?? 1);
                              const min = item.min ?? 1;
                              const max = item.max ?? 10;
                              const pct = Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100));

                              return (
                                <div key={item.key} className="space-y-1.5">
                                  <div className="flex justify-between items-baseline" dir="rtl">
                                    <span className="text-xs font-medium text-[#141614]">{item.label}</span>
                                    <span className="font-mono-tech text-xs font-semibold text-[#141614]" dir="ltr">
                                      {Number.isInteger(val) ? val : val.toFixed(1)}
                                      <span className="text-[10px] text-[#858A81]">/{max}</span>
                                    </span>
                                  </div>

                                  <div className="flex justify-between items-center text-[10px] text-[#52574F] pt-0.5" dir="ltr">
                                    <span>{item.low_label}</span>
                                    <span>{item.high_label}</span>
                                  </div>

                                  <div className="relative h-2 flex items-center" dir="ltr">
                                    <div className="w-full h-[2px] bg-[#DCD7CE]" />
                                    <div
                                      className="absolute h-[2px] bg-[#141614]"
                                      style={{ width: `${pct}%`, left: 0 }}
                                    />
                                    <div
                                      className="absolute w-2.5 h-2.5 rounded-full bg-[#141614] -translate-x-1/2 shadow-xs"
                                      style={{ left: `${pct}%` }}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}

                    {selectedMovie.movie.trigger_warnings && selectedMovie.movie.trigger_warnings.length > 0 && (
                      <div className="space-y-4">
                        <div className="flex items-baseline gap-2 font-mono-tech text-xs text-[#858A81] pb-1 border-b border-[#DCD7CE]/60">
                          <span>03 {'/'}</span>
                          <span className="text-[#141614] font-semibold">מסנני סף וצפייה</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5" dir="rtl">
                          {selectedMovie.movie.trigger_warnings.map((t) => (
                            <span key={t} className="text-[11px] px-2 py-0.5 border border-[#141614] text-[#141614]">
                              {TRIGGER_TAG_LABELS[t] || t}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {RATING_SUGGESTIONS_ENABLED && (
                      <div dir="rtl">
                        <button
                          type="button"
                          onClick={() => setIsSuggestOpen(true)}
                          className="text-[11px] underline underline-offset-2 text-[#52574F] hover:text-[#141614] cursor-pointer"
                        >
                          {SUGGEST_BUTTON_LABEL}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

            {/* פאנל פירוט ההשוואה - סגור כברירת מחדל */}
            {selectedMovie && matchAnalysisData && (
              <div className="lg:hidden border border-[#DCD7CE]">
                <button
                  type="button"
                  onClick={() => setIsComparePanelOpen((prev) => !prev)}
                  aria-expanded={isComparePanelOpen}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3 text-right cursor-pointer hover:bg-[#EFECE4] transition-colors"
                  dir="rtl"
                >
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-[#141614]">{COMPARE_PANEL_TITLE}</span>
                    <span className="block text-[10px] text-[#858A81] truncate">
                      מושווה כעת: {matchAnalysisData.targetMovie.display_h}
                      {isDesktop ? '' : matchAnalysisData.targetMovie.comparisonSource === 'origin' ? COMPARE_ORIGIN_SUFFIX : COMPARE_FALLBACK_SUFFIX}
                    </span>
                  </span>
                  <span className="flex items-center gap-3 shrink-0">
                    {!isComparePanelOpen && <MiniGauge value={matchAnalysisData.targetMovie.matchScore ?? 0} />}
                    <span className="font-mono-tech text-xs text-[#141614]" dir="ltr">
                      {isComparePanelOpen ? `[ ${TOGGLE_OPEN} ]` : `[ ${TOGGLE_CLOSED} ]`}
                    </span>
                  </span>
                </button>
                {isComparePanelOpen && (
                  <div className="px-4 pb-4 pt-2 border-t border-[#DCD7CE]">
                    {renderMatchAnalysisBody()}
                  </div>
                )}
              </div>
            )}

            </div>
            )}

            {/* שורות מצב רוח — סקשן בית מעל הקטלוג */}
            {!selectedMovie && !selectedDirector && currentPage === 'home' && !hasActiveFilters && (
              <div className="pb-12 mb-20 border-b border-[#DCD7CE]">
                <MoodRows
                  movieById={movieIndexRef.current}
                  fetchRow={fetchRowWithPrefetch}
                  getImageUrl={getImageUrl}
                  onImgError={handleImgError}
                  onSelect={handleMovieSelect}
                />
              </div>
            )}

            {/* MOVIE GRID */}
            <div className="space-y-6">
              {!selectedMovie && !selectedDirector && (
                <h2 className="text-base md:text-[20px] font-bold tracking-tight text-[#141614]">
                  כל הסרטים
                </h2>
              )}
              <div className="flex items-baseline justify-between pb-3 border-b border-[#DCD7CE]" dir="ltr">
                <span className="font-mono-tech text-[10px] tracking-widest text-[#858A81] uppercase">
                  {selectedMovie ? 'SIMILAR FILMS' : selectedDirector ? 'DIRECTOR CATALOG' : 'CATALOG'}
                </span>
                <span className="font-mono-tech text-[10px] tracking-wider text-[#52574F] flex items-center gap-2">
                  {rankLoading && (
                    <span className="text-[#858A81] animate-pulse uppercase" data-testid="rank-loading">
                      UPDATING
                    </span>
                  )}
                  {selectedMovie && !isDesktop ? SIMILAR_HEADER_HINT : `${listTotal} ENTRIES`}
                </span>
              </div>

              {filteredAndSortedMovies.length === 0 ? (
                <div className="py-20 text-center">
                  <p className="font-mono-tech text-xs tracking-wider text-[#141614] uppercase">
                    NO FILMS MATCH THE CURRENT PROFILE
                  </p>
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="mt-4 font-mono-tech text-xs tracking-wider text-[#52574F] hover:text-[#141614] underline cursor-pointer uppercase"
                  >
                    RESET ALL FILTERS
                  </button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-x-6 gap-y-10">
                    {visibleMovies.map((movie, idx) => {
                      const indexStr = String(idx + 1).padStart(2, '0');
                      const isCompared = selectedMovie && comparisonMovie?.id === movie.id;

                      return (
                        <FilmCard
                          key={movie.id}
                          movie={movie}
                          indexLabel={indexStr}
                          isCompared={isCompared}
                          showCompare={!!selectedMovie}
                          matchScore={selectedMovie ? movie.matchScore : null}
                          onSelect={() => handleMovieSelect(movie.id)}
                          onMouseEnter={isDesktop ? () => setHoveredMovieId(movie.id) : undefined}
                          onMouseLeave={isDesktop ? () => setHoveredMovieId(null) : undefined}
                          onCompare={() => setPinnedComparisonMovie(movie)}
                          getImageUrl={getImageUrl}
                          onImgError={handleImgError}
                        />
                      );
                    })}
                  </div>

                  {visibleMovies.length < filteredAndSortedMovies.length && (
                    <div ref={catalogSentinelRef} className="h-1" aria-hidden="true" />
                  )}

                  <div className="pt-12 border-t border-[#DCD7CE] text-center space-y-2">
                    <div className="font-mono-tech text-[10px] tracking-widest text-[#858A81] uppercase">
                      {visibleMovies.length} OF {listTotal}
                    </div>

                    {rank && !rank.done ? (
                      <>
                        <div ref={sentinelRef} className="h-1" aria-hidden="true" />
                        <button
                          type="button"
                          onClick={loadMoreRank}
                          className="font-mono-tech text-xs tracking-wider text-[#141614] hover:text-[#52574F] underline cursor-pointer uppercase"
                        >
                          {rankMore ? 'LOADING' : 'LOAD MORE FILMS'}{' '}
                          <span className="normal-case">{TOGGLE_CLOSED}</span>
                        </button>
                      </>
                    ) : (
                      <div className="font-mono-tech text-[10px] tracking-widest text-[#858A81] uppercase">
                        END OF CATALOG
                      </div>
                    )}

                    <div className="pt-3">
                      <button
                        type="button"
                        onClick={() => openRequestForQuery('')}
                        className="inline-block text-[11px] font-medium text-[#141614] border-b border-[#B2ACA0] hover:border-[#141614] cursor-pointer transition-colors"
                      >
                        בקש להוסיף סרט למאגר
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </section>

          {/* COLUMN 3: MATCH ANALYSIS (האדום היחיד במערכת נמצא כאן) */}
          <aside className={`${selectedMovie ? 'hidden lg:block ' : ''}lg:col-span-3 lg:pr-6 lg:border-r lg:border-[#DCD7CE] space-y-8 lg:h-full lg:overflow-y-auto`}>
            <div className="pb-4 border-b border-[#DCD7CE]">
              <h2 className="font-mono-tech text-xs font-semibold tracking-[0.14em] text-[#141614] uppercase">
                MATCH ANALYSIS
              </h2>
              <p className="font-mono-tech text-[10px] tracking-[0.12em] text-[#858A81] mt-0.5 uppercase">
                DIAGNOSTIC SPECIMEN
              </p>
            </div>

            {selectedMovie && matchAnalysisData ? (
              renderMatchAnalysisBody()
            ) : (
              <div className="space-y-4 font-mono-tech text-[10px] text-[#858A81]" dir="ltr">
                <div className="border-t border-[#DCD7CE] space-y-1.5">
                  <div className="flex justify-between">
                    <span>CORPUS</span>
                    <span className="text-[#141614]">{allMovies.length} FILMS</span>
                  </div>
                  <div className="flex justify-between">
                    <span>DIMENSIONS</span>
                    <span className="text-[#141614]">{vectorSchema.length} AXES</span>
                  </div>
                  <div className="flex justify-between">
                    <span>SCALING</span>
                    <span className="text-[#141614]">Z-SCORE / P40</span>
                  </div>
                </div>
              </div>
            )}
          </aside>
        </div>
      </main>

      </>
      )}

      {/* MOBILE DRAWER */}
      {isMobileFiltersOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-black/40 flex justify-end">
          <div className="w-full max-w-[320px] bg-[#F7F5F0] border-r border-[#DCD7CE] h-full overflow-y-auto p-6">
            <div className="flex items-center justify-end pb-3 mb-6 border-b border-[#DCD7CE]" dir="ltr">
              <button
                type="button"
                onClick={() => setIsMobileFiltersOpen(false)}
                className="text-[#858A81] hover:text-[#141614] p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderSidebarContent()}
            <div className="sticky bottom-0 -mx-6 px-6 pt-4 pb-4 mt-6 border-t border-[#DCD7CE] bg-[#F7F5F0]">
              <button
                type="button"
                onClick={() => setIsMobileFiltersOpen(false)}
                className="w-full bg-[#141614] text-[#F7F5F0] text-[13px] font-medium py-2.5 cursor-pointer"
              >
                הצג {filteredAndSortedMovies.length} סרטים
              </button>
            </div>
          </div>
        </div>
      )}

      <Suspense fallback={null}>
      {isSuggestOpen && !!selectedMovie && (
      <RatingSuggestionModal
        key={selectedMovie.movie.id}
        isOpen
        onClose={() => setIsSuggestOpen(false)}
        movie={selectedMovie.movie}
        schema={schema}
      />
      )}

      {/* FILM REQUEST MODALS */}
      {requestOpen && (
      <FilmRequestModal
        isOpen={requestOpen}
        onClose={() => {
          setRequestOpen(false);
          setRequestFilm(null);
          setRequestQuery('');
        }}
        initialFilm={requestFilm}
        initialQuery={requestQuery}
        allMovies={allMovies}
        onOpenCorpus={(movie) => setCorpusTarget(movie)}
      />
      )}

      {corpusTarget && (
      <InCorpusModal
        movie={corpusTarget}
        onClose={() => setCorpusTarget(null)}
        onOpenMovie={(movie) => {
          setCorpusTarget(null);
          handleMovieSelect(movie.id);
        }}
      />
      )}

      {/* WEIGHTS MODAL */}
      {isSettingsOpen && (
      <WeightsSettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        schema={vectorSchema}
        weights={weights}
        setWeights={setWeights}
        onReset={() => setWeights(DEFAULT_WEIGHTS)}
      />
      )}
      </Suspense>

      {showBackToTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label="חזרה למעלה"
          className="fixed bottom-6 left-6 z-40 flex items-center gap-1.5 border border-[#DCD7CE] bg-[#F7F5F0] px-3 py-2 font-mono-tech text-[10px] tracking-wider text-[#52574F] hover:border-[#141614] hover:text-[#141614] cursor-pointer"
        >
          <ArrowUp className="w-3 h-3" />
          <span>TOP</span>
        </button>
      )}

      {/* הודעת Turnstile — Cloudflare דורשת ליידע את המשתמשים בשימוש בו */}
      <footer
        dir="rtl"
        className="max-w-[1400px] mx-auto px-6 pt-4 pb-10 text-[10px] leading-relaxed text-[#858A81]"
      >
        האתר מוגן באמצעות Cloudflare Turnstile כדי למנוע שימוש אוטומטי.
        השימוש כפוף ל
        <a
          href="https://www.cloudflare.com/privacypolicy/"
          target="_blank"
          rel="noreferrer"
          className="underline hover:text-[#141614]"
        >
          מדיניות הפרטיות
        </a>
        {' ול'}
        <a
          href="https://www.cloudflare.com/website-terms/"
          target="_blank"
          rel="noreferrer"
          className="underline hover:text-[#141614]"
        >
          תנאי השירות
        </a>
        {' של Cloudflare.'}
      </footer>
    </div>
  );
}

export default App;
