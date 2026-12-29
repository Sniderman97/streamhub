import { useCallback, useState } from 'react';
import { cx, useHub } from '../hub';
import { titleInfo } from '../lib/catalog';
import { compact, timeAgo } from '../lib/hooks';
import { episodeLabel, showProgress } from '../lib/progress';
import { inUserOrder, service } from '../lib/services';
import { addToLibrary, markWatched, removeFromLibrary } from '../lib/store';
import { thumbnail } from '../lib/youtube';
import type { LibraryEntry, ServiceId, Title, Video } from '../types';
import { Icon } from './Icon';
import { Badge, ServiceBadge, Thumb } from './Media';
import { PreviewFrame, useHoverPreview } from './Preview';

/** Trailers open on studio logos and black; hover previews skip past them. */
const TRAILER_LEAD_IN_SECONDS = 4;

function titleMeta(title: Title, entry?: LibraryEntry): string {
  if (entry?.status === 'watching') {
    return title.mediaType === 'tv' ? `${episodeLabel(entry)} up next` : 'Movie · pick up where you left off';
  }
  if (entry?.status === 'finished') return 'Finished';
  return [title.year, title.mediaType === 'tv' ? 'Series' : 'Movie', title.rating ? `★ ${title.rating.toFixed(1)}` : null]
    .filter(Boolean)
    .join(' · ');
}

/**
 * A movie/show title card. Click = open it on the streaming service's website.
 * Pass `entry` when the card represents something in the user's list (shows progress).
 */
export function TitleCard({ title, entry }: { title: Title; entry?: LibraryEntry }) {
  const hub = useHub();
  // Rows like search and genres don't know the service up front; we learn it on hover.
  const [learned, setLearned] = useState<ServiceId[]>();

  const resolve = useCallback(async () => {
    const info = await titleInfo(hub.settings, title);
    setLearned(info.services);
    return title.trailer ?? info.trailer;
  }, [hub.settings, title]);
  const preview = useHoverPreview(hub.settings.previews, resolve);

  const listed = hub.library[title.key];
  const services = entry?.service
    ? [entry.service]
    : inUserOrder(title.services?.length ? title.services : (learned ?? []), hub.settings.services);
  const primary = services[0];
  const progress =
    entry?.status === 'watching' && title.mediaType === 'tv'
      ? showProgress(entry.title.seasons, entry.season, entry.episode)
      : undefined;

  return (
    <article className={cx('card', preview.videoId && 'is-previewing')} {...preview.handlers}>
      <div className="card-media">
        <Thumb
          src={title.image}
          fallback={title.trailer ? thumbnail(title.trailer, 'small') : undefined}
          name={title.name}
        />
        {preview.videoId && <PreviewFrame videoId={preview.videoId} start={TRAILER_LEAD_IN_SECONDS} />}
        <div className="card-shade" />
        {primary && (
          <div className="card-badges">
            <ServiceBadge id={primary} />
            {services.length > 1 && <span className="badge">+{services.length - 1}</span>}
          </div>
        )}
        {progress !== undefined && (
          <div className="card-progress" aria-hidden="true">
            <span style={{ width: `${Math.max(4, progress * 100)}%` }} />
          </div>
        )}
        <button
          type="button"
          className="card-hit"
          aria-label={primary ? `Play ${title.name} on ${service(primary).name}` : `Play ${title.name}`}
          onClick={() => hub.playTitle(title, entry)}
        >
          <span className="card-play">
            <Icon name="play" size={22} />
          </span>
        </button>
        <div className="card-actions">
          {entry?.status === 'watching' ? (
            <button
              type="button"
              title={title.mediaType === 'tv' ? `Watched ${episodeLabel(entry)} — move to the next` : 'Mark as watched'}
              onClick={() => {
                markWatched(title.key);
                hub.notify(
                  title.mediaType === 'tv' ? `${title.name}: ${episodeLabel(entry)} marked watched` : `${title.name} marked watched`,
                );
              }}
            >
              <Icon name="check" />
            </button>
          ) : (
            <button
              type="button"
              title={listed ? 'Remove from My List' : 'Add to My List'}
              aria-pressed={!!listed}
              onClick={() => (listed ? removeFromLibrary(title.key) : addToLibrary(title, 'watchlist'))}
            >
              <Icon name={listed ? 'check' : 'plus'} />
            </button>
          )}
          <button type="button" title="Details" onClick={() => hub.openDetails(title)}>
            <Icon name="info" />
          </button>
        </div>
      </div>
      <div className="card-text">
        <h3>{title.name}</h3>
        <p>{titleMeta(title, entry)}</p>
      </div>
    </article>
  );
}

/** A YouTube video card. Click = play it in the in-app player. */
export function VideoCard({ video }: { video: Video }) {
  const hub = useHub();
  const resolve = useCallback(() => video.id, [video.id]);
  const preview = useHoverPreview(hub.settings.previews, resolve);
  const meta = [video.channel, timeAgo(video.published), video.views ? `${compact(video.views)} views` : null]
    .filter(Boolean)
    .join(' · ');

  return (
    <article className={cx('card', preview.videoId && 'is-previewing')} {...preview.handlers}>
      <div className="card-media">
        <Thumb src={thumbnail(video.id)} fallback={thumbnail(video.id, 'small')} name={video.title} />
        {preview.videoId && <PreviewFrame videoId={preview.videoId} />}
        <div className="card-shade" />
        <div className="card-badges">
          <Badge color="#ff3b47">YouTube</Badge>
        </div>
        <button type="button" className="card-hit" aria-label={`Play ${video.title}`} onClick={() => hub.playVideo(video)}>
          <span className="card-play">
            <Icon name="play" size={22} />
          </span>
        </button>
      </div>
      <div className="card-text">
        <h3>{video.title}</h3>
        <p>{meta}</p>
      </div>
    </article>
  );
}
