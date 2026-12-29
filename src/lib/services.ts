import type { MediaType, ServiceId } from '../types';

/**
 * The streaming services the hub knows about, and how to build a browser link into each.
 *
 * Links come in two strengths:
 *  - direct: the title's own page on the service. Built from the service's own id for the
 *    title, which we read from Wikidata (see wikidata.ts). URL patterns below are the
 *    "formatter URLs" Wikidata publishes for each id type.
 *  - search: the service's search page, pre-filled with the title. Used when no id is known.
 *
 * Everything opens the service's website, never an installed app.
 */

/** Wikidata property -> value, e.g. { P1874: "80057281" }. */
export type ExternalIds = Record<string, string>;

export interface ServiceDef {
  id: ServiceId;
  name: string;
  /** Tint for the service's badge. */
  color: string;
  home: string;
  /** TMDB watch-provider ids; a fallback for when the provider list can't be matched by name. */
  tmdbIds: number[];
  /** Matches this service's entries in TMDB's provider list (which come and go with tiers). */
  match?: RegExp;
  /** Official YouTube channel id, for the "trailers from your services" row. */
  youtube?: string;
  search: (query: string, region: string) => string;
  direct?: (ids: ExternalIds, type: MediaType) => string | undefined;
}

const q = encodeURIComponent;

export const SERVICES: ServiceDef[] = [
  {
    id: 'netflix',
    name: 'Netflix',
    color: '#ff3b47',
    home: 'https://www.netflix.com/',
    tmdbIds: [8, 1796],
    match: /^netflix/i,
    youtube: 'UCWOA1ZGywLbqmigxE4Qlvuw',
    search: (s) => `https://www.netflix.com/search?q=${q(s)}`,
    direct: (ids) => (ids.P1874 ? `https://www.netflix.com/title/${ids.P1874}` : undefined),
  },
  {
    id: 'hulu',
    name: 'Hulu',
    color: '#1ce783',
    home: 'https://www.hulu.com/',
    tmdbIds: [15],
    match: /^hulu/i,
    youtube: 'UCE5mQnNl8Q4H2qcv4ikaXeA',
    search: (s) => `https://www.hulu.com/search?q=${q(s)}`,
    direct: (ids, type) => {
      const movie = ids.P6466 && `https://www.hulu.com/movie/${ids.P6466}`;
      const series = ids.P6467 && `https://www.hulu.com/series/${ids.P6467}`;
      return (type === 'movie' ? movie || series : series || movie) || undefined;
    },
  },
  {
    id: 'disney',
    name: 'Disney+',
    color: '#4aa8ff',
    home: 'https://www.disneyplus.com/',
    tmdbIds: [337],
    match: /^disney\s?(\+|plus)/i,
    youtube: 'UCIrgJInjLS2BhlHOMDW7v0g',
    search: (s) => `https://www.disneyplus.com/browse/search?q=${q(s)}`,
    direct: (ids, type) => {
      if (ids.P13902) {
        const id = ids.P13902.startsWith('entity-') ? ids.P13902 : `entity-${ids.P13902}`;
        return `https://www.disneyplus.com/browse/${id}`;
      }
      const movie = ids.P7595 && `https://www.disneyplus.com/movies/wd/${ids.P7595}`;
      const series = ids.P7596 && `https://www.disneyplus.com/series/wd/${ids.P7596}`;
      return (type === 'movie' ? movie || series : series || movie) || undefined;
    },
  },
  {
    id: 'prime',
    name: 'Prime Video',
    color: '#35b6ff',
    home: 'https://www.primevideo.com/',
    tmdbIds: [9, 2100],
    match: /^amazon prime video/i,
    youtube: 'UCQJWtTnAHhEG5w4uN0udnUQ',
    search: (s, region) =>
      region === 'US'
        ? `https://www.amazon.com/s?i=instant-video&k=${q(s)}`
        : `https://www.primevideo.com/search?phrase=${q(s)}`,
    direct: (ids) => {
      if (ids.P8055) return `https://www.amazon.com/gp/video/detail/${ids.P8055}`;
      const id = ids.P14440 || ids.P14462;
      return id ? `https://www.primevideo.com/detail/${id}` : undefined;
    },
  },
  {
    id: 'hbomax',
    name: 'HBO Max',
    color: '#b68cff',
    home: 'https://play.hbomax.com/',
    tmdbIds: [1899, 384],
    match: /^(hbo\s)?max$/i,
    youtube: 'UCx-KWLTKlB83hDI6UKECtJQ',
    search: (s) => `https://play.hbomax.com/search/result?q=${q(s)}`,
    direct: (ids) => (ids.P8298 ? `https://play.hbomax.com/${ids.P8298}` : undefined),
  },
  {
    id: 'appletv',
    name: 'Apple TV',
    color: '#e8e8f0',
    home: 'https://tv.apple.com/',
    tmdbIds: [350],
    match: /^apple tv\s?(\+|plus)$/i,
    youtube: 'UC1Myj674wRVXB9I4c6Hm5zA',
    search: (s) => `https://tv.apple.com/search?term=${q(s)}`,
    direct: (ids, type) => {
      const movie = ids.P9586 && `https://tv.apple.com/movie/${ids.P9586}`;
      const show = ids.P9751 && `https://tv.apple.com/show/${ids.P9751}`;
      return (type === 'movie' ? movie || show : show || movie) || undefined;
    },
  },
  {
    id: 'paramount',
    name: 'Paramount+',
    color: '#4d7dff',
    home: 'https://www.paramountplus.com/',
    tmdbIds: [531, 2303, 2616],
    match: /^paramount\s?(\+|plus)(?!.*(channel|roku))/i,
    youtube: 'UCrRttZIypNTA1Mrfwo745Sg',
    search: (s) => `https://www.paramountplus.com/search/?q=${q(s)}`,
  },
  {
    id: 'peacock',
    name: 'Peacock',
    color: '#ffc83d',
    home: 'https://www.peacocktv.com/',
    tmdbIds: [386, 387],
    match: /^peacock/i,
    youtube: 'UCPgMAS8woHJ_o_OZdTR7kcQ',
    search: (s) => `https://www.peacocktv.com/watch/search?q=${q(s)}`,
    direct: (ids) => {
      if (!ids.P11815) return undefined;
      // Wikidata stores some of these with the "stream-" prefix and some without.
      const path = ids.P11815.startsWith('stream-') ? ids.P11815 : `stream-${ids.P11815}`;
      return `https://www.peacocktv.com/${path}`;
    },
  },
  {
    id: 'crunchyroll',
    name: 'Crunchyroll',
    color: '#ff8a3d',
    home: 'https://www.crunchyroll.com/',
    tmdbIds: [283],
    match: /^crunchyroll$/i,
    youtube: 'UC6pGDc4bFGD1_36IKv3FnYg',
    search: (s) => `https://www.crunchyroll.com/search?q=${q(s)}`,
    direct: (ids) => (ids.P11330 ? `https://www.crunchyroll.com/series/${ids.P11330}` : undefined),
  },
  {
    id: 'tubi',
    name: 'Tubi',
    color: '#f2f24b',
    home: 'https://tubitv.com/',
    tmdbIds: [73],
    match: /^tubi/i,
    youtube: 'UCNDsk0uhSlG1-br1Ex2Rgfg',
    search: (s) => `https://tubitv.com/search/${q(s)}`,
    direct: (ids, type) => {
      const movie = ids.P7760 && `https://tubitv.com/movies/${ids.P7760}`;
      const series = ids.P7761 && `https://tubitv.com/series/${ids.P7761}`;
      return (type === 'movie' ? movie || series : series || movie) || undefined;
    },
  },
  {
    // Warhammer TV (Warhammer+) has no public catalog and isn't in TMDB's provider data, so it
    // can't be discovered automatically. Its YouTube channel feeds the hub, and any title can be
    // pointed at it by hand (preferred service or a pasted link).
    id: 'warhammer',
    name: 'Warhammer TV',
    color: '#d9b45a',
    home: 'https://warhammertv.com/',
    tmdbIds: [],
    search: () => 'https://warhammertv.com/',
  },
];

