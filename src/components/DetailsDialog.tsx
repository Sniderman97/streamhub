import { useEffect } from 'react';
import { useHub } from '../hub';
import { watchOptions } from '../lib/catalog';
import { GENRES } from '../lib/genres';
import { useAsync } from '../lib/hooks';
import { openOnService } from '../lib/launch';
import { episodeLabel } from '../lib/progress';
import { isServiceId, service, SERVICES } from '../lib/services';
import {
  addToLibrary,
  markWatched,
  recordInterest,
  refreshTitle,
  removeFromLibrary,
  touchEntry,
  updateEntry,
} from '../lib/store';
import type { LibraryEntry, Status, Title, WatchOption } from '../types';
import { Icon } from './Icon';
import { Thumb } from './Media';
import { Modal } from './Modal';

const STATUS_LABELS: Record<Status, string> = { watching: 'Watching', watchlist: 'My List', finished: 'Finished' };

function Stepper({
  label,
  value,
  max,
  onChange,
}: {
  label: string;
  value: number;
  max?: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="stepper">
      <span>{label}</span>
      <button type="button" aria-label={`Previous ${label.toLowerCase()}`} disabled={value <= 1} onClick={() => onChange(value - 1)}>
        −
      </button>
      <output>{value}</output>
      <button
        type="button"
        aria-label={`Next ${label.toLowerCase()}`}
        disabled={max !== undefined && value >= max}
        onClick={() => onChange(value + 1)}
      >
        +
      </button>
    </div>
  );
}

function httpUrl(value: string): string | undefined {
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function Tracking({ title, entry }: { title: Title; entry?: LibraryEntry }) {
  const hub = useHub();
  if (!entry) {
    return (
      <div className="detail-actions">
        <button type="button" className="btn" onClick={() => addToLibrary(title, 'watchlist')}>
          <Icon name="plus" />
          Add to My List
        </button>
        <button type="button" className="btn" onClick={() => addToLibrary(title, 'watching')}>
          <Icon name="check" />
          I'm watching this
        </button>
      </div>
    );
  }

  const seasons = entry.title.seasons;
  return (
    <div className="tracking">
      <div className="segmented" role="group" aria-label="Status">
        {(Object.keys(STATUS_LABELS) as Status[]).map((status) => (
          <button key={status} type="button" aria-pressed={entry.status === status} onClick={() => updateEntry(title.key, { status })}>
            {STATUS_LABELS[status]}
          </button>
        ))}
      </div>

      {title.mediaType === 'tv' && (
        <div className="tracking-progress">
          <span className="tracking-label">Up next</span>
          <Stepper
            label="Season"
            value={entry.season}
            max={seasons?.length}
            onChange={(season) => updateEntry(title.key, { season, episode: 1 })}
          />
          <Stepper
            label="Episode"
            value={entry.episode}
            max={seasons?.[entry.season - 1]}
            onChange={(episode) => updateEntry(title.key, { episode })}
          />
          <button type="button" className="btn is-small" onClick={() => markWatched(title.key)}>
            <Icon name="check" size={16} />
            Watched {episodeLabel(entry)}
          </button>
        </div>
      )}

      <div className="tracking-fields">
        <label>
          <span>Open with</span>
          <select
            value={entry.service ?? ''}
            onChange={(e) => updateEntry(title.key, { service: isServiceId(e.target.value) ? e.target.value : undefined })}
          >
            <option value="">Best available</option>
            {SERVICES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Custom link (optional)</span>
          <input
            type="url"
            placeholder="https://… paste the page you watch this on"
            defaultValue={entry.customUrl ?? ''}
            onBlur={(e) => {
              const value = e.target.value.trim();
              const url = httpUrl(value);
              if (value && !url) return hub.notify('That link needs to start with https://');
              if (url !== entry.customUrl) updateEntry(title.key, { customUrl: url });
            }}
          />
        </label>
      </div>

      <button type="button" className="btn is-quiet" onClick={() => removeFromLibrary(title.key)}>
        <Icon name="trash" size={16} />
        Remove from My List
      </button>
    </div>
  );
}

/** Everything about one title: where to watch it, its trailer, and your progress. */
export function DetailsDialog({ title, onClose }: { title: Title; onClose: () => void }) {
  const hub = useHub();
  const entry = hub.library[title.key];
  const watch = useAsync(
    () => watchOptions(hub.settings, title, entry),
    [hub.settings, title.key, entry?.service],
  );
  const info = watch.data?.info;
  const full = info?.title ?? title;
  const trailer = full.trailer ?? info?.trailer;

  // Once we know the season layout, remember it on the list entry so progress can advance.
  useEffect(() => {
    if (entry && info && !entry.title.seasons && info.title.seasons) refreshTitle(title.key, info.title);
  }, [entry, info, title.key]);

  const genres = GENRES.filter((g) => full.genres?.includes(g.id)).map((g) => g.name);
  const meta = [
    full.year,
    full.mediaType === 'tv' ? (full.seasons ? `${full.seasons.length} season${full.seasons.length === 1 ? '' : 's'}` : 'Series') : 'Movie',
    full.rating ? `★ ${full.rating.toFixed(1)}` : null,
    ...genres.slice(0, 3),
  ]
    .filter(Boolean)
    .join(' · ');

  const open = (option: WatchOption) => {
    openOnService(hub.settings, full, option.url, option.service);
    recordInterest(full, 3);
    if (entry) touchEntry(title.key);
  };

  return (
    <Modal label={full.name} className="details" onClose={onClose}>
      <div className="details-art">
        <Thumb src={full.heroImage ?? full.image} fallback={full.image} name={full.name} />
        {trailer && (
          <button
            type="button"
            className="btn details-trailer"
            onClick={() => hub.playVideo({ id: trailer, title: `${full.name} — trailer`, channel: '' })}
          >
            <Icon name="play" />
            Play trailer
          </button>
        )}
      </div>

      <div className="details-body">
        <h2>{full.name}</h2>
        <p className="details-meta">{meta}</p>
        {full.overview && <p className="details-overview">{full.overview}</p>}

        <h3>Where to watch</h3>
        {watch.loading && !watch.data ? (
          <p className="muted">Checking your services…</p>
        ) : watch.error ? (
          <p className="muted">Couldn't check availability: {watch.error.message}</p>
        ) : watch.data?.options.length ? (
          <div className="watch-options">
            {watch.data.options.map((option, i) => (
              <button
                key={option.service}
                type="button"
                className={i === 0 ? 'btn is-primary' : 'btn'}
                title={option.direct ? `Opens the title's page on ${service(option.service).name}` : `Opens a search on ${service(option.service).name}`}
                onClick={() => open(option)}
              >
                <Icon name="play" />
                Watch on {service(option.service).name}
                {!option.direct && <small>via search</small>}
              </button>
            ))}
          </div>
        ) : (
          <p className="muted">
            Not on your services right now.
            {info?.elsewhere.length ? ` Streaming on: ${info.elsewhere.slice(0, 6).join(', ')}.` : ''}
          </p>
        )}
        {info?.moreInfoUrl && (
          <p className="muted">
            <a href={info.moreInfoUrl} target="_blank" rel="noopener">
              All the ways to watch <Icon name="external" size={14} />
            </a>
          </p>
        )}

        <h3>Your list</h3>
        <Tracking title={full} entry={entry} />
      </div>
    </Modal>
  );
}
