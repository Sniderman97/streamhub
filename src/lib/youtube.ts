import type { Channel, Video } from '../types';
import { cached, HOUR, MINUTE } from './cache';

/**
 * YouTube, three ways:
 *  - Public channel feeds (no key, no sign-in): newest uploads per channel. Fetched through
 *    the local server's /api/youtube proxy because YouTube doesn't allow cross-site reads.
 *  - Data API with an API key (optional): "popular right now" and reading comments.
 *  - Data API with the user's Google sign-in (optional): their subscriptions, likes, comments.
 */

const API = 'https://www.googleapis.com/youtube/v3';
const CHANNEL_ID = /^UC[\w-]{22}$/;

/* ---------- public feeds ---------- */

/** Parse a YouTube Atom feed into videos. */
export function parseFeed(xml: string): Video[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Could not read the YouTube feed.');
  const text = (el: Element | undefined, tag: string) => el?.getElementsByTagName(tag)[0]?.textContent?.trim() ?? '';
  return [...doc.getElementsByTagName('entry')]
    .map((entry): Video => {
      const views = entry.getElementsByTagName('media:statistics')[0]?.getAttribute('views');
      return {
        id: text(entry, 'yt:videoId'),
        title: text(entry, 'title'),
        channel: text(entry.getElementsByTagName('author')[0], 'name'),
        channelId: text(entry, 'yt:channelId') || undefined,
        published: text(entry, 'published') || undefined,
        views: views ? Number(views) : undefined,
      };
    })
    .filter((v) => v.id);
}

async function fetchFeed(query: string): Promise<Video[] | undefined> {
  const res = await fetch(`/api/youtube/feed?${query}`);
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`YouTube feed request failed (${res.status}).`);
  return parseFeed(await res.text());
}

/** A channel's newest uploads (about 15). */
export function uploads(channelId: string): Promise<Video[]> {
  return cached(`yt.uploads.${channelId}`, 20 * MINUTE, async () => {
    // "UULF…" is the channel's long-form uploads playlist: no Shorts, no live streams.
    const longForm = await fetchFeed(`playlist_id=UULF${channelId.slice(2)}`);
    if (longForm?.length) return longForm;
    return (await fetchFeed(`channel_id=${channelId}`)) ?? [];
  });
}

/** Run `task` over `items`, a few at a time, skipping failures. */
async function pooled<T, R>(items: T[], size: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      try {
        results.push(await task(item));
      } catch {
        /* one bad channel shouldn't sink the row */
      }
    }
  });
  await Promise.all(workers);
  return results;
}

/** Newest videos across several channels, newest first, with no channel hogging the row. */
export async function latest(channelIds: string[], limit = 24, perChannel = 3): Promise<Video[]> {
  const lists = await pooled([...new Set(channelIds)], 6, uploads);
  const time = (v: Video) => (v.published ? Date.parse(v.published) || 0 : 0);
  return lists
    .flatMap((list) => [...list].sort((a, b) => time(b) - time(a)).slice(0, perChannel))
    .sort((a, b) => time(b) - time(a))
    .slice(0, limit);
}

/* ---------- finding a channel ---------- */

