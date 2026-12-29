import { useState, type FormEvent } from 'react';
import { useHub } from '../hub';
import { clearCache } from '../lib/cache';
import { getToken, signIn, signOut, useGoogleToken } from '../lib/google';
import { SERVICES } from '../lib/services';
import {
  addChannel,
  clearHistory,
  clearSamples,
  hasSamples,
  removeChannel,
  saveSettings,
  setGoogleChannels,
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
    const id = clientId.trim();
    if (!id) return hub.notify('Paste your Google OAuth client ID first.');
    saveSettings({ googleClientId: id });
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
        sign-in stays on this device and is only sent to Google. One-time setup: create an OAuth client ID in the Google
        Cloud console (steps in the README) and paste it here.
      </p>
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
          <input
            type="text"
            spellCheck={false}
            placeholder="Google OAuth client ID (…apps.googleusercontent.com)"
            aria-label="Google OAuth client ID"
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
          />
          <button type="button" className="btn is-primary" disabled={busy === 'google'} onClick={connect}>
            {busy === 'google' ? 'Waiting for Google…' : 'Sign in with Google'}
          </button>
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
          <p className="muted">
            Movies and shows open on the service's website in your browser — never an installed app. YouTube plays right here.
          </p>
        </section>

        <section>
          <h3>Your data</h3>
          <p className="muted">
            Your list, progress, viewing history, keys and settings are saved in this browser on this device. There is no
            StreamHub account and no StreamHub server; the only places anything is sent are the services above, to fetch
            what you see.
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
      </div>
    </Modal>
  );
}
