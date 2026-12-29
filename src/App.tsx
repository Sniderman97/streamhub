import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DetailsDialog } from './components/DetailsDialog';
import { Icon } from './components/Icon';
import { PlayerDialog } from './components/PlayerDialog';
import { stopPreview } from './components/Preview';
import { SettingsDialog } from './components/SettingsDialog';
import { type Hub, HubContext } from './hub';
import { isLive } from './lib/catalog';
import { hello, isDesktop, onUpdateStatus } from './lib/desktop';
import { launchTitle } from './lib/launch';
import { getState, recordInterest, useStore } from './lib/store';
import { Browse } from './pages/Browse';
import { Home } from './pages/Home';
import { ListPage } from './pages/ListPage';
import { SearchPage } from './pages/SearchPage';
import { YouTubePage } from './pages/YouTubePage';
import type { LibraryEntry, Title, Video } from './types';

type View = 'home' | 'browse' | 'youtube' | 'list';

const NAV: { id: View; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'browse', label: 'Movies & Shows' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'list', label: 'My List' },
];

function viewFromHash(): View {
  const id = window.location.hash.replace(/^#\/?/, '');
  return NAV.some((n) => n.id === id) ? (id as View) : 'home';
}

export default function App() {
  const settings = useStore((s) => s.settings);
  const library = useStore((s) => s.library);

  const [view, setView] = useState<View>(viewFromHash);
  const [query, setQuery] = useState('');
  const [details, setDetails] = useState<Title>();
  const [video, setVideo] = useState<Video>();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<string>();
  const toastTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const onHash = () => setView(viewFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = useCallback((next: View) => {
    setQuery('');
    window.location.hash = next === 'home' ? '' : `/${next}`;
    setView(next);
    window.scrollTo({ top: 0 });
  }, []);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(undefined), 4000);
  }, []);

  // Desktop app: say hello, which starts its check for a newer version, and announce one
  // once it has been downloaded.
  useEffect(() => {
    if (!isDesktop) return;
    hello(getState().settings.autoUpdate);
    let announced: string | undefined;
    return onUpdateStatus((status) => {
      if (status.state !== 'ready' || !status.version || status.version === announced) return;
      announced = status.version;
      notify(`StreamHub ${status.version} is ready. It installs the next time you open the app.`);
    });
  }, [notify]);

  const hub = useMemo<Hub>(
    () => ({
      settings,
      library,
      live: isLive(settings),
      openDetails(title) {
        recordInterest(title, 1);
        setDetails(title);
      },
      playTitle(title: Title, entry?: LibraryEntry) {
        stopPreview();
        recordInterest(title, 3);
        void launchTitle(settings, title, entry).then((opened) => {
          if (!opened) {
            notify(`${title.name} isn't on your services right now.`);
            setDetails(title);
          }
        });
      },
      playVideo: setVideo,
      openSettings: () => setSettingsOpen(true),
      notify,
    }),
    [settings, library, notify],
  );

  const searching = query.trim().length > 0;

  return (
    <HubContext value={hub}>
      <header className="topbar">
        <button type="button" className="brand" onClick={() => go('home')} aria-label="StreamHub home">
          <span className="brand-mark">
            <Icon name="play" size={16} />
          </span>
          StreamHub
        </button>

        <nav aria-label="Sections">
          {NAV.map((item) => (
            <button
              key={item.id}
              type="button"
              className="nav-link"
              aria-current={!searching && view === item.id ? 'page' : undefined}
              onClick={() => go(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <label className="search">
          <Icon name="search" />
          <input
            type="search"
            placeholder="Search movies and shows"
            aria-label="Search movies and shows"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>

        <button type="button" className="icon-btn" aria-label="Settings" title="Settings" onClick={() => setSettingsOpen(true)}>
          <Icon name="settings" size={20} />
        </button>
      </header>

      <main>
        {searching ? (
          <SearchPage query={query} />
        ) : view === 'browse' ? (
          <Browse />
        ) : view === 'youtube' ? (
          <YouTubePage />
        ) : view === 'list' ? (
          <ListPage />
        ) : (
          <Home onOpenYouTube={() => go('youtube')} />
        )}
      </main>

      {details && <DetailsDialog key={details.key} title={details} onClose={() => setDetails(undefined)} />}
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
      {/* Last, so a trailer started from the details panel opens on top of it. */}
      {video && <PlayerDialog key={video.id} video={video} onClose={() => setVideo(undefined)} />}

      <div className="toast" role="status" aria-live="polite">
        {toast && <p>{toast}</p>}
      </div>
    </HubContext>
  );
}
