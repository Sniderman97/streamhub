import { useEffect, useState, type FormEvent } from 'react';
import { useHub } from '../hub';
import { clearCache } from '../lib/cache';
import {
  type AppInfo,
  appInfo,
  checkForUpdates,
  isDesktop,
  onUpdateStatus,
  restartApp,
  setAutoUpdate,
  type UpdateStatus,
} from '../lib/desktop';
import { BUILT_IN_CLIENT_ID, clientIdFor, getToken, signIn, signOut, useGoogleToken } from '../lib/google';
import { opensInApp } from '../lib/launch';
import { SERVICES } from '../lib/services';
import {
  addChannel,
  clearHistory,
  clearSamples,
  hasSamples,
  removeChannel,
  saveSettings,
  setGoogleChannels,
  setOpenMode,
  toggleService,
  useStore,
} from '../lib/store';
import { checkKey } from '../lib/tmdb';
import { findChannel, mySubscriptions } from '../lib/youtube';
import { Icon } from './Icon';
import { Modal } from './Modal';

const REGIONS: [code: string, name: string][] = [
  ['US', 'United States'],
  ['CA', 'Canada'],
  ['GB', 'United Kingdom'],
  ['IE', 'Ireland'],
  ['AU', 'Australia'],
  ['NZ', 'New Zealand'],
  ['DE', 'Germany'],
  ['FR', 'France'],
  ['ES', 'Spain'],
  ['IT', 'Italy'],
  ['NL', 'Netherlands'],
  ['SE', 'Sweden'],
  ['BR', 'Brazil'],
  ['MX', 'Mexico'],
  ['JP', 'Japan'],
  ['IN', 'India'],
];

