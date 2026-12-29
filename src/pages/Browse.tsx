import { useState } from 'react';
import { TitleRow } from '../components/Row';
import { useHub } from '../hub';
import { byGenre } from '../lib/catalog';
import { GENRES } from '../lib/genres';
import type { MediaType } from '../types';

const FILTERS: { id: MediaType | 'all'; label: string }[] = [
  { id: 'all', label: 'Everything' },
  { id: 'movie', label: 'Movies' },
  { id: 'tv', label: 'Shows' },
];

/** Movies & Shows: one shelf per genre, drawn from the user's services. */
export function Browse() {
  const { settings, live } = useHub();
  const [filter, setFilter] = useState<MediaType | 'all'>('all');
  const type = filter === 'all' ? undefined : filter;
  const scope = `${settings.tmdbKey}|${settings.region}|${settings.services.join()}|${filter}`;

  // TMDB has no Horror/Thriller/Romance genre for TV, so those shelves are movies only.
  const genres = GENRES.filter((g) => (type ? g[type].length > 0 : true));

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Movies &amp; Shows</h1>
          <p className="muted">
            {live ? 'What’s popular on your services, by genre.' : 'Sample titles by genre. Connect TMDB in Settings for the full catalog.'}
          </p>
        </div>
        <div className="segmented" role="group" aria-label="Show">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.label}
            </button>
          ))}
        </div>
      </header>

      {genres.map((genre) => (
        <TitleRow
          key={`${genre.id}:${filter}`}
          title={genre.name}
          hint={!type && !genre.tv.length ? 'Movies' : !type && !genre.movie.length ? 'Shows' : undefined}
          load={() => byGenre(settings, genre, type)}
          deps={[scope, genre.id]}
        />
      ))}
    </div>
  );
}
