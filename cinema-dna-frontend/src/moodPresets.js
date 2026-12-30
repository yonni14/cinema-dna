/**
 * Mood rows — "cinema by mood" rails on the home page.
 *
 * Two things are deliberately separate:
 *
 * 1. Which films belong to a row (objective). A preset is a synthetic target
 *    profile in native axis units, a weight per axis (0 = ignored) and optional
 *    hard filters on the threshold fields. Scoring is the site's own maths, the
 *    same one engine.js uses: per-axis z-scores over the corpus, weighted
 *    Manhattan distance to the target, sim = 100*exp(-0.42*(d/p40)^1.3) where
 *    p40 is the 40th percentile of distances inside the row's pool. A film is in
 *    the row when it passes the filters and scores sim >= 80.
 *
 * 2. The order inside a row (personal). Films from MODERN_FROM_YEAR onward come
 *    first, older films trail after them, and each of the two groups is ordered
 *    by weighted Manhattan distance to PERSONAL_PROFILE. This is a priority,
 *    not a filter: every film that belongs to the row stays in it.
 *
 * The eight presets and their validated list sizes (22-76 films) were checked on
 * the live 1,870-film corpus; see the mood-presets report.
 */

import { DEFAULT_WEIGHTS } from './engine';

// A rail starts with this many films and appends ROW_CHUNK more as the visitor
// scrolls sideways, until the row's full membership is exhausted.
export const ROW_INITIAL = 24;
export const ROW_CHUNK = 24;

// Films from this year onward come first inside every row.
export const MODERN_FROM_YEAR = 1990;

const FIVE_SCALE = new Set(['violence_level', 'sexuality_level']);

/**
 * STAND-IN personal profile, in native axis units (1-10, or 1-5 for the two
 * whole-film axes). Built from the visitor's ten most recent public Letterboxd
 * ratings (six of which are in the corpus), each weighted by rating minus 3 and
 * mapped into the corpus z-space — the same construction a real profile uses.
 *
 * It is a placeholder, not the visitor's actual taste: the pairwise comparisons
 * that make up the real profile have not been imported yet. Swap this object for
 * the real centered profile when it exists; nothing else here has to change.
 */
export const PERSONAL_PROFILE = {
  chamber_intimacy: 6.4,
  emotional_restraint: 5.3,
  plot_vs_mood: 4.4,
  raw_vs_stylized: 5.8,
  emotional_warmth: 3.0,
  psychological_depth: 8.1,
  irony_and_satire: 3.5,
  ambiguity_level: 6.2,
  grounded_vs_surreal: 2.3,
  emotional_heaviness: 7.5,
  violence_level: 2.5,
  sexuality_level: 2.4,
  cognitive_effort: 5.6,
  closing_resonance: 7.3,
};

export const PERSONAL_PROFILE_IS_STAND_IN = true;

// Hard filters read the processed movie: peak_violence_threshold lives on the
// movie, the axis scores live in movie.dna. A missing peak threshold counts as 0
// for the "at least" filters (the film is not in the row) and as 0 for the
// "at most" filters (it is not excluded for a value we do not have).
const peakViolence = (m) => (m.peak_violence_threshold == null ? 0 : m.peak_violence_threshold);
const axis = (m, key) => Number(m.dna?.[key] ?? 0);

export const MOOD_PRESETS = [
  {
    name: 'קליל ומנחם',
    target: { emotional_heaviness: 2, closing_resonance: 2, emotional_warmth: 9, cognitive_effort: 3, plot_vs_mood: 3, violence_level: 1, sexuality_level: 1, irony_and_satire: 5, ambiguity_level: 3 },
    weights: { emotional_heaviness: 2.0, closing_resonance: 2.0, emotional_warmth: 1.5, cognitive_effort: 1.2, plot_vs_mood: 1.0, violence_level: 0.8, sexuality_level: 0.5, ambiguity_level: 0.4 },
    filter: (m) => peakViolence(m) <= 2 && axis(m, 'closing_resonance') <= 4 && axis(m, 'cognitive_effort') <= 5,
  },
  {
    name: 'עמוק ומרגש',
    target: { psychological_depth: 9, emotional_warmth: 7, emotional_heaviness: 8, emotional_restraint: 6, cognitive_effort: 7, closing_resonance: 7, irony_and_satire: 3 },
    weights: { psychological_depth: 2.0, emotional_warmth: 1.5, emotional_heaviness: 1.2, cognitive_effort: 1.0, closing_resonance: 1.0, irony_and_satire: 0.6 },
    filter: (m) => axis(m, 'cognitive_effort') >= 5,
  },
  {
    name: 'מתח ומותחן',
    target: { plot_vs_mood: 2, emotional_restraint: 3, violence_level: 4, ambiguity_level: 4, grounded_vs_surreal: 3, cognitive_effort: 5, emotional_warmth: 4, emotional_heaviness: 7 },
    weights: { plot_vs_mood: 2.0, emotional_restraint: 1.2, violence_level: 1.0, ambiguity_level: 0.8, cognitive_effort: 0.6, grounded_vs_surreal: 0.5 },
    filter: (m) => peakViolence(m) >= 3 && axis(m, 'plot_vs_mood') <= 3,
  },
  {
    name: 'אירוני ומשועשע',
    target: { irony_and_satire: 9, emotional_warmth: 6, emotional_heaviness: 4, ambiguity_level: 5, cognitive_effort: 5, closing_resonance: 4, emotional_restraint: 5 },
    weights: { irony_and_satire: 2.5, emotional_warmth: 0.8, emotional_heaviness: 0.8, closing_resonance: 0.8, cognitive_effort: 0.6 },
    filter: (m) => axis(m, 'irony_and_satire') >= 7,
  },
  {
    name: 'אפל ומטריד',
    target: { emotional_heaviness: 9, closing_resonance: 9, psychological_depth: 8, emotional_warmth: 3, ambiguity_level: 7, cognitive_effort: 7, grounded_vs_surreal: 4 },
    weights: { emotional_heaviness: 2.0, closing_resonance: 2.0, emotional_warmth: 1.2, psychological_depth: 1.0, ambiguity_level: 0.6 },
    filter: (m) => axis(m, 'closing_resonance') >= 7 && axis(m, 'emotional_heaviness') >= 7,
  },
  {
    name: 'יפה ומסוגנן',
    target: { raw_vs_stylized: 9, chamber_intimacy: 6, ambiguity_level: 6, cognitive_effort: 5, plot_vs_mood: 6, emotional_restraint: 7 },
    weights: { raw_vs_stylized: 2.5, chamber_intimacy: 1.0, ambiguity_level: 0.6, plot_vs_mood: 0.6, emotional_restraint: 0.6 },
    filter: (m) => axis(m, 'raw_vs_stylized') >= 7,
  },
  {
    name: 'איטי ומדיטטיבי',
    target: { plot_vs_mood: 9, emotional_restraint: 8, cognitive_effort: 8, emotional_heaviness: 6, ambiguity_level: 7, chamber_intimacy: 6 },
    weights: { plot_vs_mood: 2.5, emotional_restraint: 1.2, cognitive_effort: 1.2, ambiguity_level: 0.6 },
    filter: (m) => axis(m, 'plot_vs_mood') >= 7 && axis(m, 'cognitive_effort') >= 6,
  },
  {
    name: 'רומנטי ונוגע',
    target: { emotional_warmth: 9, sexuality_level: 3, emotional_heaviness: 5, emotional_restraint: 5, closing_resonance: 4, psychological_depth: 7 },
    weights: { emotional_warmth: 2.5, sexuality_level: 0.8, closing_resonance: 0.8, psychological_depth: 0.8 },
    filter: (m) => axis(m, 'emotional_warmth') >= 7,
  },
];

