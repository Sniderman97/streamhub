import type { LibraryEntry, Settings, Title } from '../types';
import { watchOptions } from './catalog';
import { inUserOrder, service } from './services';
import { touchEntry } from './store';

/**
 * Opening a title on its streaming service.
 *
 * This module is the only place that decides HOW a link opens. Today that's a new browser
 * tab (the service's website — never an installed app). A desktop build can swap `openUrl`
 * / `openPending` for an in-app browser window per service without touching the UI.
 */

export function openUrl(url: string): void {
  window.open(url, '_blank', 'noopener');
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
    openUrl(entry.customUrl);
    touchEntry(title.key);
    return true;
  }

  // Only pre-open a tab when we already expect to have somewhere to send it; otherwise
  // look first, so "not available" doesn't flash an empty tab.
  const expected = entry?.service ?? inUserOrder(title.services ?? [], settings.services)[0];
  const pending = expected ? openPending(`Opening ${title.name} on ${service(expected).name}…`) : undefined;

  try {
    const { options } = await watchOptions(settings, title, entry);
    const pick = options[0];
    if (!pick) {
      pending?.close();
      return false;
    }
    if (pending) pending.go(pick.url);
    else openUrl(pick.url);
    if (entry) touchEntry(title.key);
    return true;
  } catch {
    pending?.close();
    return false;
  }
}
