import { useEffect, useMemo, useState } from 'react';
import { TitleCard, VideoCard } from '../components/Cards';
import { Hero } from '../components/Hero';
import { Row } from '../components/Row';
import { useHub } from '../hub';
import { popularOn, recommendedForYou } from '../lib/catalog';
import { useAsync } from '../lib/hooks';
import type { Interest } from '../lib/recommend';
import { service } from '../lib/services';
import { clearSamples, getState, hasSamples, useStore } from '../lib/store';
import { latest } from '../lib/youtube';
import type { LibraryEntry, ServiceId, Title } from '../types';

type Shelf = { id: ServiceId; tv: Title[]; movie: Title[] };

/** Round-robin through several lists so no one service dominates; merges duplicates. */
export function interleave(lists: Title[][], limit: number): Title[] {
  const merged = new Map<string, Title>();
  const longest = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < longest && merged.size < limit; i++) {
    for (const list of lists) {
      const title = list[i];
      if (!title) continue;
      const seen = merged.get(title.key);
      if (seen) seen.services = [...new Set([...(seen.services ?? []), ...(title.services ?? [])])];
      else merged.set(title.key, { ...title });
    }
  }
  return [...merged.values()].slice(0, limit);
}

/** What the user has shown interest in: things they opened/played, plus their real list. */
function interestsFrom(history: Record<string, Interest>, entries: LibraryEntry[]): Interest[] {
  const merged = new Map<string, Interest>(Object.entries(history).map(([key, value]) => [key, { ...value }]));
  for (const entry of entries) {
    if (entry.sample) continue; // examples aren't the user's taste
    const points = entry.status === 'watchlist' ? 2 : 4;
    const seen = merged.get(entry.title.key);
    if (seen) seen.score += points;
    else merged.set(entry.title.key, { title: entry.title, score: points, at: entry.updatedAt });
  }
  return [...merged.values()];
}

/** The user's taste right now, and the titles not worth recommending back to them. */
function readTaste(): { interests: Interest[]; exclude: Set<string> } {
  const state = getState();
  const interests = interestsFrom(state.history, Object.values(state.library));
  const exclude = new Set(Object.keys(state.library));
  for (const [key, interest] of Object.entries(state.history)) if (interest.score >= 3) exclude.add(key);
  return { interests, exclude };
}

const byRecent = (a: LibraryEntry, b: LibraryEntry) => b.updatedAt - a.updatedAt;

export function Home({ onOpenYouTube }: { onOpenYouTube: () => void }) {
  const hub = useHub();
  const { settings, library } = hub;
  const entries = useMemo(() => Object.values(library), [library]);
  const watching = entries.filter((e) => e.status === 'watching').sort(byRecent);
  const watchlist = entries.filter((e) => e.status === 'watchlist').sort(byRecent);

  // Services TMDB can tell us about (Warhammer TV, for one, isn't in its data).
  const services = settings.services.filter((id) => service(id).tmdbIds.length > 0);
  const scope = `${settings.tmdbKey}|${settings.region}|${services.join()}`;

  const shelves = useAsync<Shelf[]>(
    () =>
      Promise.all(
        services.map(async (id) => {
          const [tv, movie] = await Promise.all([popularOn(settings, id, 'tv'), popularOn(settings, id, 'movie')]);
          return { id, tv, movie };
        }),
      ),
    [scope],
  );

  const trending = useMemo(
    () => interleave((shelves.data ?? []).flatMap((s) => [s.tv, s.movie]), 24),
    [shelves.data],
  );

  // Recommendations are worked out when Home opens (not on every click), so the shelf
  // doesn't reshuffle under the mouse while browsing. The one exception: an empty shelf
  // fills as soon as there is something to go on.
  const [taste, setTaste] = useState(readTaste);
  const history = useStore((s) => s.history);
  useEffect(() => {
    if (taste.interests.length > 0) return;
    const next = readTaste();
    if (next.interests.length > 0) setTaste(next);
  }, [taste, history, library]);
  const picks = useAsync(() => recommendedForYou(settings, taste.interests, taste.exclude), [scope, taste]);

  const channelIds = settings.channels.slice(0, 40).map((c) => c.id);
  const videos = useAsync(() => latest(channelIds, 18, 2), [channelIds.join()]);

  const featured = watching[0] ?? (trending[0] ? { title: trending[0] } : undefined);

  return (
    <>
      {featured && <Hero title={featured.title} entry={'status' in featured ? featured : undefined} />}

      {!hub.live && (
        <div className="banner">
          <p>
            <strong>You're looking at sample titles.</strong> Add a free TMDB key to see what's actually on your services
            right now, with search and full recommendations.
          </p>
          <button type="button" className="btn is-primary is-small" onClick={hub.openSettings}>
            Connect TMDB
          </button>
        </div>
      )}
      {shelves.error && (
        <div className="banner is-bad">
          <p>{shelves.error.message}</p>
          <button type="button" className="btn is-small" onClick={hub.openSettings}>
            Open Settings
          </button>
        </div>
      )}

      <Row
        title="Continue watching"
        hint={hasSamples(library) ? 'A few examples to show how tracking works — tick ✓ after an episode to move on.' : undefined}
        action={
          hasSamples(library) ? (
            <button type="button" className="btn is-quiet is-small" onClick={clearSamples}>
              Clear examples
            </button>
          ) : undefined
        }
      >
        {watching.map((e) => (
          <TitleCard key={e.title.key} title={e.title} entry={e} />
        ))}
      </Row>

      {taste.interests.length === 0 ? (
        <section className="row">
          <header className="row-head">
            <div>
              <h2>Recommended for you</h2>
              <p>
                Open or play a few things and this shelf fills with picks based on what you've looked at. That history never
                leaves this device.
              </p>
            </div>
          </header>
        </section>
      ) : (
        <Row
          title="Recommended for you"
          hint="Based on what you've opened and played here. Stays on this device."
          loading={picks.loading && !picks.data}
        >
          {picks.data?.map((t) => <TitleCard key={t.key} title={t} />)}
        </Row>
      )}

      <Row title="Trending on your services" loading={shelves.loading && !shelves.data}>
        {trending.map((t) => (
          <TitleCard key={t.key} title={t} />
        ))}
      </Row>

      <Row
        title="New on YouTube"
        hint="Latest from the channels you follow."
        loading={videos.loading && !videos.data}
        action={
          <button type="button" className="btn is-quiet is-small" onClick={onOpenYouTube}>
            All YouTube
          </button>
        }
      >
        {videos.data?.map((v) => <VideoCard key={v.id} video={v} />)}
      </Row>

      <Row title="My List">
        {watchlist.map((e) => (
          <TitleCard key={e.title.key} title={e.title} entry={e} />
        ))}
      </Row>

      {shelves.data?.map((shelf) => (
        <Row key={shelf.id} title={`Popular on ${service(shelf.id).name}`}>
          {interleave([shelf.tv, shelf.movie], 20).map((t) => (
            <TitleCard key={t.key} title={t} />
          ))}
        </Row>
      ))}
    </>
  );
}
