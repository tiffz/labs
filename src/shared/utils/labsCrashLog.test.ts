// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  crashBeaconPayload,
  installLabsCrashHandlers,
  MAX_BEACONS_PER_PAGE,
  PRELOAD_RELOAD_COOLDOWN_MS,
  shouldReloadForPreloadError,
  shouldRecordCrashEntry,
  __resetCrashLogRateLimitForTest,
  __crashLogDedupKeyCountForTest,
} from './labsCrashLog';

describe('shouldReloadForPreloadError (stale-chunk reload loop guard)', () => {
  const now = 1_000_000;

  it('reloads on the first preload error (no prior reload)', () => {
    expect(shouldReloadForPreloadError(now, null)).toBe(true);
  });

  it('reloads when the last reload was longer ago than the cooldown', () => {
    expect(
      shouldReloadForPreloadError(now, now - PRELOAD_RELOAD_COOLDOWN_MS - 1)
    ).toBe(true);
  });

  it('does NOT reload again within the cooldown (avoids an infinite reload loop)', () => {
    expect(shouldReloadForPreloadError(now, now - 1)).toBe(false);
    expect(
      shouldReloadForPreloadError(now, now - (PRELOAD_RELOAD_COOLDOWN_MS - 1))
    ).toBe(false);
  });

  it('treats a corrupt (NaN) stored timestamp as a first failure', () => {
    expect(shouldReloadForPreloadError(now, Number.NaN)).toBe(true);
  });
});

describe('shouldRecordCrashEntry (death-spiral rate limit)', () => {
  afterEach(() => __resetCrashLogRateLimitForTest());

  it('drops a repeat of the same error within the dedup window', () => {
    const t = 5_000_000;
    expect(shouldRecordCrashEntry('error-boundary', 'boom', t)).toBe(true);
    expect(shouldRecordCrashEntry('error-boundary', 'boom', t + 500)).toBe(
      false
    ); // <1s
    expect(shouldRecordCrashEntry('error-boundary', 'boom', t + 1001)).toBe(
      true
    ); // >1s
  });

  it('allows different errors independently', () => {
    const t = 5_000_000;
    expect(shouldRecordCrashEntry('error-boundary', 'a', t)).toBe(true);
    expect(shouldRecordCrashEntry('error-boundary', 'b', t)).toBe(true);
    expect(shouldRecordCrashEntry('window-error', 'a', t)).toBe(true);
  });

  it('caps total writes within the rolling window so a storm cannot flood', () => {
    const t = 5_000_000;
    // 10 distinct messages allowed within the 5s window...
    for (let i = 0; i < 10; i += 1) {
      expect(shouldRecordCrashEntry('error-boundary', `m${i}`, t + i)).toBe(
        true
      );
    }
    // ...the 11th in the same window is dropped.
    expect(shouldRecordCrashEntry('error-boundary', 'm10', t + 11)).toBe(false);
    // After the window passes, writes resume.
    expect(shouldRecordCrashEntry('error-boundary', 'm11', t + 6000)).toBe(
      true
    );
  });

  it('does not let the dedup map grow unbounded during a distinct-message storm', () => {
    // A storm of never-repeating messages (IDs/coords in the text) can't collapse on dedup.
    // Without eviction the map would grow with every accepted write; eviction keeps it bounded
    // to the ~1s dedup window. Advance the clock across many windows and assert it stays small.
    const start = 9_000_000;
    for (let i = 0; i < 500; i += 1) {
      // Space calls 100ms apart so time marches well past the 1s dedup window repeatedly.
      shouldRecordCrashEntry('window-error', `unique-${i}`, start + i * 100);
    }
    // Only keys set within the last ~1s dedup window survive — a handful, nowhere near 500.
    expect(__crashLogDedupKeyCountForTest()).toBeLessThan(50);
  });
});