/** Pull a channel id or @handle out of whatever the user pasted. Exported for tests. */
export function parseChannelInput(input: string): { id?: string; handle?: string } {
  const value = input.trim();
  const id = value.match(/(?:^|\/channel\/)(UC[\w-]{22})(?:$|[/?#])/)?.[1];
  if (id) return { id };
  const handle = value.match(/@([\w.-]+)/)?.[1] ?? (/^[\w.-]+$/.test(value) ? value : undefined);
  return handle ? { handle } : {};
}

export async function findChannel(input: string, apiKey?: string): Promise<Channel> {
  const { id, handle } = parseChannelInput(input);
  if (id) {
    const videos = await uploads(id).catch(() => []);
    return { id, name: videos[0]?.channel || id, source: 'manual' };
  }
  if (!handle) throw new Error('Paste a YouTube channel link or @handle.');

  if (apiKey) {
    const data = await api<{ items?: { id: string; snippet: { title: string } }[] }>(
      'channels',
      { part: 'snippet', forHandle: `@${handle}` },
      { key: apiKey },
    );
    const hit = data.items?.[0];
    if (hit) return { id: hit.id, name: hit.snippet.title, source: 'manual' };
    throw new Error(`No YouTube channel found for @${handle}.`);
  }

  // No key: read the channel's public page (via the local proxy) for its id and name.
  const res = await fetch(`/api/youtube/handle/${encodeURIComponent(handle)}`);
  if (!res.ok) throw new Error(`No YouTube channel found for @${handle}.`);
  const page = new DOMParser().parseFromString(await res.text(), 'text/html');
  const canonical = page.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? '';
  const found = canonical.match(/\/channel\/(UC[\w-]{22})/)?.[1];
  if (!found || !CHANNEL_ID.test(found)) throw new Error(`Couldn't look up @${handle}. Try the channel's full link.`);
  const name = page.querySelector('meta[property="og:title"]')?.getAttribute('content') || `@${handle}`;
  return { id: found, name, source: 'manual' };
}

/* ---------- Data API ---------- */

export interface Auth {
  /** OAuth access token from Google sign-in. */
  token?: string;
  /** API key. */
  key?: string;
}

async function api<T>(
  path: string,
  params: Record<string, string | number>,
  auth: Auth,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const url = new URL(`${API}/${path}`);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, String(value));
  const headers: Record<string, string> = { accept: 'application/json' };
  if (auth.token) headers.authorization = `Bearer ${auth.token}`;
  else if (auth.key) url.searchParams.set('key', auth.key);
  else throw new Error('Sign in with Google or add a YouTube API key first.');
  if (init.body !== undefined) headers['content-type'] = 'application/json';

  const res = await fetch(url, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (!res.ok) {
    const detail = (await res.json().catch(() => undefined)) as { error?: { message?: string } } | undefined;
    throw new Error(detail?.error?.message || `YouTube request failed (${res.status}).`);
  }
  return (res.status === 204 ? undefined : await res.json().catch(() => undefined)) as T;
}

interface ApiVideo {
  id: string;
  snippet: { title: string; channelTitle: string; channelId: string; publishedAt: string };
  statistics?: { viewCount?: string };
}

/** What's popular on YouTube in a region. Needs an API key. */
export function popularVideos(key: string, region: string): Promise<Video[]> {
  return cached(`yt.popular.${region}`, HOUR, async () => {
    const data = await api<{ items?: ApiVideo[] }>(
      'videos',
      { part: 'snippet,statistics', chart: 'mostPopular', regionCode: region, maxResults: 24 },
      { key },
    );
    return (data.items ?? []).map((v) => ({
      id: v.id,
      title: v.snippet.title,
      channel: v.snippet.channelTitle,
      channelId: v.snippet.channelId,
      published: v.snippet.publishedAt,
      views: v.statistics?.viewCount ? Number(v.statistics.viewCount) : undefined,
    }));
  });
}

/** The signed-in user's subscriptions (most relevant first, up to 150). */
export async function mySubscriptions(token: string): Promise<Channel[]> {
  const channels: Channel[] = [];
  let pageToken = '';
  for (let page = 0; page < 3; page++) {
    const data = await api<{
      items?: { snippet: { title: string; resourceId: { channelId: string } } }[];
      nextPageToken?: string;
    }>(
      'subscriptions',
      { part: 'snippet', mine: 'true', maxResults: 50, order: 'relevance', ...(pageToken ? { pageToken } : {}) },
      { token },
    );
    for (const item of data.items ?? []) {
      channels.push({ id: item.snippet.resourceId.channelId, name: item.snippet.title, source: 'google' });
    }
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }
  return channels;
}

export type Rating = 'like' | 'dislike' | 'none';

export async function getRating(token: string, videoId: string): Promise<Rating> {
  const data = await api<{ items?: { rating: Rating | 'unspecified' }[] }>('videos/getRating', { id: videoId }, { token });
  const rating = data.items?.[0]?.rating;
  return rating === 'like' || rating === 'dislike' ? rating : 'none';
}

/** Like / un-like a video on the user's real YouTube account. */
export async function rate(token: string, videoId: string, rating: Rating): Promise<void> {
  await api<void>('videos/rate', { id: videoId, rating }, { token }, { method: 'POST' });
}

export interface Comment {
  id: string;
  author: string;
  avatar?: string;
  text: string;
  likes: number;
  published?: string;
}

interface ApiThread {
  id: string;
  snippet: {
    topLevelComment: {
      snippet: {
        authorDisplayName: string;
        authorProfileImageUrl?: string;
        textDisplay?: string;
        textOriginal?: string;
        likeCount?: number;
        publishedAt?: string;
      };
    };
  };
}

function toComment(thread: ApiThread): Comment {
  const c = thread.snippet.topLevelComment.snippet;
  return {
    id: thread.id,
    author: c.authorDisplayName,
    avatar: c.authorProfileImageUrl,
    text: c.textOriginal ?? c.textDisplay ?? '',
    likes: c.likeCount ?? 0,
    published: c.publishedAt,
  };
}

/** Top comments on a video. Works with either sign-in or an API key. */
export async function comments(auth: Auth, videoId: string): Promise<Comment[]> {
  const data = await api<{ items?: ApiThread[] }>(
    'commentThreads',
    { part: 'snippet', videoId, order: 'relevance', maxResults: 20, textFormat: 'plainText' },
    auth,
  );
  return (data.items ?? []).map(toComment);
}

/** Post a comment on a video as the signed-in user. */
export async function postComment(token: string, videoId: string, text: string): Promise<Comment> {
  const thread = await api<ApiThread>(
    'commentThreads',
    { part: 'snippet' },
    { token },
    { method: 'POST', body: { snippet: { videoId, topLevelComment: { snippet: { textOriginal: text } } } } },
  );
  return toComment(thread);
}

/* ---------- urls ---------- */

export const watchPage = (videoId: string) => `https://www.youtube.com/watch?v=${videoId}`;

/** Thumbnail. "large" may not exist for older videos; <Thumb> falls back to "small". */
export const thumbnail = (videoId: string, size: 'small' | 'large' = 'large') =>
  `https://i.ytimg.com/vi/${videoId}/${size === 'large' ? 'hq720' : 'mqdefault'}.jpg`;
