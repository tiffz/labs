// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { subscribeToPopState, syncUrlWithHistory } from './urlRouting';
import {
  flushPendingHistoryUpdates,
  cancelPendingHistoryUpdates,
  throttledPushState,
  throttledReplaceState,
} from './urlHistory';

describe('urlRouting', () => {
  const originalPathname = window.location.pathname;
  const originalSearch = window.location.search;

  beforeEach(() => {
    window.history.replaceState({}, '', '/words');
  });

  afterEach(() => {
    cancelPendingHistoryUpdates();
    window.history.replaceState({}, '', `${originalPathname}${originalSearch}`);
  });

  it('pushes for non-debounced URL changes', () => {
    const state = { lastChangeTime: 0 };
    const strategy = syncUrlWithHistory('/words?song=abc', state, {
      debounceMs: 900,
      replaceDebounceParams: new Set(['bpm']),
    }, 1000);
    flushPendingHistoryUpdates();

    expect(strategy).toBe('push');
    expect(state.lastChangeTime).toBe(1000);
    expect(window.location.search).toBe('?song=abc');
  });

  it('replaces for debounced URL changes inside debounce window', () => {
    window.history.replaceState({}, '', '/words?bpm=100');
    const state = { lastChangeTime: 1000 };
    const strategy = syncUrlWithHistory('/words?bpm=110', state, {
      debounceMs: 900,
      replaceDebounceParams: new Set(['bpm']),
    }, 1300);
    flushPendingHistoryUpdates();

    expect(strategy).toBe('replace');
    expect(state.lastChangeTime).toBe(1300);
    expect(window.location.search).toBe('?bpm=110');
  });

  it('makes one history entry of steady changes, however long they go on', () => {
    const state = { lastChangeTime: 0 };
    const options = { debounceMs: 900, replaceDebounceParams: new Set(['bpm']) };
    const change = (bpm: number, now: number) => {
      const strategy = syncUrlWithHistory(`/words?bpm=${bpm}`, state, options, now);
      flushPendingHistoryUpdates();
      return strategy;
    };
    const steady = [0, 1, 2, 3, 4, 5].map((step) => change(100 + step, 10_000 + step * 500));
    expect(steady).toEqual(['push', 'replace', 'replace', 'replace', 'replace', 'replace']);
    expect(change(120, 10_000 + 5 * 500 + 900)).toBe('push');
  });

  it('drops a queued write when the address bar already shows the newest state', () => {
    window.history.replaceState({}, '', '/words?song=abc');
    const state = { lastChangeTime: 0 };
    const options = { debounceMs: 900, replaceDebounceParams: new Set<string>() };
    // An app's first pass runs with its default state, before it has read the link.
    syncUrlWithHistory('/words', state, options, 1000);
    syncUrlWithHistory('/words?song=abc', state, options, 1001);
    flushPendingHistoryUpdates();

    expect(window.location.search).toBe('?song=abc');
  });

  it('drops a queued write when Back leaves the entry it was for', () => {
    window.history.replaceState({}, '', '/words?song=first');
    const unsubscribe = subscribeToPopState(vi.fn());
    for (const write of [throttledReplaceState, throttledPushState]) {
      write('/words?song=second');
      window.dispatchEvent(new PopStateEvent('popstate'));
      flushPendingHistoryUpdates();
      expect(window.location.search).toBe('?song=first');
    }
    unsubscribe();
  });

  it('subscribes to popstate events', () => {
    const onPop = vi.fn();
    const unsubscribe = subscribeToPopState(onPop);

    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(onPop).toHaveBeenCalledTimes(1);

    unsubscribe();
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(onPop).toHaveBeenCalledTimes(1);
  });
});
