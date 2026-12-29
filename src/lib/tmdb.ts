import type { MediaType, ServiceId, Title, TitleInfo } from '../types';
import { cached, DAY, HOUR } from './cache';
import { type Genre, genresFor } from './genres';
import { matchProvider, service, SERVICES } from './services';

/**
 * TMDB (themoviedb.org) supplies titles, artwork, trailers and — via JustWatch — which
 * services carry each title in a region. Needs a free API key (either the short v3 key
 * or the long "read access token" works).
 */

const API = 'https://api.themoviedb.org/3';
const IMAGES = 'https://image.tmdb.org/t/p';

export class TmdbError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

type Params = Record<string, string | number | boolean | undefined>;

async function get<T>(key: string, path: string, params: Params = {}): Promise<T> {
  const url = new URL(API + path);
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined) url.searchParams.set(name, String(value));
  }
  const headers: Record<string, string> = { accept: 'application/json' };
  // Long JWT-style tokens go in the header; short v3 keys go in the query string.
  if (key.startsWith('eyJ')) headers.authorization = `Bearer ${key}`;
  else url.searchParams.set('api_key', key);

  const res = await fetch(url, { headers });
  if (!res.ok) {
    const detail = res.status === 401 ? 'TMDB rejected the API key.' : `TMDB request failed (${res.status}).`;
    throw new TmdbError(res.status, detail);
  }
  return (await res.json()) as T;
}

/* ---------- raw response shapes (only the fields we read) ---------- */

interface RawTitle {
  id: number;
  media_type?: string;
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
  overview?: string;
  backdrop_path?: string | null;
  vote_average?: number;
  popularity?: number;
  /** Present on list results. */
  genre_ids?: number[];
  /** Present on detail results. */
  genres?: { id: number }[];
}

interface RawProvider {
  provider_id: number;
  provider_name: string;
}

export interface RawVideo {
  key: string;
  site: string;
  type: string;
  official?: boolean;
  published_at?: string;
}

interface RawDetails extends RawTitle {
  seasons?: { season_number: number; episode_count: number }[];
  external_ids?: { wikidata_id?: string | null };
  videos?: { results?: RawVideo[] };
  'watch/providers'?: {
    results?: Record<string, { link?: string; flatrate?: RawProvider[]; free?: RawProvider[]; ads?: RawProvider[] }>;
  };
}

interface Page<T> {
  results: T[];
}

/* ---------- mapping ---------- */

export function toTitle(raw: RawTitle, type?: MediaType): Title | undefined {
  const mediaType = type ?? (raw.media_type === 'movie' || raw.media_type === 'tv' ? raw.media_type : undefined);
  const name = raw.title ?? raw.name;
  if (!mediaType || !name) return undefined;
  const date = raw.release_date || raw.first_air_date;
  const year = date ? Number(date.slice(0, 4)) : NaN;
  return {
    key: `${mediaType}:${raw.id}`,
    tmdbId: raw.id,
    mediaType,
    name,
    year: Number.isFinite(year) ? year : undefined,
    overview: raw.overview || undefined,
    image: raw.backdrop_path ? `${IMAGES}/w780${raw.backdrop_path}` : undefined,
    heroImage: raw.backdrop_path ? `${IMAGES}/w1280${raw.backdrop_path}` : undefined,
    rating: raw.vote_average ? Math.round(raw.vote_average * 10) / 10 : undefined,
    popularity: raw.popularity,
    genres: genresFor(raw.genre_ids ?? raw.genres?.map((g) => g.id), mediaType),
  };
}

function toTitles(raw: RawTitle[], type?: MediaType): Title[] {
  return raw.map((r) => toTitle(r, type)).filter((t): t is Title => !!t);
}

/**
 * Pick the video to play on hover. Trailers beat teasers beat clips; official beats not.
 * For shows we take the earliest (the series trailer, not a spoiler-heavy later-season one);
 * for movies the latest (usually the main trailer rather than the first teaser).
 */
export function pickTrailer(videos: RawVideo[] | undefined, mediaType: MediaType): string | undefined {
  const rank: Record<string, number> = { Trailer: 3, Teaser: 2, Clip: 1 };
  const candidates = (videos ?? []).filter((v) => v.site === 'YouTube' && rank[v.type]);
  if (!candidates.length) return undefined;
  const time = (v: RawVideo) => (v.published_at ? Date.parse(v.published_at) || 0 : 0);
  candidates.sort((a, b) => {
    const byType = rank[b.type] - rank[a.type];
    if (byType) return byType;
    const byOfficial = Number(!!b.official) - Number(!!a.official);
    if (byOfficial) return byOfficial;
    return mediaType === 'tv' ? time(a) - time(b) : time(b) - time(a);
  });
  return candidates[0].key;
}

/* ---------- API ---------- */

/** true if TMDB accepts the key. */
export async function checkKey(key: string): Promise<boolean> {
  try {
    await get(key, '/configuration');
    return true;
  } catch (err) {
    if (err instanceof TmdbError && err.status === 401) return false;
    throw err;
  }
}

