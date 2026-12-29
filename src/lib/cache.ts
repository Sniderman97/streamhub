/**
 * Small promise cache: in memory for the session, mirrored to localStorage so a reload
 * (or tomorrow's visit) doesn't refetch things that rarely change.
 */

const PREFIX = 'streamhub.cache.';

interface Stored<T> {
  at: number;
  value: T;
}

const memory = new Map<string, { at: number; promise: Promise<unknown> }>();

function storage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function read<T>(key: string, ttlMs: number): T | undefined {
  const raw = storage()?.getItem(PREFIX + key);
  if (!raw) return undefined;
  try {
    const stored = JSON.parse(raw) as Stored<T>;
    if (Date.now() - stored.at < ttlMs) return stored.value;
  } catch {
    /* corrupt entry: fall through and refetch */
  }
  return undefined;
}

function write<T>(key: string, value: T): void {
  const store = storage();
  if (!store) return;
  const payload = JSON.stringify({ at: Date.now(), value } satisfies Stored<T>);
  try {
    store.setItem(PREFIX + key, payload);
  } catch {
    // Storage full: drop the cache (never the user's settings/library) and try once more.
    clearCache();
    try {
      store.setItem(PREFIX + key, payload);
    } catch {
      /* give up; memory cache still works */
    }
  }
}

/** Return the cached value for `key` if it's younger than `ttlMs`, otherwise load and cache it. */
export function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = memory.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.promise as Promise<T>;

  const stored = read<T>(key, ttlMs);
  if (stored !== undefined) {
    const promise = Promise.resolve(stored);
    memory.set(key, { at: Date.now(), promise });
    return promise;
  }

  const promise = load().then((value) => {
    write(key, value);
    return value;
  });
  memory.set(key, { at: Date.now(), promise });
  promise.catch(() => {
    if (memory.get(key)?.promise === promise) memory.delete(key);
  });
  return promise;
}

export function clearCache(): void {
  memory.clear();
  const store = storage();
  if (!store) return;
  const doomed: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (key?.startsWith(PREFIX)) doomed.push(key);
  }
  doomed.forEach((key) => store.removeItem(key));
}

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
