import { VideoCard } from '../components/Cards';
import { Row } from '../components/Row';
import { useHub } from '../hub';
import { useGoogleToken } from '../lib/google';
import { useAsync } from '../lib/hooks';
import { service } from '../lib/services';
import { latest, popularVideos, uploads } from '../lib/youtube';
import type { Channel } from '../types';

function ChannelRow({ channel }: { channel: Channel }) {
  const videos = useAsync(() => uploads(channel.id), [channel.id]);
  return (
    <Row title={channel.name} loading={videos.loading && !videos.data}>
      {videos.data?.map((v) => <VideoCard key={v.id} video={v} />)}
    </Row>
  );
}

/** YouTube's own section: your channels, trailers from your services, and what's popular. */
export function YouTubePage() {
  const hub = useHub();
  const token = useGoogleToken();
  const { channels, services, youtubeKey, region } = hub.settings;

  const mine = channels.slice(0, 40).map((c) => c.id);
  const fromGoogle = channels.some((c) => c.source === 'google');
  const feed = useAsync(() => latest(mine, 30, 3), [mine.join()]);

  const official = services.map((id) => service(id).youtube).filter((id): id is string => !!id);
  const trailers = useAsync(() => latest(official, 30, 3), [official.join()]);

  const key = youtubeKey.trim();
  const popular = useAsync(() => (key ? popularVideos(key, region) : Promise.resolve([])), [key, region]);

  // A shelf each for hand-picked channels (e.g. Warhammer), so they're easy to find.
  const pinned = channels.filter((c) => c.source !== 'google').slice(0, 6);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>YouTube</h1>
          <p className="muted">Videos play right here. Hover a card for a preview.</p>
        </div>
        {!token && (
          <button type="button" className="btn" onClick={hub.openSettings}>
            Sign in with Google for your subscriptions
          </button>
        )}
      </header>

      <Row
        title={fromGoogle ? 'From your subscriptions' : 'From channels you follow'}
        hint={channels.length ? undefined : 'Follow a channel in Settings to fill this shelf.'}
        loading={feed.loading && !feed.data}
        error={feed.error?.message}
      >
        {feed.data?.map((v) => <VideoCard key={v.id} video={v} />)}
      </Row>

      <Row
        title="Fresh trailers from your services"
        hint="Straight from the services' official channels."
        loading={trailers.loading && !trailers.data}
        error={trailers.error?.message}
      >
        {trailers.data?.map((v) => <VideoCard key={v.id} video={v} />)}
      </Row>

      {key && (
        <Row title="Popular on YouTube" loading={popular.loading && !popular.data} error={popular.error?.message}>
          {popular.data?.map((v) => <VideoCard key={v.id} video={v} />)}
        </Row>
      )}

      {pinned.map((channel) => (
        <ChannelRow key={channel.id} channel={channel} />
      ))}
    </div>
  );
}