/** Wikidata properties that hold a service's id for a title. */
export const EXTERNAL_ID_PROPS = [
  'P1874', // Netflix
  'P6466', // Hulu movie
  'P6467', // Hulu series
  'P13902', // Disney+ browse
  'P7595', // Disney+ movie
  'P7596', // Disney+ series
  'P8055', // Amazon Prime Video (ASIN)
  'P14440', // Prime Video
  'P14462', // Prime Video GTI
  'P8298', // HBO Max
  'P9586', // Apple TV movie
  'P9751', // Apple TV show
  'P11815', // Peacock
  'P11330', // Crunchyroll series
  'P7760', // Tubi movie
  'P7761', // Tubi series
] as const;

const byId = new Map(SERVICES.map((s) => [s.id, s]));

export const ALL_SERVICE_IDS: ServiceId[] = SERVICES.map((s) => s.id);

export function service(id: ServiceId): ServiceDef {
  const def = byId.get(id);
  if (!def) throw new Error(`Unknown service: ${id}`);
  return def;
}

export function isServiceId(value: unknown): value is ServiceId {
  return typeof value === 'string' && byId.has(value as ServiceId);
}

/** Which of our services a TMDB watch-provider entry belongs to, if any. */
export function matchProvider(provider: { provider_id: number; provider_name: string }): ServiceId | undefined {
  for (const s of SERVICES) {
    if (s.tmdbIds.includes(provider.provider_id)) return s.id;
  }
  for (const s of SERVICES) {
    if (s.match?.test(provider.provider_name.trim())) return s.id;
  }
  return undefined;
}

/** Best browser link for a title on a service: its own page when we know the id, else search. */
export function watchUrl(
  id: ServiceId,
  title: { name: string; mediaType: MediaType },
  ids: ExternalIds | undefined,
  region: string,
): { url: string; direct: boolean } {
  const def = service(id);
  const direct = ids && def.direct?.(ids, title.mediaType);
  if (direct) return { url: direct, direct: true };
  return { url: def.search(title.name, region), direct: false };
}

/** Sort service ids into the user's preferred order, dropping ones they don't have. */
export function inUserOrder(found: Iterable<ServiceId>, mine: ServiceId[]): ServiceId[] {
  const set = new Set(found);
  return mine.filter((id) => set.has(id));
}