function message(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function TmdbSection() {
  const hub = useHub();
  const [key, setKey] = useState(hub.settings.tmdbKey);
  const [status, setStatus] = useState<{ ok: boolean; text: string }>();
  const [busy, setBusy] = useState(false);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const value = key.trim();
    if (!value) {
      saveSettings({ tmdbKey: '' });
      setStatus({ ok: true, text: 'Removed. Showing the built-in sample catalog.' });
      return;
    }
    setBusy(true);
    try {
      if (await checkKey(value)) {
        saveSettings({ tmdbKey: value });
        clearCache();
        setStatus({ ok: true, text: 'Connected. Your shelves now show live titles.' });
      } else {
        setStatus({ ok: false, text: "TMDB didn't accept that key. Double-check you copied all of it." });
      }
    } catch (err) {
      setStatus({ ok: false, text: message(err, "Couldn't reach TMDB.") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <h3>Movies &amp; shows</h3>
      <p className="muted">
        Live titles, artwork, trailers and “which service has it” come from TMDB. It needs a free API key:{' '}
        <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener">
          get one at themoviedb.org
        </a>{' '}
        (either the “API Key” or the “API Read Access Token” works). Without one you see a small sample catalog.
      </p>
      <form className="field-row" onSubmit={save}>
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder="TMDB API key"
          aria-label="TMDB API key"
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        <button type="submit" className="btn is-primary" disabled={busy}>
          {busy ? 'Checking…' : 'Save'}
        </button>
      </form>
      {status && <p className={status.ok ? 'note is-ok' : 'note is-bad'}>{status.text}</p>}

      <label className="field">
        <span>Country (what's available differs by country)</span>
        <select
          value={hub.settings.region}
          onChange={(e) => {
            saveSettings({ region: e.target.value });
          }}
        >
          {REGIONS.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      </label>
    </section>
  );
}

function YouTubeSection() {
  const hub = useHub();
  const token = useGoogleToken();
  const { channels, googleClientId, youtubeKey } = hub.settings;
  const [clientId, setClientId] = useState(googleClientId);
  // A copy with a client ID built in needs no field, unless the person brought their own.
  const [ownId, setOwnId] = useState(
    !BUILT_IN_CLIENT_ID || (!!googleClientId.trim() && googleClientId.trim() !== BUILT_IN_CLIENT_ID),
  );
  const [apiKey, setApiKey] = useState(youtubeKey);
  const [channelInput, setChannelInput] = useState('');
  const [busy, setBusy] = useState<'google' | 'channel'>();
  const fromGoogle = channels.filter((c) => c.source === 'google').length;
  const manual = channels.filter((c) => c.source !== 'google');

  const sync = async (accessToken: string) => {
    const subscriptions = await mySubscriptions(accessToken);
    setGoogleChannels(subscriptions);
    hub.notify(`Synced ${subscriptions.length} YouTube subscription${subscriptions.length === 1 ? '' : 's'}.`);
  };

  const connect = async () => {
    const own = ownId ? clientId.trim() : '';
    const id = clientIdFor(own);
    if (!id) return hub.notify('Paste your Google OAuth client ID first.');
    // Only a person's own ID is saved, so a copy keeps following its built-in one.
    saveSettings({ googleClientId: own === BUILT_IN_CLIENT_ID ? '' : own });
    setBusy('google');
    try {
      await signIn(id);
      const fresh = getToken();
      if (fresh) await sync(fresh);
    } catch (err) {
      hub.notify(message(err, 'Google sign-in failed.'));
    } finally {
      setBusy(undefined);
    }
  };

  const resync = async () => {
    if (!token) return;
    setBusy('google');
    try {
      await sync(token);
    } catch (err) {
      hub.notify(message(err, "Couldn't read your subscriptions."));
    } finally {
      setBusy(undefined);
    }
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!channelInput.trim()) return;
    setBusy('channel');
    try {
      const channel = await findChannel(channelInput, youtubeKey.trim() || undefined);
      addChannel(channel);
      setChannelInput('');
      hub.notify(`Following ${channel.name}.`);
    } catch (err) {
      hub.notify(message(err, "Couldn't find that channel."));
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <section>
      <h3>YouTube</h3>

      <h4>Channels you follow here</h4>
      <p className="muted">New uploads from these channels show up on Home and in the YouTube section. No account needed.</p>
      <ul className="chip-list">
        {manual.map((c) => (
          <li key={c.id} className="chip">
            {c.name}
            <button type="button" aria-label={`Stop following ${c.name}`} onClick={() => removeChannel(c.id)}>
              <Icon name="close" size={14} />
            </button>
          </li>
        ))}
        {fromGoogle > 0 && <li className="chip is-static">+ {fromGoogle} from your Google account</li>}
      </ul>
      <form className="field-row" onSubmit={add}>
        <input
          type="text"
          placeholder="Channel link or @handle"
          aria-label="Channel link or handle"
          value={channelInput}
          onChange={(e) => setChannelInput(e.target.value)}
        />
        <button type="submit" className="btn" disabled={busy === 'channel'}>
          {busy === 'channel' ? 'Finding…' : 'Follow'}
        </button>
      </form>

      <h4>Sign in with Google</h4>
      <p className="muted">
        Pulls in your real YouTube subscriptions, and lets Like and Comment in the player act on your YouTube account. Your
        sign-in stays on this device and is only sent to Google.
        {!BUILT_IN_CLIENT_ID &&
          ' One-time setup: create an OAuth client ID in the Google Cloud console (steps in the README) and paste it here.'}
        {isDesktop && ' Google sign-in opens in your browser and comes straight back.'}
      </p>
      {BUILT_IN_CLIENT_ID && !token && (
        <p className="muted">
          If Google answers “Access blocked”, ask whoever shared StreamHub with you to add your Google address to their
          list of testers, then try again.
        </p>
      )}
      {token ? (
        <div className="field-row">
          <span className="note is-ok">Signed in to Google.</span>
          <button type="button" className="btn" disabled={busy === 'google'} onClick={resync}>
            {busy === 'google' ? 'Syncing…' : fromGoogle ? 'Re-sync subscriptions' : 'Sync my subscriptions'}
          </button>
          <button type="button" className="btn is-quiet" onClick={signOut}>
            Sign out
          </button>
        </div>
      ) : (
        <div className="field-row">
          {ownId && (
            <input
              type="text"
              spellCheck={false}
              placeholder={
                BUILT_IN_CLIENT_ID
                  ? 'Your own client ID (leave empty to use the built-in one)'
                  : 'Google OAuth client ID (…apps.googleusercontent.com)'
              }
              aria-label="Google OAuth client ID"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
            />
          )}
          <button type="button" className="btn is-primary" disabled={busy === 'google'} onClick={connect}>
            {busy === 'google' ? 'Waiting for Google…' : 'Sign in with Google'}
          </button>
          {!ownId && (
            <button type="button" className="btn is-quiet" onClick={() => setOwnId(true)}>
              Use my own client ID
            </button>
          )}
        </div>
      )}

      <h4>YouTube API key (optional)</h4>
      <p className="muted">Adds a “Popular on YouTube” shelf and lets comments load without signing in.</p>
      <form
        className="field-row"
        onSubmit={(e) => {
          e.preventDefault();
          saveSettings({ youtubeKey: apiKey.trim() });
          hub.notify(apiKey.trim() ? 'YouTube API key saved.' : 'YouTube API key removed.');
        }}
      >
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder="YouTube Data API key"
          aria-label="YouTube Data API key"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
        />
        <button type="submit" className="btn">
          Save
        </button>
      </form>
    </section>
  );
}

function updateText(status: UpdateStatus): string {
  switch (status.state) {
    case 'checking':
      return 'Checking for a newer version…';
    case 'current':
      return 'You have the latest version.';
    case 'downloading':
      return `Downloading version ${status.version}…`;
    case 'ready':
      return `Version ${status.version} is ready to install.`;
    case 'failed':
      return status.detail || "Couldn't check for updates.";
    default:
      return 'Not checked yet.';
  }
}

/** Desktop app: which version this is, and keeping it up to date. */
function AppSection() {
  const hub = useHub();
  const [info, setInfo] = useState<AppInfo>();
  const [status, setStatus] = useState<UpdateStatus>();

  useEffect(() => {
    let showing = true;
    appInfo().then(
      (answer) => {
        if (!showing) return;
        setInfo(answer);
        setStatus(answer.status);
      },
      () => undefined,
    );
    const stop = onUpdateStatus(setStatus);
    return () => {
      showing = false;
      stop();
    };
  }, []);

  if (!info || !status) return null;
  const busy = status.state === 'checking' || status.state === 'downloading';

  return (
    <section>
      <h3>This app</h3>
      <p className="muted">StreamHub for Windows, version {info.version}.</p>
      {info.updates ? (
        <>
          <label className="switch">
            <input
              type="checkbox"
              checked={hub.settings.autoUpdate}
              onChange={(e) => {
                saveSettings({ autoUpdate: e.target.checked });
                setAutoUpdate(e.target.checked);
              }}
            />
            <span>Keep StreamHub up to date automatically</span>
          </label>
          <p className="muted">
            New versions come from StreamHub's page on GitHub. Each one is checked to be genuine before it is used, and
            goes in the next time you open the app.
          </p>
          <div className="field-row">
            <span className={status.state === 'failed' ? 'note is-bad' : 'note is-ok'}>{updateText(status)}</span>
            {status.state === 'ready' ? (
              <button type="button" className="btn is-primary" onClick={restartApp}>
                Restart and install
              </button>
            ) : (
              <button type="button" className="btn" disabled={busy} onClick={checkForUpdates}>
                Check now
              </button>
            )}
          </div>
          {info.problem && (
            <p className="note is-bad">
              {info.problem}{' '}
              {info.releasesPage && (
                <a href={info.releasesPage} target="_blank" rel="noopener">
                  Or download the newest version yourself.
                </a>
              )}
            </p>
          )}
        </>
      ) : (
        <p className="muted">This copy doesn't update itself. To get a newer version, ask whoever sent it to you.</p>
      )}
    </section>
  );
}

/** Desktop app: the licence notices for the software built into it, fetched when opened. */
function Notices() {
  const [text, setText] = useState<string>();
  return (
    <details
      className="notices"
      onToggle={(e) => {
        if (!e.currentTarget.open || text !== undefined) return;
        fetch('/third-party-notices.txt')
          .then((response) => (response.ok ? response.text() : ''))
          .then(setText, () => setText(''));
      }}
    >
      <summary>Open-source notices</summary>
      <pre>{text === undefined ? 'Loading…' : text || "Couldn't load the notices."}</pre>
    </details>
  );
}

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const hub = useHub();
  const library = hub.library;
  const historyCount = useStore((s) => Object.keys(s.history).length);

  return (
    <Modal label="Settings" className="settings" onClose={onClose}>
      <div className="settings-body">
        <h2>Settings</h2>

        <section>
          <h3>Your services</h3>
          <p className="muted">Turn on the ones you subscribe to. The hub only recommends things you can actually watch.</p>
          <div className="service-toggles">
            {SERVICES.map((s) => {
              const on = hub.settings.services.includes(s.id);
              return (
                <button key={s.id} type="button" className="service-toggle" aria-pressed={on} onClick={() => toggleService(s.id)}>
                  <i style={{ background: s.color }} />
                  {s.name}
                  {on && <Icon name="check" size={15} />}
                </button>
              );
            })}
          </div>
        </section>

        <TmdbSection />
        <YouTubeSection />

        <section>
          <h3>Playback</h3>
          <label className="switch">
            <input
              type="checkbox"
              checked={hub.settings.previews}
              onChange={(e) => saveSettings({ previews: e.target.checked })}
            />
            <span>Play trailers and video previews when I hover a card</span>
          </label>
          {isDesktop ? (
            <>
              <p className="muted">
                Movies and shows play in a StreamHub window, on the service's own website — never an installed app.
                YouTube plays right here.
              </p>
              <h4>Open in my browser instead</h4>
              <p className="muted">
                If a service won't play properly inside StreamHub, or looks worse than it does in your browser, pick it
                here. Its titles will open in your browser from then on.
              </p>
              <div className="service-toggles">
                {SERVICES.filter((s) => hub.settings.services.includes(s.id)).map((s) => {
                  const inBrowser = !opensInApp(hub.settings, s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      className="service-toggle"
                      aria-pressed={inBrowser}
                      onClick={() => setOpenMode(s.id, inBrowser ? 'app' : 'browser')}
                    >
                      <i style={{ background: s.color }} />
                      {s.name}
                      {inBrowser && <Icon name="external" size={15} />}
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <p className="muted">
              Movies and shows open on the service's website in your browser — never an installed app. YouTube plays right
              here.
            </p>
          )}
        </section>

        {isDesktop && <AppSection />}

        <section>
          <h3>Your data</h3>
          <p className="muted">
            {isDesktop
              ? 'Your list, progress, viewing history, keys, settings and your sign-ins to each service are saved on this PC, under your Windows account.'
              : 'Your list, progress, viewing history, keys and settings are saved in this browser on this device.'}{' '}
            There is no StreamHub account and no StreamHub server; the only places anything is sent are the services
            above, to fetch what you see.
          </p>
          <div className="field-row">
            {hasSamples(library) && (
              <button type="button" className="btn" onClick={clearSamples}>
                Remove the example titles
              </button>
            )}
            <button
              type="button"
              className="btn"
              disabled={!historyCount}
              onClick={() => {
                clearHistory();
                hub.notify('Viewing history cleared. Recommendations start fresh.');
              }}
            >
              Clear viewing history ({historyCount})
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                clearCache();
                hub.notify('Cached data cleared.');
              }}
            >
              Refresh cached data
            </button>
          </div>
        </section>

        <p className="credits">
          Title data and images from TMDB; this product uses the TMDB API but is not endorsed or certified by TMDB. Streaming
          availability by JustWatch. Service links via Wikidata. Not affiliated with any streaming service.
        </p>
        {isDesktop && <Notices />}
      </div>
    </Modal>
  );
}
