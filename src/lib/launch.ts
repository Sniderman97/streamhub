import type { LibraryEntry, ServiceId, Settings, Title } from '../types';
import { watchOptions } from './catalog';
import { isDesktop, openInApp } from './desktop';
import { inUserOrder, service } from './services';
import { touchEntry } from './store';

/**
 * Opening a title on its streaming service.
 *
 * This module is the only place that decides HOW a link opens. It is always the service's
 * website, never an installed app:
 *
 *   in a browser        a new tab
 *   in the desktop app  StreamHub's own player window, unless the person has sent that
 *                       service to their regular browser in Settings
 */

/** Open a page in a new browser tab. (In the desktop app, that means the person's own browser.) */
export function openUrl(url: string): void {
  window.open(url, '_blank', 'noopener');
}

/** Desktop app: does this service play in StreamHub's own window? True unless the person chose their browser for it. */
export function opensInApp(settings: Settings, serviceId?: ServiceId): boolean {
  return (serviceId ? settings.openIn[serviceId] : undefined) !== 'browser';
}

/** Open one page of a title: `url` on `serviceId` (unknown for a link the person pasted). */
export function openOnService(settings: Settings, title: Title, url: string, serviceId?: ServiceId): void {
  if (isDesktop && opensInApp(settings, serviceId)) {
    openInApp(url, serviceId ? service(serviceId).name : '', title.name);
  } else {
    openUrl(url);
  }
}

interface PendingTab {
  go(url: string): void;
  close(): void;
}

/**
 * Open a tab right now (while the click still counts as a user gesture, so popup blockers
 * allow it) and point it at the real page once we've looked the link up.
 */
function openPending(label: string): PendingTab {
  const tab = window.open('', '_blank');
  if (tab) {
    try {
      tab.document.title = label;
      tab.document.body.style.cssText =
        'margin:0;height:100vh;display:grid;place-items:center;background:#07060f;color:#cfc9f5;font:500 18px system-ui,sans-serif';
      tab.document.body.textContent = label;
    } catch {
      /* cosmetic only */
    }
  }
  return {
    go(url) {
      if (tab && !tab.closed) {
        tab.opener = null;
        tab.location.replace(url);
      } else {
        openUrl(url);
      }
    },
    close() {
      tab?.close();
    },
  };
}

/**
 * Open `title` on the best of the user's services.
 * Returns false when it isn't on any of them (the caller shows the details panel instead).
 */
export async function launchTitle(settings: Settings, title: Title, entry?: LibraryEntry): Promise<boolean> {
  if (entry?.customUrl) {
    openOnService(settings, title, entry.customUrl, entry.service);
    touchEntry(title.key);
    return true;
  }

  // In a browser, only pre-open a tab when we already expect to have somewhere to send it;
  // otherwise look first, so "not available" doesn't flash an empty tab. The desktop app
  // isn't bound by popup blockers, so it simply waits for the link.
  const expected = entry?.service ?? inUserOrder(title.services ?? [], settings.services)[0];
  const pending =
    expected && !isDesktop ? openPending(`Opening ${title.name} on ${service(expected).name}…`) : undefined;

  try {
    const { options } = await watchOptions(settings, title, entry);
    const pick = options[0];
    if (!pick) {
      pending?.close();
      return false;
    }
    if (pending) pending.go(pick.url);
    else openOnService(settings, title, pick.url, pick.service);
    if (entry) touchEntry(title.key);
    return true;
  } catch {
    pending?.close();
    return false;
  }
}