// Minimum similarity for a film to belong to a row.
export const MOOD_SIM_CUTOFF = 80;

const defaultTarget = (key) => (FIVE_SCALE.has(key) ? 3 : 5);

/** Corpus means and standard deviations, exactly as engine.processRawMovies does them. */
function axisStats(movies, keys) {
  const n = movies.length;
  const means = keys.map((k) => movies.reduce((sum, m) => sum + Number(m.dna?.[k] ?? defaultTarget(k)), 0) / n);
  const stds = keys.map((k, j) => {
    const variance = movies.reduce((sum, m) => {
      const d = Number(m.dna?.[k] ?? defaultTarget(k)) - means[j];
      return sum + d * d;
    }, 0) / n;
    return Math.sqrt(variance) || 1;
  });
  return { means, stds };
}

/**
 * Build every mood row from the processed corpus.
 * Returns [{ name, films: [movie, ...] }] with the row's full membership, already
 * in order, skipping rows with no films. The component decides how much of that
 * list it renders and appends the rest as the rail is scrolled.
 */
export function buildMoodRows(movies, options = {}) {
  const { profile = PERSONAL_PROFILE } = options;
  if (!movies || movies.length === 0) return [];

  const keys = movies[0].zKeys || Object.keys(DEFAULT_WEIGHTS);
  const { means, stds } = axisStats(movies, keys);

  // Personal profile in the corpus z-space.
  const profileZ = keys.map((k, j) => (Number(profile[k] ?? defaultTarget(k)) - means[j]) / stds[j]);
  const tasteWeights = keys.map((k) => DEFAULT_WEIGHTS[k] ?? 0);

  const rows = [];
  for (const preset of MOOD_PRESETS) {
    const targetZ = keys.map((k, j) => (Number(preset.target[k] ?? defaultTarget(k)) - means[j]) / stds[j]);
    const weights = keys.map((k) => preset.weights[k] ?? 0);

    const pool = movies.filter((m) => preset.filter(m));
    if (pool.length === 0) continue;

    const dists = [];
    const scored = pool.map((movie) => {
      let dist = 0;
      for (let j = 0; j < keys.length; j += 1) {
        const w = weights[j];
        if (w <= 0) continue;
        dist += w * Math.abs(targetZ[j] - movie.zVector[j]);
      }
      if (dist > 0) dists.push(dist);
      return { movie, dist };
    });

    dists.sort((a, b) => a - b);
    const scale = dists[Math.floor(dists.length * 0.4)] || 1;

    const inRow = [];
    for (const item of scored) {
      const sim = 100 * Math.exp(-0.42 * Math.pow(item.dist / scale, 1.3));
      if (sim < MOOD_SIM_CUTOFF) continue;
      let taste = 0;
      for (let j = 0; j < keys.length; j += 1) {
        const w = tasteWeights[j];
        if (w <= 0) continue;
        taste += w * Math.abs(profileZ[j] - item.movie.zVector[j]);
      }
      inRow.push({ movie: item.movie, taste });
    }

    inRow.sort((a, b) => {
      const aModern = (a.movie.year || 0) >= MODERN_FROM_YEAR ? 0 : 1;
      const bModern = (b.movie.year || 0) >= MODERN_FROM_YEAR ? 0 : 1;
      if (aModern !== bModern) return aModern - bModern;
      return a.taste - b.taste;
    });

    const films = inRow.map((item) => item.movie);
    if (films.length > 0) rows.push({ name: preset.name, films });
  }
  return rows;
}
