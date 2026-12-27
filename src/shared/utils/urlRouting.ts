import {
  cancelPendingHistoryUpdates,
  getHistoryUpdateStrategy,
  throttledReplaceState,
  throttledPushState,
  type HistoryUpdateStrategy,
} from './urlHistory';

export interface UrlRoutingHistoryState {
  lastPushTime: number;
}

export interface UrlRoutingSyncOptions {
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
    lastPushTime: historyState.lastPushTime,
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
    historyState.lastPushTime = now;
  }

  return strategy;
}

export function subscribeToPopState(onPopState: () => void): () => void {
  const handler = () => onPopState();
  window.addEventListener('popstate', handler);
  return () => window.removeEventListener('popstate', handler);
}
