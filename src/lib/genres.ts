import type { MediaType } from '../types';

/**
 * The hub's genre shelves, mapped onto TMDB's genre ids. TMDB uses different lists for
 * movies and TV (TV has no "Horror" or "Thriller", for instance), so some shelves are
 * movies-only or shows-only.
 */
export interface Genre {
  id: string;
  name: string;
  movie: number[];
  tv: number[];
}

export const GENRES: Genre[] = [
  { id: 'action', name: 'Action & Adventure', movie: [28, 12], tv: [10759] },
  { id: 'comedy', name: 'Comedy', movie: [35], tv: [35] },
  { id: 'drama', name: 'Drama', movie: [18], tv: [18] },
  { id: 'horror', name: 'Horror', movie: [27], tv: [] },
  { id: 'thriller', name: 'Thriller', movie: [53], tv: [] },
  { id: 'scifi', name: 'Sci-Fi & Fantasy', movie: [878, 14], tv: [10765] },
  { id: 'mystery', name: 'Mystery & Crime', movie: [9648, 80], tv: [9648, 80] },
  { id: 'animation', name: 'Animation & Anime', movie: [16], tv: [16] },
  { id: 'romance', name: 'Romance', movie: [10749], tv: [] },
  { id: 'family', name: 'Family', movie: [10751], tv: [10751, 10762] },
  { id: 'documentary', name: 'Documentary', movie: [99], tv: [99] },
  { id: 'reality', name: 'Reality', movie: [], tv: [10764] },
];

/** Hub genre ids for a title, from TMDB's genre ids. */
export function genresFor(tmdbGenreIds: number[] | undefined, type: MediaType): string[] {
  if (!tmdbGenreIds?.length) return [];
  const ids = new Set(tmdbGenreIds);
  return GENRES.filter((g) => g[type].some((id) => ids.has(id))).map((g) => g.id);
}
