import { useEffect, useState } from 'react';
import { TitleCard } from '../components/Cards';
import { Grid } from '../components/Row';
import { useHub } from '../hub';
import { searchTitles } from '../lib/catalog';
import { useAsync } from '../lib/hooks';

export function SearchPage({ query }: { query: string }) {
  const { settings, live } = useHub();

  // Wait for a pause in typing before searching.
  const [term, setTerm] = useState(query);
  useEffect(() => {
    const id = window.setTimeout(() => setTerm(query), 300);
    return () => window.clearTimeout(id);
  }, [query]);

  const results = useAsync(() => searchTitles(settings, term), [term, settings.tmdbKey]);
  const titles = results.data ?? [];

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Search</h1>
          <p className="muted">
            {live
              ? 'Every movie and show. Hover a card to see which of your services has it.'
              : 'Searching the sample catalog only. Connect TMDB in Settings to search everything.'}
          </p>
        </div>
      </header>

      {results.error ? (
        <p className="empty">{results.error.message}</p>
      ) : !term.trim() ? (
        <p className="empty">Type a title above.</p>
      ) : results.loading && !titles.length ? (
        <p className="empty">Searching…</p>
      ) : titles.length === 0 ? (
        <p className="empty">Nothing found for “{term}”.</p>
      ) : (
        <Grid>
          {titles.map((t) => (
            <TitleCard key={t.key} title={t} />
          ))}
        </Grid>
      )}
    </div>
  );
}
