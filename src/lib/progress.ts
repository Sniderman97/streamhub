import type { LibraryEntry } from '../types';

export interface Position {
  season: number;
  episode: number;
  /** true when there is nothing left to watch. */
  finished: boolean;
}

/**
 * The episode after (season, episode). `seasons` is episodes-per-season, season 1 first.
 * Without season data we just count up within the season.
 */
export function nextEpisode(seasons: number[] | undefined, season: number, episode: number): Position {
  if (!seasons?.length) return { season, episode: episode + 1, finished: false };
  const inSeason = seasons[season - 1] ?? 0;
  if (episode < inSeason) return { season, episode: episode + 1, finished: false };
  // Skip any empty (unaired) seasons.
  for (let s = season + 1; s <= seasons.length; s++) {
    if ((seasons[s - 1] ?? 0) > 0) return { season: s, episode: 1, finished: false };
  }
  return { season, episode, finished: true };
}

/** How far through the whole show the next-up episode is, 0..1. Undefined without season data. */
export function showProgress(seasons: number[] | undefined, season: number, episode: number): number | undefined {
  if (!seasons?.length) return undefined;
  const total = seasons.reduce((sum, n) => sum + n, 0);
  if (!total) return undefined;
  const before = seasons.slice(0, season - 1).reduce((sum, n) => sum + n, 0) + (episode - 1);
  return Math.min(1, Math.max(0, before / total));
}

export function episodeLabel(entry: Pick<LibraryEntry, 'season' | 'episode' | 'title'>): string {
  return entry.title.mediaType === 'tv' ? `S${entry.season} · E${entry.episode}` : 'Movie';
}
