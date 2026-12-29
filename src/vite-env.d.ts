/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Optional defaults; the same values can be entered in the app's Settings instead. */
  readonly VITE_TMDB_KEY?: string;
  readonly VITE_YOUTUBE_KEY?: string;
  readonly VITE_GOOGLE_CLIENT_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