/** TMDB's provider ids for each of our services in this region (their lists shift over time). */
function providerIds(key: string, region: string): Promise<Partial<Record<ServiceId, number[]>>> {
  return cached(`tmdb.providers.${region}`, 7 * DAY, async () => {
    const ids: Partial<Record<ServiceId, Set<number>>> = {};
    for (const s of SERVICES) ids[s.id] = new Set(s.tmdbIds);
    try {
      const lists = await Promise.all(
        (['tv', 'movie'] as const).map((type) =>
          get<Page<RawProvider>>(key, `/watch/providers/${type}`, { watch_region: region }),
        ),
      );
      for (const provider of lists.flatMap((l) => l.results)) {
        const id = matchProvider(provider);
        if (id) ids[id]!.add(provider.provider_id);
      }
    } catch {
      /* fall back to the built-in ids */
    }
    return Object.fromEntries(Object.entries(ids).map(([id, set]) => [id, [...set!]]));
  });
}

/** What's popular on one service right now. */
export function popular(key: string, region: string, serviceId: ServiceId, type: MediaType): Promise<Title[]> {
  return cached(`tmdb.popular.${region}.${serviceId}.${type}`, 6 * HOUR, async () => {
    const ids = (await providerIds(key, region))[serviceId] ?? service(serviceId).tmdbIds;
    if (!ids.length) return [];
    const page = await get<Page<RawTitle>>(key, `/discover/${type}`, {
      with_watch_providers: ids.join('|'),
      watch_region: region,
      with_watch_monetization_types: 'flatrate|free|ads',
      sort_by: 'popularity.desc',
      include_adult: false,
    });
    return toTitles(page.results, type).map((t) => ({ ...t, services: [serviceId] }));
  });
}

/** What's popular in one genre across all of the given services. */
export function byGenre(
  key: string,
  region: string,
  serviceIds: ServiceId[],
  genre: Genre,
  type: MediaType,
): Promise<Title[]> {
  if (!genre[type].length) return Promise.resolve([]);
  const scope = [...serviceIds].sort().join('+');
  return cached(`tmdb.genre.${region}.${scope}.${genre.id}.${type}`, 6 * HOUR, async () => {
    const known = await providerIds(key, region);
    const ids = serviceIds.flatMap((id) => known[id] ?? service(id).tmdbIds);
    if (!ids.length) return [];
    const page = await get<Page<RawTitle>>(key, `/discover/${type}`, {
      with_genres: genre[type].join('|'),
      with_watch_providers: [...new Set(ids)].join('|'),
      watch_region: region,
      with_watch_monetization_types: 'flatrate|free|ads',
      sort_by: 'popularity.desc',
      include_adult: false,
    });
    return toTitles(page.results, type);
  });
}

export function recommendations(key: string, title: Title): Promise<Title[]> {
  return cached(`tmdb.recs.${title.key}`, DAY, async () => {
    const page = await get<Page<RawTitle>>(key, `/${title.mediaType}/${title.tmdbId}/recommendations`);
    return toTitles(page.results, title.mediaType);
  });
}

export function search(key: string, query: string): Promise<Title[]> {
  const term = query.trim();
  return cached(`tmdb.search.${term.toLowerCase()}`, HOUR, async () => {
    const page = await get<Page<RawTitle>>(key, '/search/multi', { query: term, include_adult: false });
    return toTitles(page.results);
  });
}

/** Details, where-to-watch, trailer and external ids for one title, in a single request. */
export function info(key: string, region: string, title: Title): Promise<TitleInfo> {
  return cached(`tmdb.info.${region}.${title.key}`, DAY, async () => {
    const raw = await get<RawDetails>(key, `/${title.mediaType}/${title.tmdbId}`, {
      append_to_response: 'watch/providers,external_ids,videos',
    });
    const offers = raw['watch/providers']?.results?.[region];
    const providers = [...(offers?.flatrate ?? []), ...(offers?.free ?? []), ...(offers?.ads ?? [])];

    const services = new Set<ServiceId>();
    const elsewhere = new Set<string>();
    for (const provider of providers) {
      const id = matchProvider(provider);
      if (id) services.add(id);
      else elsewhere.add(provider.provider_name);
    }

    const seasons = raw.seasons
      ?.filter((s) => s.season_number > 0)
      .sort((a, b) => a.season_number - b.season_number)
      .map((s) => s.episode_count);
    const trailer = pickTrailer(raw.videos?.results, title.mediaType);

    return {
      title: { ...title, ...toTitle(raw, title.mediaType), seasons: seasons?.length ? seasons : undefined, trailer },
      services: SERVICES.map((s) => s.id).filter((id) => services.has(id)),
      elsewhere: [...elsewhere],
      trailer,
      wikidataId: raw.external_ids?.wikidata_id || undefined,
      moreInfoUrl: offers?.link,
    };
  });
}
