import { useSyncExternalStore } from 'react';
import { googleSignIn, isDesktop } from './desktop';

/**
 * "Sign in with Google" for YouTube. In a browser this uses Google Identity Services; in
 * the desktop app, the app runs the sign-in in the person's browser (lib/desktop.ts).
 *
 * The access token stays on this device: in memory, mirrored to sessionStorage so a page
 * reload doesn't sign you out, gone when the tab or app closes. It is only ever sent to
 * Google. It lasts about an hour; after that, sign in again.
 *
 * Requires an OAuth "Web application" client id from the Google Cloud console
 * (see README: "Google sign-in"): either one built into this copy, or the person's own.
 */

/**
 * A client ID put into this copy when it was built (VITE_GOOGLE_CLIENT_ID), so the people it
 * is shared with have nothing to paste. A client ID is not a secret.
 */
export const BUILT_IN_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '').trim();

/** The client ID to sign in with: the person's own from Settings if they entered one, else the built-in one. */
export function clientIdFor(own: string, builtIn: string = BUILT_IN_CLIENT_ID): string {
  return own.trim() || builtIn.trim();
}

// One scope covers reading subscriptions and liking/commenting.
const SCOPE = 'https://www.googleapis.com/auth/youtube.force-ssl';
const STORAGE_KEY = 'streamhub.google';

interface Session {
  token: string;
  expiresAt: number;
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
  error_description?: string;
}

interface TokenClient {
  requestAccessToken(options?: { prompt?: string }): void;
}

interface GoogleIdentity {
  accounts: {
    oauth2: {
      initTokenClient(config: {
        client_id: string;
        scope: string;
        callback: (response: TokenResponse) => void;
        error_callback?: (error: { type?: string; message?: string }) => void;
      }): TokenClient;
      revoke(token: string, done?: () => void): void;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleIdentity;
  }
}

let session: Session | undefined = restore();
const listeners = new Set<() => void>();

function restore(): Session | undefined {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const saved = raw ? (JSON.parse(raw) as Session) : undefined;
    return saved && saved.expiresAt > Date.now() ? saved : undefined;
  } catch {
    return undefined;
  }
}

function setSession(next: Session | undefined): void {
  session = next;
  try {
    if (next) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* private mode etc. — memory copy still works */
  }
  listeners.forEach((notify) => notify());
}

let script: Promise<void> | undefined;

function loadScript(): Promise<void> {
  script ??= new Promise<void>((resolve, reject) => {
    if (window.google?.accounts?.oauth2) return resolve();
    const el = document.createElement('script');
    el.src = 'https://accounts.google.com/gsi/client';
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => {
      script = undefined;
      reject(new Error("Couldn't reach Google sign-in. Check your connection."));
    };
    document.head.append(el);
  });
  return script;
}

/** The current access token, or undefined when signed out / expired. */
export function getToken(): string | undefined {
  if (session && session.expiresAt <= Date.now()) setSession(undefined);
  return session?.token;
}

function remember(token: string, seconds: number): void {
  // Treat it as expired a minute early, so a request never goes out with a token about to lapse.
  setSession({ token, expiresAt: Date.now() + (seconds - 60) * 1000 });
}

/** Open Google's sign-in. Must be called from a click. */
export async function signIn(clientId: string): Promise<void> {
  if (!clientId.trim()) throw new Error('Add your Google OAuth client ID in Settings first.');

  if (isDesktop) {
    // The app runs the sign-in in the person's own browser and hands back the result.
    const { token, expiresIn } = await googleSignIn(clientId.trim(), SCOPE);
    remember(token, expiresIn);
    return;
  }

  await loadScript();
  await new Promise<void>((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: clientId.trim(),
      scope: SCOPE,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(new Error(response.error_description || response.error || 'Google sign-in failed.'));
          return;
        }
        remember(response.access_token, Number(response.expires_in) || 3600);
        resolve();
      },
      error_callback: (error) => reject(new Error(error.message || 'Google sign-in was cancelled.')),
    });
    client.requestAccessToken();
  });
}

export function signOut(): void {
  const token = session?.token;
  setSession(undefined);
  if (!token) return;

  // Tell Google the token is finished with, so it stops working straight away.
  const identity = window.google?.accounts?.oauth2;
  if (identity) {
    identity.revoke(token);
    return;
  }
  // The desktop app never loads Google's script; ask Google directly. The reply can't be
  // read from here, and doesn't need to be.
  void fetch('https://oauth2.googleapis.com/revoke', {
    method: 'POST',
    mode: 'no-cors',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `token=${encodeURIComponent(token)}`,
  }).catch(() => undefined);
}

/** React hook: the token while signed in, else undefined. */
export function useGoogleToken(): string | undefined {
  return useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    getToken,
  );
}
