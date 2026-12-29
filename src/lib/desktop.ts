/**
 * The link to the Windows app, when the hub is running inside it (see desktop/src/MainForm.cs
 * for the other end). In an ordinary browser none of this exists and `isDesktop` is false.
 *
 * Links that should leave the app need nothing from here: anything the hub opens in a new
 * tab, the app hands to the person's own browser.
 */

interface WebViewBridge {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
}

declare global {
  interface Window {
    chrome?: { webview?: WebViewBridge };
  }
}

/** What the app sends back: the answer to a question, or news nobody asked for. */
type Incoming =
  | { type: 'reply'; id: string; ok: boolean; data?: unknown; error?: string }
  | { type: 'event'; name: string; data?: unknown };

/** Where the app is with keeping itself up to date. */
export interface UpdateStatus {
  /** off = this build has no update source. */
  state: 'off' | 'idle' | 'checking' | 'current' | 'downloading' | 'ready' | 'failed';
  /** The version being downloaded, or downloaded and waiting. */
  version?: string | null;
  /** Why, when it failed. */
  detail?: string | null;
}

export interface AppInfo {
  version: string;
  /** False when this build can't update itself. */
  updates: boolean;
  /** Where to get the newest version by hand. */
  releasesPage?: string | null;
  /** Set when a downloaded update couldn't be installed. */
  problem?: string | null;
  status: UpdateStatus;
}

const bridge = typeof window === 'undefined' ? undefined : window.chrome?.webview;

/** True inside the StreamHub desktop app. */
export const isDesktop = bridge !== undefined;

const waiting = new Map<string, { resolve(data: unknown): void; reject(error: Error): void }>();
const updateListeners = new Set<(status: UpdateStatus) => void>();

bridge?.addEventListener('message', (event) => {
  const message = event.data as Incoming | null;
  if (!message || typeof message !== 'object') return;

  if (message.type === 'event') {
    if (message.name === 'update-status') updateListeners.forEach((listener) => listener(message.data as UpdateStatus));
    return;
  }
  if (message.type !== 'reply' || typeof message.id !== 'string') return;
  const pending = waiting.get(message.id);
  if (!pending) return;
  waiting.delete(message.id);
  if (message.ok) pending.resolve(message.data);
  else pending.reject(new Error(message.error || "The app couldn't do that."));
});

/** Ask the app for something and wait for its answer. */
function ask<T>(type: string, details: Record<string, unknown>): Promise<T> {
  if (!bridge) return Promise.reject(new Error('This only works in the StreamHub desktop app.'));
  const id = crypto.randomUUID();
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve: (data) => resolve(data as T), reject });
    bridge.postMessage({ type, id, ...details });
  });
}

/** Show a streaming service's page in the app's own player window. */
export function openInApp(url: string, serviceName: string, title: string): void {
  bridge?.postMessage({ type: 'open-title', url, service: serviceName, title });
}

/**
 * Google sign-in for the desktop app. Google doesn't allow its sign-in page inside an app
 * window, so the app opens it in the person's browser and passes the result back.
 */
export function googleSignIn(clientId: string, scope: string): Promise<{ token: string; expiresIn: number }> {
  return ask('google-sign-in', { clientId, scope });
}

/* ---------- updates ---------- */

/** Say hello once the hub has loaded; with `autoUpdate` on, the app then looks for a newer version. */
export function hello(autoUpdate: boolean): void {
  bridge?.postMessage({ type: 'hello', autoUpdate });
}

/** The switch in Settings changed. */
export function setAutoUpdate(autoUpdate: boolean): void {
  bridge?.postMessage({ type: 'set-auto-update', autoUpdate });
}

export function appInfo(): Promise<AppInfo> {
  return ask('app-info', {});
}

export function checkForUpdates(): void {
  bridge?.postMessage({ type: 'check-for-updates' });
}

/** Close the app and open it again, which is when a downloaded update goes in. */
export function restartApp(): void {
  bridge?.postMessage({ type: 'restart' });
}

/** Hear about each step of an update check. Returns the way to stop listening. */
export function onUpdateStatus(listener: (status: UpdateStatus) => void): () => void {
  updateListeners.add(listener);
  return () => updateListeners.delete(listener);
}
