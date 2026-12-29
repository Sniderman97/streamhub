import { describe, expect, it } from 'vitest';
import { genresFor } from './genres';
import { clientIdFor } from './google';
import { opensInApp } from './launch';
import { nextEpisode, showProgress } from './progress';
import { genreAffinity, type Interest, rank, topSeeds } from './recommend';
import { SAMPLE_TITLES } from './sample';
import { inUserOrder, matchProvider, SERVICES, watchUrl } from './services';
import { pickTrailer } from './tmdb';
import { extractIds } from './wikidata';
import { parseChannelInput } from './youtube';
import type { Settings, Title } from '../types';

const show = { name: 'Severance', mediaType: 'tv' } as const;
const film = { name: 'Palm Springs', mediaType: 'movie' } as const;

describe('clientIdFor', () => {
  it("uses the person's own client ID when they entered one", () => {
    expect(clientIdFor(' mine.apps.googleusercontent.com ', 'built-in.apps.googleusercontent.com')).toBe(
      'mine.apps.googleusercontent.com',
    );
  });

  it('falls back to the one built into the copy, and to nothing when there is neither', () => {
    expect(clientIdFor('', 'built-in.apps.googleusercontent.com')).toBe('built-in.apps.googleusercontent.com');
    expect(clientIdFor('   ', 'built-in.apps.googleusercontent.com')).toBe('built-in.apps.googleusercontent.com');
    expect(clientIdFor('', '')).toBe('');
  });
});

