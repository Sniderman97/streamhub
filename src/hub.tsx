import { createContext, useContext } from 'react';
import type { LibraryEntry, Settings, Title, Video } from './types';

/** What every screen and card can reach without prop-drilling. */
export interface Hub {
  settings: Settings;
  library: Record<string, LibraryEntry>;
  /** true when a TMDB key is set and titles are live rather than the sample catalog. */
  live: boolean;
  /** Open a title on its streaming service (falls back to the details panel). */
  playTitle(title: Title, entry?: LibraryEntry): void;
  openDetails(title: Title): void;
  /** Play a YouTube video in the in-app player. */
  playVideo(video: Video): void;
  openSettings(): void;
  notify(message: string): void;
}

export const HubContext = createContext<Hub | null>(null);

export function useHub(): Hub {
  const hub = useContext(HubContext);
  if (!hub) throw new Error('useHub must be used inside <HubContext>');
  return hub;
}

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}
