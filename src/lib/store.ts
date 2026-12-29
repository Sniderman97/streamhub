import { useSyncExternalStore } from 'react';
import type { Channel, LibraryEntry, OpenMode, ServiceId, Settings, Status, Title } from '../types';
import { nextEpisode } from './progress';
import type { Interest } from './recommend';
import { sampleLibrary } from './sample';
import { ALL_SERVICE_IDS, isServiceId } from './services';

/**
 * Everything the user owns — settings, API keys, their list and progress — lives in this
 * browser's localStorage. Nothing is sent anywhere except the API calls they've configured.
 */

const STORAGE_KEY = 'streamhub.v1';

export interface AppState {
  settings: Settings;
  library: Record<string, LibraryEntry>;
  /** Titles the user has opened or played here; drives local recommendations. */
  history: Record<string, Interest>;
  /** The example entries have been added once (and may have been removed since). */
  seeded: boolean;
}

const HISTORY_LIMIT = 150;

const DEFAULT_CHANNELS: Channel[] = [{ id: 'UCwdh3MTrFq3sXlB4ct8B-Fg', name: 'Warhammer', source: 'manual' }];

function defaults(): AppState {
  return {
    settings: {
      services: [...ALL_SERVICE_IDS],
      openIn: {},
      autoUpdate: true,
      region: 'US',
      tmdbKey: import.meta.env.VITE_TMDB_KEY ?? '',
      youtubeKey: import.meta.env.VITE_YOUTUBE_KEY ?? '',
      googleClientId: '', // the person's own; a built-in one is not saved (lib/google.ts)
      channels: DEFAULT_CHANNELS,
      previews: true,
    },
    library: {},
    history: {},
    seeded: false,
  };
}

function load(): AppState {
  const base = defaults();
  let state = base;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<AppState>;
      const settings = { ...base.settings, ...saved.settings };
      settings.services = (settings.services ?? []).filter(isServiceId);
      settings.openIn = settings.openIn && typeof settings.openIn === 'object' ? settings.openIn : {};
      state = { settings, library: saved.library ?? {}, history: saved.history ?? {}, seeded: !!saved.seeded };
    }
  } catch {
    /* unreadable storage: start fresh */
  }
  if (!state.seeded) state = { ...state, seeded: true, library: { ...sampleLibrary(), ...state.library } };
  return state;
}

let state = load();
const listeners = new Set<() => void>();

function commit(next: AppState): void {
  state = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* storage full or blocked: keep working in memory */
  }
  listeners.forEach((notify) => notify());
}

function subscribe(notify: () => void): () => void {
  listeners.add(notify);
  return () => listeners.delete(notify);
}

// The hub open in two tabs or windows: pick up what the other one saved, so they
// don't overwrite each other's changes.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== null && e.key !== STORAGE_KEY) return;
    state = load();
    listeners.forEach((notify) => notify());
  });
}

/** Subscribe a component to part of the state. The selector must return a stored reference. */
export function useStore<T>(select: (s: AppState) => T): T {
  return useSyncExternalStore(subscribe, () => select(state));
}

export const getState = (): AppState => state;

/* ---------- settings ---------- */

export function saveSettings(patch: Partial<Settings>): void {
  commit({ ...state, settings: { ...state.settings, ...patch } });
}

/** Desktop app: send a service's titles to the regular browser, or back to the in-app player. */
export function setOpenMode(id: ServiceId, mode: OpenMode): void {
  saveSettings({ openIn: { ...state.settings.openIn, [id]: mode } });
}

export function toggleService(id: ServiceId): void {
  const mine = state.settings.services;
  // Keep the catalog's order so rows don't jump around.
  const next = mine.includes(id) ? mine.filter((s) => s !== id) : ALL_SERVICE_IDS.filter((s) => s === id || mine.includes(s));
  saveSettings({ services: next });
}

export function addChannel(channel: Channel): void {
  if (state.settings.channels.some((c) => c.id === channel.id)) return;
  saveSettings({ channels: [...state.settings.channels, channel] });
}

export function removeChannel(id: string): void {
  saveSettings({ channels: state.settings.channels.filter((c) => c.id !== id) });
}

/** Replace the channels that came from Google with a fresh list; hand-added ones stay. */
export function setGoogleChannels(fromGoogle: Channel[]): void {
  const manual = state.settings.channels.filter((c) => c.source !== 'google');
  const manualIds = new Set(manual.map((c) => c.id));
  saveSettings({ channels: [...manual, ...fromGoogle.filter((c) => !manualIds.has(c.id))] });
}

/* ---------- library ---------- */

function putEntry(entry: LibraryEntry): void {
  commit({ ...state, library: { ...state.library, [entry.title.key]: entry } });
}

export function addToLibrary(title: Title, status: Status): void {
  const now = Date.now();
  const existing = state.library[title.key];
  putEntry({
    season: existing?.season ?? 1,
    episode: existing?.episode ?? 1,
    service: existing?.service,
    customUrl: existing?.customUrl,
    addedAt: existing?.addedAt ?? now,
    title: { ...existing?.title, ...title },
    status,
    sample: false,
    updatedAt: now,
  });
}

export function updateEntry(key: string, patch: Partial<Omit<LibraryEntry, 'title'>> & { title?: Title }): void {
  const entry = state.library[key];
  if (!entry) return;
  putEntry({ ...entry, ...patch, sample: false, updatedAt: Date.now() });
}

/** Fold freshly fetched details (season counts, artwork) into a saved entry. */
export function refreshTitle(key: string, title: Title): void {
  const entry = state.library[key];
  if (entry) putEntry({ ...entry, title: { ...entry.title, ...title } });
}

/** Bump an entry to the top of "Continue watching" without changing anything else. */
export function touchEntry(key: string): void {
  const entry = state.library[key];
  if (entry) putEntry({ ...entry, updatedAt: Date.now() });
}

export function removeFromLibrary(key: string): void {
  const { [key]: _removed, ...rest } = state.library;
  commit({ ...state, library: rest });
}

/** Mark the current episode (or the movie) watched and move on to the next. */
export function markWatched(key: string): void {
  const entry = state.library[key];
  if (!entry) return;
  if (entry.title.mediaType === 'movie') return updateEntry(key, { status: 'finished' });
  const next = nextEpisode(entry.title.seasons, entry.season, entry.episode);
  updateEntry(key, next.finished ? { status: 'finished' } : { season: next.season, episode: next.episode, status: 'watching' });
}

/* ---------- viewing history (local recommendations) ---------- */

/** Note that the user showed interest in a title. `points`: 1 = looked at it, 3 = played it. */
export function recordInterest(title: Title, points: number): void {
  const now = Date.now();
  const previous = state.history[title.key];
  let history: Record<string, Interest> = {
    ...state.history,
    [title.key]: { title: { ...previous?.title, ...title }, score: (previous?.score ?? 0) + points, at: now },
  };
  const keys = Object.keys(history);
  if (keys.length > HISTORY_LIMIT) {
    const keep = keys.sort((a, b) => history[b].at - history[a].at).slice(0, HISTORY_LIMIT);
    history = Object.fromEntries(keep.map((key) => [key, history[key]]));
  }
  commit({ ...state, history });
}

export function clearHistory(): void {
  commit({ ...state, history: {} });
}

export function clearSamples(): void {
  const kept = Object.fromEntries(Object.entries(state.library).filter(([, entry]) => !entry.sample));
  commit({ ...state, library: kept });
}

export function hasSamples(library: Record<string, LibraryEntry>): boolean {
  return Object.values(library).some((entry) => entry.sample);
}