describe('crashBeaconPayload (what production sends to the crash beacon, ADR 0016)', () => {
  const URL = 'https://labs-crash-beacon.example.workers.dev/v1/crash';
  const entry = {
    id: '1',
    appId: 'encore',
    route: 'https://labs.tiffzhang.com/encore/?share=sekrit#/song/abc?tab=1',
    message: 'TypeError: boom',
    stack: 'at secretFunction (file.js:1:1)',
    timestamp: 1,
    source: 'window-error' as const,
  };

  it('sends app, source, message, a query-free route and the time, and never the stack', () => {
    const payload = JSON.parse(crashBeaconPayload(entry, URL, 0) ?? 'null');
    expect(payload).toEqual({
      appId: 'encore',
      source: 'window-error',
      message: 'TypeError: boom',
      route: '/encore/#/song/abc',
      timestamp: 1,
    });
  });

  it('sends nothing without an http(s) URL', () => {
    expect(crashBeaconPayload(entry, undefined, 0)).toBeNull();
    expect(crashBeaconPayload(entry, '  ', 0)).toBeNull();
    expect(crashBeaconPayload(entry, 'javascript:alert(1)', 0)).toBeNull();
  });

  it('stops after MAX_BEACONS_PER_PAGE, so a crash loop is one visitor, not hundreds', () => {
    expect(
      crashBeaconPayload(entry, URL, MAX_BEACONS_PER_PAGE - 1)
    ).not.toBeNull();
    expect(crashBeaconPayload(entry, URL, MAX_BEACONS_PER_PAGE)).toBeNull();
  });

  it('skips a failure the page is reloading away, and sends the same failure when no reload will run', () => {
    const stale = {
      ...entry,
      source: 'unhandled-rejection' as const,
      message:
        'Failed to fetch dynamically imported module: https://labs.tiffzhang.com/encore/js/A-x.js',
    };
    expect(crashBeaconPayload(stale, URL, 0, { reloading: true })).toBeNull();
    expect(crashBeaconPayload(stale, URL, 0)).not.toBeNull();
  });
});

describe('installLabsCrashHandlers + the beacon (production wiring)', () => {
  const STALE =
    'Failed to fetch dynamically imported module: https://labs.tiffzhang.com/drums/js/Export-x.js';
  const RELOAD_KEY = 'labs:preload-error-reload-at';

  // Once: every install adds window listeners, and they outlive a test.
  beforeAll(() => installLabsCrashHandlers('drums'));

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    sessionStorage.clear();
  });

  /** Production mode with a beacon URL, and a sendBeacon that records what it was given. */
  function armBeacon() {
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_LABS_CRASH_BEACON_URL', 'https://beacon.example/v1/crash');
    const sendBeacon = vi.fn<(url: string, body: string) => boolean>(
      () => true
    );
    Object.defineProperty(navigator, 'sendBeacon', {
      value: sendBeacon,
      configurable: true,
    });
    __resetCrashLogRateLimitForTest();
    return sendBeacon;
  }

  function fire(message: string) {
    const event = Object.assign(
      new Event('unhandledrejection', { cancelable: true }),
      { reason: new Error(message) }
    );
    window.dispatchEvent(event);
    return event;
  }

  it('reports a stale chunk the reload guard declined, which no error boundary will catch', () => {
    // A dynamic import with no rejection handler fails again inside the reload cooldown. React
    // error boundaries never see async errors, so this beacon is the only report there is.
    const sendBeacon = armBeacon();
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));

    const event = fire(STALE);

    expect(event.defaultPrevented).toBe(false); // no reload taken
    expect(sendBeacon).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(sendBeacon.mock.calls[0]?.[1])).message).toBe(
      STALE
    );
  });

  it('does not stay stuck when the visitor cancels the reload at a "leave site?" prompt', () => {
    // LabsBlockingJobContext installs a beforeunload prompt during long jobs. If the visitor stays,
    // the reload never happens and this page lives on. "A reload is under way" must expire, or
    // every later stale chunk here is swallowed: no reload, and no report either.
    vi.useFakeTimers({ toFake: ['Date'] });
    const t0 = Date.parse('2026-12-13T12:00:00Z');
    vi.setSystemTime(t0);
    const sendBeacon = armBeacon();

    expect(fire(`${STALE}?a`).defaultPrevented).toBe(true); // reload taken
    expect(sessionStorage.getItem(RELOAD_KEY)).toBe(String(t0));

    // While a real reload is under way, a second stale chunk is not a second report.
    vi.setSystemTime(t0 + 1000);
    expect(fire(`${STALE}?b`).defaultPrevented).toBe(true);
    expect(sendBeacon).not.toHaveBeenCalled();

    // The visitor chose to stay. Past the cooldown, the next stale chunk reloads again.
    const later = t0 + PRELOAD_RELOAD_COOLDOWN_MS + 1000;
    vi.setSystemTime(later);
    expect(fire(`${STALE}?c`).defaultPrevented).toBe(true);
    expect(sessionStorage.getItem(RELOAD_KEY)).toBe(String(later));
  });
});
