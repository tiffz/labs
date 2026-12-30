import {
  cancelPendingHistoryUpdates,
  getHistoryUpdateStrategy,
  throttledReplaceState,
  throttledPushState,
  type HistoryUpdateStrategy,
} from './urlHistory';

export interface UrlRoutingHistoryState {
  /** When the address last changed. 0 makes the next change a new history entry. */
  lastChangeTime: number;
}

export interface UrlRoutingSyncOptions {
  /** Changes closer together than this are one step of the Back button. */
  debounceMs: number;
  replaceDebounceParams: ReadonlySet<string>;
}

export function syncUrlWithHistory(
  newUrl: string,
  historyState: UrlRoutingHistoryState,
  options: UrlRoutingSyncOptions,
  now: number = Date.now()
): HistoryUpdateStrategy {
  const currentUrl = `${window.location.pathname}${window.location.search}`;
  const strategy = getHistoryUpdateStrategy({
    currentUrl,
    newUrl,
    now,
    lastPushTime: historyState.lastChangeTime,
    debounceMs: options.debounceMs,
    replaceDebounceParams: options.replaceDebounceParams,
  });

  if (strategy === 'skip') {
    // The address bar is already right, so an older write still in the queue would make it wrong.
    cancelPendingHistoryUpdates();
  } else if (strategy === 'replace') {
    throttledReplaceState(newUrl);
  } else if (strategy === 'push') {
    throttledPushState(newUrl);
  }
  // Replacing counts too, or ten seconds of steady typing would make a step every `debounceMs`.
  if (strategy !== 'skip') historyState.lastChangeTime = now;

  return strategy;
}

/**
 * Listen for Back and Forward. A write still waiting belongs to the entry just left: let it land and
 * the address names one state while the page shows another.
 */
export function subscribeToPopState(onPopState: () => void): () => void {
  const handler = () => {
    cancelPendingHistoryUpdates();
    onPopState();
  };
  window.addEventListener('popstate', handler);
  return () => window.removeEventListener('popstate', handler);
}
