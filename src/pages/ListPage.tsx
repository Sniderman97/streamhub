import { TitleCard } from '../components/Cards';
import { Grid } from '../components/Row';
import { useHub } from '../hub';
import type { LibraryEntry, Status } from '../types';

const SECTIONS: { status: Status; title: string }[] = [
  { status: 'watching', title: 'Watching' },
  { status: 'watchlist', title: 'Want to watch' },
  { status: 'finished', title: 'Finished' },
];

const byRecent = (a: LibraryEntry, b: LibraryEntry) => b.updatedAt - a.updatedAt;

export function ListPage() {
  const { library } = useHub();
  const entries = Object.values(library);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>My List</h1>
          <p className="muted">
            Streaming services don't share your watch history with other apps, so the hub keeps its own. Use the ✓ on a card
            after each episode and it will always know what's next.
          </p>
        </div>
      </header>

      {entries.length === 0 && <p className="empty">Nothing here yet. Use the + on any title to add it.</p>}

      {SECTIONS.map(({ status, title }) => {
        const items = entries.filter((e) => e.status === status).sort(byRecent);
        if (!items.length) return null;
        return (
          <section key={status} className="page-section">
            <h2>{title}</h2>
            <Grid>
              {items.map((e) => (
                <TitleCard key={e.title.key} title={e.title} entry={e} />
              ))}
            </Grid>
          </section>
        );
      })}
    </div>
  );
}
