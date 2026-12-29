import { useHub } from '../hub';
import { episodeLabel } from '../lib/progress';
import { inUserOrder, service } from '../lib/services';
import type { LibraryEntry, Title } from '../types';
import { Icon } from './Icon';
import { Thumb } from './Media';

/** The big banner at the top of Home: what you're in the middle of, or the top pick. */
export function Hero({ title, entry }: { title: Title; entry?: LibraryEntry }) {
  const hub = useHub();
  const primary = entry?.service ?? inUserOrder(title.services ?? [], hub.settings.services)[0];
  const resuming = entry?.status === 'watching';
  const action = resuming && title.mediaType === 'tv' ? `Resume ${episodeLabel(entry)}` : resuming ? 'Resume' : 'Play';
  const meta = [title.year, title.mediaType === 'tv' ? 'Series' : 'Movie', title.rating ? `★ ${title.rating.toFixed(1)}` : null]
    .filter(Boolean)
    .join(' · ');

  return (
    <section className="hero">
      <div className="hero-art">
        <Thumb src={title.heroImage ?? title.image} fallback={title.image} name={title.name} />
      </div>
      <div className="hero-body">
        <p className="eyebrow">{resuming ? 'Continue watching' : 'Featured'}</p>
        <h1>{title.name}</h1>
        <p className="hero-meta">{meta}</p>
        {title.overview && <p className="hero-overview">{title.overview}</p>}
        <div className="hero-actions">
          <button type="button" className="btn is-primary" onClick={() => hub.playTitle(title, entry)}>
            <Icon name="play" />
            {action}
            {primary ? ` on ${service(primary).name}` : ''}
          </button>
          <button type="button" className="btn" onClick={() => hub.openDetails(title)}>
            <Icon name="info" />
            More info
          </button>
        </div>
      </div>
    </section>
  );
}
