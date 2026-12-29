import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from 'react';
import { Icon } from './Icon';

/**
 * Hover previews: rest the mouse on a card and its trailer (or the video itself) plays
 * inside the card, muted. Browsers only allow autoplay when muted; the speaker button
 * turns sound on for the rest of the session.
 */

const HOVER_DELAY_MS = 550;

/* One preview plays at a time. */
let stopCurrent: (() => void) | undefined;

/** Stop whichever preview is playing, because something else is about to take over the screen. */
export function stopPreview(): void {
  stopCurrent?.();
}

/* Sound preference: session-wide, shared by every preview. */
let soundOn = false;
const soundListeners = new Set<() => void>();

function setSound(next: boolean): void {
  soundOn = next;
  soundListeners.forEach((notify) => notify());
}

function useSound(): boolean {
  return useSyncExternalStore(
    (notify) => {
      soundListeners.add(notify);
      return () => soundListeners.delete(notify);
    },
    () => soundOn,
  );
}

/**
 * Hover-intent for a card. `resolve` returns the YouTube id to play (it may fetch).
 * Spread `handlers` on the card; render <PreviewFrame> while `videoId` is set.
 */
export function useHoverPreview(enabled: boolean, resolve: () => Promise<string | undefined> | string | undefined) {
  const [videoId, setVideoId] = useState<string>();
  const timer = useRef<number | undefined>(undefined);
  const attempt = useRef(0);
  const latestResolve = useRef(resolve);
  latestResolve.current = resolve;

  const stop = useCallback(() => {
    window.clearTimeout(timer.current);
    attempt.current++;
    setVideoId(undefined);
    if (stopCurrent === stop) stopCurrent = undefined;
  }, []);

  const start = useCallback(() => {
    if (!enabled) return;
    window.clearTimeout(timer.current);
    const mine = ++attempt.current;
    timer.current = window.setTimeout(async () => {
      try {
        const id = await latestResolve.current();
        if (attempt.current !== mine || !id) return;
        if (stopCurrent && stopCurrent !== stop) stopCurrent();
        stopCurrent = stop;
        setVideoId(id);
      } catch {
        /* no preview is fine */
      }
    }, HOVER_DELAY_MS);
  }, [enabled, stop]);

  useEffect(() => stop, [stop]);

  return {
    videoId,
    handlers: {
      onPointerEnter: (e: PointerEvent) => {
        if (e.pointerType === 'mouse') start();
      },
      onPointerLeave: stop,
    },
  };
}

const PLAYER_ORIGIN = 'https://www.youtube-nocookie.com';
const PLAYING = 1;
/** Show the frame anyway if the player never reports that it started. */
const SHOW_ANYWAY_MS = 4000;

function post(frame: HTMLIFrameElement | null, message: object): void {
  frame?.contentWindow?.postMessage(JSON.stringify(message), PLAYER_ORIGIN);
}

function command(frame: HTMLIFrameElement | null, func: 'mute' | 'unMute'): void {
  post(frame, { event: 'command', func, args: [] });
}

/** True once the embedded player says the picture is moving. */
function isPlaying(data: unknown): boolean {
  try {
    const message = typeof data === 'string' ? JSON.parse(data) : data;
    if (!message || typeof message !== 'object') return false;
    const { event, info } = message as { event?: string; info?: unknown };
    if (event === 'onStateChange') return info === PLAYING;
    return typeof info === 'object' && info !== null && (info as { playerState?: number }).playerState === PLAYING;
  } catch {
    return false;
  }
}

/** `start` skips that many seconds, e.g. the studio logos at the head of a trailer. */
export function PreviewFrame({ videoId, start = 0 }: { videoId: string; start?: number }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [ready, setReady] = useState(false);
  const sound = useSound();

  useEffect(() => {
    setLoaded(false);
    setReady(false);
  }, [videoId]);

  // The card keeps showing its artwork until the player reports that it is playing,
  // so the preview fades in on moving picture instead of a black box.
  useEffect(() => {
    if (!loaded) return;
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== PLAYER_ORIGIN || e.source !== frame.current?.contentWindow) return;
      if (isPlaying(e.data)) setReady(true);
    };
    window.addEventListener('message', onMessage);
    // The player only reports its state to a page that asked; it ignores the request
    // until it has booted, so ask a few times.
    const listen = () => post(frame.current, { event: 'listening', id: 'streamhub-preview', channel: 'widget' });
    listen();
    const timers = [300, 800, 1600].map((ms) => window.setTimeout(listen, ms));
    timers.push(window.setTimeout(() => setReady(true), SHOW_ANYWAY_MS));
    return () => {
      window.removeEventListener('message', onMessage);
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [loaded, videoId]);

  useEffect(() => {
    if (!loaded) return;
    // Same here: repeat until the player is up.
    const apply = () => command(frame.current, sound ? 'unMute' : 'mute');
    apply();
    const retries = [400, 1200].map((ms) => window.setTimeout(apply, ms));
    return () => retries.forEach((id) => window.clearTimeout(id));
  }, [loaded, ready, sound]);

  const params = new URLSearchParams({
    autoplay: '1',
    mute: '1',
    controls: '0',
    playsinline: '1',
    rel: '0',
    iv_load_policy: '3',
    disablekb: '1',
    fs: '0',
    enablejsapi: '1',
    origin: window.location.origin,
  });
  if (start > 0) params.set('start', String(start));

  return (
    <div className={ready ? 'preview is-ready' : 'preview'}>
      <iframe
        ref={frame}
        src={`https://www.youtube-nocookie.com/embed/${videoId}?${params}`}
        title="Preview"
        allow="autoplay; encrypted-media"
        referrerPolicy="strict-origin-when-cross-origin"
        tabIndex={-1}
        onLoad={() => setLoaded(true)}
      />
      <button
        type="button"
        className="preview-sound"
        aria-label={sound ? 'Mute preview' : 'Unmute preview'}
        aria-pressed={sound}
        onClick={(e) => {
          e.stopPropagation();
          setSound(!sound);
        }}
      >
        <Icon name={sound ? 'sound' : 'muted'} size={16} />
      </button>
    </div>
  );
}