describe('watchUrl', () => {
  it('links straight to the title when the service id is known', () => {
    expect(watchUrl('netflix', show, { P1874: '80057281' }, 'US')).toEqual({
      url: 'https://www.netflix.com/title/80057281',
      direct: true,
    });
    expect(watchUrl('hulu', film, { P6466: 'abc' }, 'US').url).toBe('https://www.hulu.com/movie/abc');
    expect(watchUrl('hulu', show, { P6467: 'abc' }, 'US').url).toBe('https://www.hulu.com/series/abc');
    expect(watchUrl('appletv', show, { P9751: 'umc.x' }, 'US').url).toBe('https://tv.apple.com/show/umc.x');
    expect(watchUrl('crunchyroll', show, { P11330: 'GG5H5XQX4' }, 'US').url).toBe(
      'https://www.crunchyroll.com/series/GG5H5XQX4',
    );
  });

  it('accepts Disney+ and Peacock ids with or without their prefix', () => {
    expect(watchUrl('disney', show, { P13902: 'entity-123' }, 'US').url).toBe('https://www.disneyplus.com/browse/entity-123');
    expect(watchUrl('disney', show, { P13902: '123' }, 'US').url).toBe('https://www.disneyplus.com/browse/entity-123');
    expect(watchUrl('peacock', show, { P11815: 'stream-tv/poker-face' }, 'US').url).toBe(
      'https://www.peacocktv.com/stream-tv/poker-face',
    );
    expect(watchUrl('peacock', show, { P11815: 'tv/poker-face' }, 'US').url).toBe(
      'https://www.peacocktv.com/stream-tv/poker-face',
    );
  });

  it('falls back to the service search page, with the title encoded', () => {
    const link = watchUrl('netflix', { name: 'Spy × Family & Co', mediaType: 'tv' }, {}, 'US');
    expect(link.direct).toBe(false);
    expect(link.url).toBe('https://www.netflix.com/search?q=Spy%20%C3%97%20Family%20%26%20Co');
    expect(watchUrl('paramount', show, undefined, 'US').direct).toBe(false);
  });

  it('never produces anything but an https web link', () => {
    for (const s of SERVICES) {
      expect(s.home).toMatch(/^https:\/\//);
      expect(s.search('x', 'US')).toMatch(/^https:\/\//);
      expect(s.search('x', 'GB')).toMatch(/^https:\/\//);
    }
    for (const t of SAMPLE_TITLES) {
      for (const url of Object.values(t.links ?? {})) expect(url).toMatch(/^https:\/\//);
    }
  });
});

describe('matchProvider', () => {
  const named = (provider_name: string, provider_id = 99999) => matchProvider({ provider_id, provider_name });

  it('recognises services by TMDB id or by name', () => {
    expect(matchProvider({ provider_id: 8, provider_name: 'whatever' })).toBe('netflix');
    expect(named('Netflix Standard with Ads')).toBe('netflix');
    expect(named('Disney Plus')).toBe('disney');
    expect(named('Amazon Prime Video with Ads')).toBe('prime');
    expect(named('HBO Max')).toBe('hbomax');
    expect(named('Max')).toBe('hbomax');
    expect(named('Apple TV+')).toBe('appletv');
    expect(named('Paramount Plus Premium')).toBe('paramount');
    expect(named('Crunchyroll')).toBe('crunchyroll');
  });

  it("doesn't mistake resold channels or stores for the service itself", () => {
    expect(named('Max Amazon Channel')).toBeUndefined();
    expect(named('Cinemax')).toBeUndefined();
    expect(named('Paramount+ Amazon Channel')).toBeUndefined();
    expect(named('Crunchyroll Amazon Channel')).toBeUndefined();
    expect(named('Apple TV')).toBeUndefined(); // the rent/buy store
  });
});

describe('inUserOrder', () => {
  it("keeps the user's order and drops services they don't have", () => {
    expect(inUserOrder(['hulu', 'netflix', 'tubi'], ['netflix', 'disney', 'hulu'])).toEqual(['netflix', 'hulu']);
  });
});

describe('opensInApp (desktop app)', () => {
  const settings = { openIn: { hulu: 'browser', netflix: 'app' } } as Settings;

  it("plays in the app's own window unless the person sent that service to their browser", () => {
    expect(opensInApp(settings, 'netflix')).toBe(true);
    expect(opensInApp(settings, 'disney')).toBe(true);
    expect(opensInApp(settings, 'hulu')).toBe(false);
  });

  it('treats a pasted link with no known service as in-app', () => {
    expect(opensInApp(settings)).toBe(true);
  });
});

describe('nextEpisode', () => {
  it('moves within a season, across seasons, and stops at the end', () => {
    expect(nextEpisode([8, 10], 1, 3)).toEqual({ season: 1, episode: 4, finished: false });
    expect(nextEpisode([8, 10], 1, 8)).toEqual({ season: 2, episode: 1, finished: false });
    expect(nextEpisode([8, 10], 2, 10)).toEqual({ season: 2, episode: 10, finished: true });
  });

  it('skips empty seasons and counts up when season data is missing', () => {
    expect(nextEpisode([8, 0, 6], 1, 8)).toEqual({ season: 3, episode: 1, finished: false });
    expect(nextEpisode(undefined, 4, 20)).toEqual({ season: 4, episode: 21, finished: false });
  });

  it('reports overall progress', () => {
    expect(showProgress([10, 10], 2, 1)).toBe(0.5);
    expect(showProgress(undefined, 1, 1)).toBeUndefined();
  });
});

describe('pickTrailer', () => {
  const v = (key: string, type: string, published_at: string, official = true, site = 'YouTube') => ({
    key,
    type,
    published_at,
    official,
    site,
  });

  it('prefers official trailers; earliest for shows, latest for movies', () => {
    const videos = [
      v('clip', 'Clip', '2020-01-01'),
      v('s3', 'Trailer', '2024-01-01'),
      v('s1', 'Trailer', '2020-01-01'),
      v('fan', 'Trailer', '2019-01-01', false),
      v('vimeo', 'Trailer', '2018-01-01', true, 'Vimeo'),
    ];
    expect(pickTrailer(videos, 'tv')).toBe('s1');
    expect(pickTrailer(videos, 'movie')).toBe('s3');
  });

  it('falls back to teasers and returns undefined when nothing fits', () => {
    expect(pickTrailer([v('t', 'Teaser', '2020-01-01'), v('f', 'Featurette', '2020-01-01')], 'tv')).toBe('t');
    expect(pickTrailer([v('f', 'Featurette', '2020-01-01')], 'tv')).toBeUndefined();
    expect(pickTrailer(undefined, 'movie')).toBeUndefined();
  });
});

describe('extractIds', () => {
  it('takes the preferred value and ignores deprecated ones and unrelated properties', () => {
    const claim = (value: string, rank = 'normal') => ({ rank, mainsnak: { datavalue: { value } } });
    const ids = extractIds({
      P1874: [claim('old', 'deprecated'), claim('111'), claim('222', 'preferred')],
      P6467: [claim('gone', 'deprecated')],
      P31: [claim('Q5398426')],
    });
    expect(ids).toEqual({ P1874: '222' });
    expect(extractIds(undefined)).toEqual({});
  });
});

describe('parseChannelInput', () => {
  it('understands ids, links and handles', () => {
    const id = 'UCwdh3MTrFq3sXlB4ct8B-Fg';
    expect(parseChannelInput(id)).toEqual({ id });
    expect(parseChannelInput(`https://www.youtube.com/channel/${id}/videos`)).toEqual({ id });
    expect(parseChannelInput('https://www.youtube.com/@Netflix')).toEqual({ handle: 'Netflix' });
    expect(parseChannelInput('  @Crunchyroll ')).toEqual({ handle: 'Crunchyroll' });
    expect(parseChannelInput('hulu')).toEqual({ handle: 'hulu' });
    expect(parseChannelInput('two words')).toEqual({});
  });
});

describe('genres', () => {
  it('maps TMDB genre ids per media type', () => {
    expect(genresFor([27, 53], 'movie')).toEqual(['horror', 'thriller']);
    expect(genresFor([10765, 18], 'tv')).toEqual(['drama', 'scifi']);
    expect(genresFor([27], 'tv')).toEqual([]); // TV has no horror genre
    expect(genresFor(undefined, 'movie')).toEqual([]);
  });
});

describe('recommendations', () => {
  const now = Date.parse('2026-12-29T00:00:00Z');
  const title = (key: string, genres: string[], popularity = 1): Title => ({
    key,
    tmdbId: 1,
    mediaType: 'tv',
    name: key,
    genres,
    popularity,
  });
  const interest = (t: Title, score: number, daysAgo = 0): Interest => ({ title: t, score, at: now - daysAgo * 86_400_000 });

  it('weights recent interest above old interest', () => {
    const fresh = interest(title('fresh', ['horror']), 3, 0);
    const stale = interest(title('stale', ['comedy']), 4, 90);
    expect(topSeeds([stale, fresh], 1, now)[0].title.key).toBe('fresh');
    const affinity = genreAffinity([stale, fresh], now);
    expect(affinity.horror).toBe(1);
    expect(affinity.comedy).toBeLessThan(0.5);
  });

  it('ranks by seed overlap then genre fit, and drops excluded titles and duplicates', () => {
    const affinity = { horror: 1, comedy: 0.1 };
    const ranked = rank(
      [
        { title: title('twice', ['comedy']), seedWeight: 1 },
        { title: title('twice', ['comedy']), seedWeight: 1 },
        { title: title('once-horror', ['horror']), seedWeight: 1 },
        { title: title('once-comedy', ['comedy']), seedWeight: 1 },
        { title: title('seen', ['horror']), seedWeight: 5 },
      ],
      affinity,
      new Set(['seen']),
    );
    expect(ranked.map((t) => t.key)).toEqual(['twice', 'once-horror', 'once-comedy']);
  });
});
