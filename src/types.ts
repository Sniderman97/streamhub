export type MediaType = 'movie' | 'tv';

export type ServiceId =
  | 'netflix'
  | 'hulu'
  | 'disney'
  | 'prime'
  | 'hbomax'
  | 'appletv'
  | 'paramount'
  | 'peacock'
  | 'crunchyroll'
  | 'tubi'
  | 'warhammer';

/** A movie or show. `key` is "<mediaType>:<tmdbId>" so sample data and live data line up. */
export interface Title {
  key: string;
  tmdbId: number;
  mediaType: MediaType;
  name: string;
  year?: number;
  overview?: string;
  /** 16:9 card image. Missing -> generated title art. */
  image?: string;
  /** Large backdrop for the hero. */
  heroImage?: string;
  rating?: number;
  popularity?: number;
  /** Hub genre ids (see lib/genres.ts). */
  genres?: string[];
  /** Services this title is known to be on (from the catalog query or sample data). */
  services?: ServiceId[];
  /** Episodes per season, season 1 first. */
  seasons?: number[];
  /** Known web links per service (sample data). Live data resolves these on demand. */
  links?: Partial<Record<ServiceId, string>>;
  /** YouTube id of the trailer, when already known. */
  trailer?: string;
}

/** Everything we can find out about one title, fetched on demand. */
export interface TitleInfo {
  title: Title;
  /** Subscription/free services carrying it in the user's region, in catalog order. */
  services: ServiceId[];
  /** Names of other places it streams that the hub doesn't model. */
  elsewhere: string[];
  trailer?: string;
  wikidataId?: string;
  /** "Where to watch" page to fall back on. */
  moreInfoUrl?: string;
}

export interface WatchOption {
  service: ServiceId;
  url: string;
  /** true = lands on the title's own page; false = lands on the service's search results. */
  direct: boolean;
}

export interface Video {
  id: string;
  title: string;
  channel: string;
  channelId?: string;
  published?: string;
  views?: number;
}

export type Status = 'watching' | 'watchlist' | 'finished';

export interface LibraryEntry {
  title: Title;
  status: Status;
  /** Next episode to watch (tv only). */
  season: number;
  episode: number;
  /** Service the user prefers for this title. */
  service?: ServiceId;
  /** A link the user pasted; wins over everything else. */
  customUrl?: string;
  /** Seeded example, not something the user added. */
  sample?: boolean;
  addedAt: number;
  updatedAt: number;
}

export interface Channel {
  id: string;
  name: string;
  /** Where it came from, so a Google re-sync only replaces its own channels. */
  source: 'manual' | 'google';
}

/** Desktop app: where a service's pages open. */
export type OpenMode = 'app' | 'browser';

export interface Settings {
  services: ServiceId[];
  /**
   * Desktop app only: services the user sends to their regular browser. Anything not
   * listed plays in the app's own player window.
   */
  openIn: Partial<Record<ServiceId, OpenMode>>;
  /** Desktop app only: download new versions as they come out. */
  autoUpdate: boolean;
  region: string;
  tmdbKey: string;
  youtubeKey: string;
  /** The person's own Google OAuth client ID. Empty means: use the one built into this copy, if any. */
  googleClientId: string;
  channels: Channel[];
  /** Play trailers / videos when hovering a card. */
  previews: boolean;
}
