import type { LibraryEntry, MediaType, ServiceId, Settings, Title, TitleInfo, WatchOption } from '../types';
import type { Genre } from './genres';
import { genreAffinity, type Interest, rank, topSeeds, weight } from './recommend';
import { SAMPLE_TITLES, sampleTitle } from './sample';
import { type ExternalIds, inUserOrder, service, watchUrl } from './services';
import * as tmdb from './tmdb';
import { externalIds } from './wikidata';

/**
 * One front door for title data. With a TMDB key it's live; without one it serves the
 * built-in sample catalog, so every screen works either way.
 */

export const isLive = (settings: Settings): boolean => settings.tmdbKey.trim().length > 0;

export async function popularOn(settings: Settings, serviceId: ServiceId, type: MediaType): Promise<Title[]> {
  if (isLive(settings)) return tmdb.popular(settings.tmdbKey, settings.region, serviceId, type);
  return SAMPLE_TITLES.filter((t) => t.mediaType === type && t.services?.includes(serviceId));
}

/** Popular titles in a genre across the user's services. `type` narrows to movies or shows. */
export async function byGenre(settings: Settings, genre: Genre, type?: MediaType): Promise<Title[]> {
  const types: MediaType[] = type ? [type] : ['tv', 'movie'];
  if (!isLive(settings)) {
    const mine = new Set(settings.services);
    return SAMPLE_TITLES.filter(
      (t) => types.includes(t.mediaType) && t.genres?.includes(genre.id) && t.services?.some((s) => mine.has(s)),
    );
  }
  const lists = await Promise.all(
    types.map((t) => tmdb.byGenre(settings.tmdbKey, settings.region, settings.services, genre, t)),
  );
  return lists.flat().sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
}

export async function recommendationsFor(settings: Settings, title: Title): Promise<Title[]> {
  if (isLive(settings)) return tmdb.recommendations(settings.tmdbKey, title);
  const mine = new Set(settings.services);
  return SAMPLE_TITLES.filter(
    (t) => t.key !== title.key && t.mediaType === title.mediaType && t.services?.some((s) => mine.has(s)),
  );
}

/**
 * "Recommended for you": built on this device from what the user has opened, played and
 * listed. Only returns titles they can actually watch on their services.
 */
export async function recommendedForYou(
  settings: Settings,
  interests: Interest[],
  exclude: Set<string>,
  limit = 14,
): Promise<Title[]> {
  if (!interests.length) return [];
  const seeds = topSeeds(interests);
  const affinity = genreAffinity(interests);
  const mine = new Set(settings.services);

  if (!isLive(settings)) {
    const pool = SAMPLE_TITLES.filter((t) => t.services?.some((s) => mine.has(s)));
    // Sample titles carry no "more like this" data, so genre fit does the work.
    return rank(pool.map((title) => ({ title, seedWeight: 0 })), affinity, exclude)
      .filter((t) => t.genres?.some((g) => (affinity[g] ?? 0) > 0))
      .slice(0, limit);
  }

  const lists = await Promise.all(
    seeds.map(async (seed) => {
      const similar = await tmdb.recommendations(settings.tmdbKey, seed.title).catch(() => []);
      return similar.map((title) => ({ title, seedWeight: weight(seed) }));
    }),
  );
  const ranked = rank(lists.flat(), affinity, exclude).slice(0, limit + 10);

  // Keep only what's on the user's services, and tag each with where.
  const checked = await Promise.all(
    ranked.map(async (title) => {
      const info = await tmdb.info(settings.tmdbKey, settings.region, title).catch(() => undefined);
      const services = inUserOrder(info?.services ?? [], settings.services);
      return services.length ? { ...title, services } : undefined;
    }),
  );
  return checked.filter((t): t is Title & { services: ServiceId[] } => !!t).slice(0, limit);
}

export async function searchTitles(settings: Settings, query: string): Promise<Title[]> {
  const term = query.trim();
  if (!term) return [];
  if (isLive(settings)) return tmdb.search(settings.tmdbKey, term);
  return SAMPLE_TITLES.filter((t) => t.name.toLowerCase().includes(term.toLowerCase()));
}

export async function titleInfo(settings: Settings, title: Title): Promise<TitleInfo> {
  if (isLive(settings)) return tmdb.info(settings.tmdbKey, settings.region, title);
  const known = sampleTitle(title.key) ?? title;
  return { title: known, services: known.services ?? [], elsewhere: [], trailer: known.trailer };
}

/** The YouTube id to play when hovering a title, if there is one. */
export async function trailerFor(settings: Settings, title: Title): Promise<string | undefined> {
  if (title.trailer) return title.trailer;
  return (await titleInfo(settings, title)).trailer;
}

export interface WatchResult {
  info: TitleInfo;
  /** Where the user can watch it, best option first. Empty = not on their services. */
  options: WatchOption[];
}

/** Work out the browser link for a title on each of the user's services that carries it. */
export async function watchOptions(settings: Settings, title: Title, entry?: LibraryEntry): Promise<WatchResult> {
  const info = await titleInfo(settings, title);
  const known = { ...info.title, links: title.links ?? info.title.links };
  const carriers = inUserOrder(info.services, settings.services);

  let ids: ExternalIds | undefined;
  if (info.wikidataId && carriers.some((id) => !known.links?.[id])) {
    // Best effort: without ids we still have the search-page link.
    ids = await externalIds(info.wikidataId).catch(() => undefined);
  }

  const options: WatchOption[] = carriers.map((id) => {
    const preset = known.links?.[id];
    if (preset) return { service: id, url: preset, direct: preset !== service(id).search(known.name, settings.region) };
    return { service: id, ...watchUrl(id, known, ids, settings.region) };
  });

  // A service the user picked by hand for this title (e.g. Warhammer TV) goes first,
  // even when the availability data doesn't list it.
  const preferred = entry?.service;
  if (preferred) {
    const at = options.findIndex((o) => o.service === preferred);
    if (at > 0) options.unshift(...options.splice(at, 1));
    if (at < 0) options.unshift({ service: preferred, ...watchUrl(preferred, known, ids, settings.region) });
  }

  return { info, options };
}
