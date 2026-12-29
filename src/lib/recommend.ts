import type { Title } from '../types';

/**
 * Local recommendations. The hub remembers which titles you open and play (on this device
 * only) and uses that to work out what you're into: which titles to ask "more like this"
 * about, and which genres to favour when ranking the answers.
 */

/** One title the user has shown interest in. */
export interface Interest {
  title: Title;
  /** Accumulated interest: opening details adds a little, playing adds more. */
  score: number;
  /** Last interaction, ms since epoch. */
  at: number;
}

const DAY = 86_400_000;
/** Interest halves every 30 days, so the list follows current taste. */
const HALF_LIFE_DAYS = 30;

export function weight(interest: Interest, now = Date.now()): number {
  const ageDays = Math.max(0, now - interest.at) / DAY;
  return interest.score * 0.5 ** (ageDays / HALF_LIFE_DAYS);
}

/** The titles that best represent current taste; these seed the "more like this" lookups. */
export function topSeeds(interests: Interest[], count = 4, now = Date.now()): Interest[] {
  return [...interests].sort((a, b) => weight(b, now) - weight(a, now)).slice(0, count);
}

/** How much the user leans toward each genre, scaled so the favourite is 1. */
export function genreAffinity(interests: Interest[], now = Date.now()): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const interest of interests) {
    for (const genre of interest.title.genres ?? []) {
      totals[genre] = (totals[genre] ?? 0) + weight(interest, now);
    }
  }
  const max = Math.max(0, ...Object.values(totals));
  if (!max) return {};
  return Object.fromEntries(Object.entries(totals).map(([genre, total]) => [genre, total / max]));
}

export interface Candidate {
  title: Title;
  /** Summed weight of the seeds that led to this title (0 when it came from the general pool). */
  seedWeight: number;
}

/**
 * Order candidates by how well they fit: titles suggested by several strong seeds first,
 * then genre fit, with popularity as a tie-breaker. Drops anything in `exclude` and duplicates.
 */
export function rank(candidates: Candidate[], affinity: Record<string, number>, exclude: Set<string>): Title[] {
  const merged = new Map<string, Candidate>();
  for (const candidate of candidates) {
    if (exclude.has(candidate.title.key)) continue;
    const seen = merged.get(candidate.title.key);
    if (seen) seen.seedWeight += candidate.seedWeight;
    else merged.set(candidate.title.key, { ...candidate });
  }
  const maxSeed = Math.max(1e-9, ...[...merged.values()].map((c) => c.seedWeight));
  const maxPopularity = Math.max(1e-9, ...[...merged.values()].map((c) => c.title.popularity ?? 0));

  const fit = (c: Candidate) => {
    const genres = c.title.genres ?? [];
    const genreFit = genres.length ? genres.reduce((sum, g) => sum + (affinity[g] ?? 0), 0) / genres.length : 0;
    return (c.seedWeight / maxSeed) * 2 + genreFit + ((c.title.popularity ?? 0) / maxPopularity) * 0.25;
  };

  return [...merged.values()].sort((a, b) => fit(b) - fit(a)).map((c) => c.title);
}
