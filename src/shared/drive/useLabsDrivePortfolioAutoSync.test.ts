// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import {
  LABS_DRIVE_AUTO_PULL_INTERVAL_MS,
  LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS,
  LABS_DRIVE_AUTO_PUSH_MIN_INTERVAL_MS,
  LABS_DRIVE_AUTO_SYNC_BACKOFF_BASE_MS,
} from './labsDrivePortfolioBackupConstants';
import { LabsDriveRemoteNeedsReviewError } from './labsDriveWriteBaseline';
import { useLabsDrivePortfolioAutoSync } from './useLabsDrivePortfolioAutoSync';

async function flushPromises() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

/** Opening the app pulls, then pushes. Start from a quiet hook that may push again. */
async function openingPushIsOver(flush: Mock) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(LABS_DRIVE_AUTO_PUSH_MIN_INTERVAL_MS);
  });
  flush.mockClear();
}

describe('useLabsDrivePortfolioAutoSync', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function baseOptions(overrides: Partial<Parameters<typeof useLabsDrivePortfolioAutoSync>[0]> = {}) {
    return {
      enabled: true,
      allowAutoPush: () => true,
      pullFromDriveAndMerge: vi.fn().mockResolvedValue({}),
      flushDriveWrite: vi.fn().mockResolvedValue(undefined),
      isMergeInProgress: () => false,
      onAutoPullError: vi.fn(),
      onAutoPushError: vi.fn(),
      subscribeLocalChanges: () => () => {},
      ...overrides,
    };
  }

  it('runs one silent auto-pull per enabled session', async () => {
    const pull = vi.fn().mockResolvedValue({});
    const { rerender } = renderHook(
      ({ enabled }) => useLabsDrivePortfolioAutoSync(baseOptions({ enabled, pullFromDriveAndMerge: pull })),
      { initialProps: { enabled: true } },
    );

    await flushPromises();
    expect(pull).toHaveBeenCalledOnce();
    expect(pull).toHaveBeenCalledWith({ silent: true });

    rerender({ enabled: true });
    await flushPromises();
    expect(pull).toHaveBeenCalledOnce();
  });

  it('does not auto-pull when disabled', async () => {
    const pull = vi.fn().mockResolvedValue({});
    renderHook(() => useLabsDrivePortfolioAutoSync(baseOptions({ enabled: false, pullFromDriveAndMerge: pull })));
    await flushPromises();
    expect(pull).not.toHaveBeenCalled();
  });

  it('reports auto-pull failures', async () => {
    const onAutoPullError = vi.fn();
    renderHook(() =>
      useLabsDrivePortfolioAutoSync(
        baseOptions({
          onAutoPullError,
          pullFromDriveAndMerge: vi.fn().mockRejectedValue(new Error('offline')),
        }),
      ),
    );
    await flushPromises();
    expect(onAutoPullError).toHaveBeenCalledOnce();
    expect(onAutoPullError.mock.calls[0]?.[0]).toBe('offline');
  });

  it('pushes after each silent pull, so work from before this session reaches Drive', async () => {
    const flush = vi.fn().mockResolvedValue(undefined);
    const pull = vi.fn().mockResolvedValue({});
    renderHook(() =>
      useLabsDrivePortfolioAutoSync(baseOptions({ pullFromDriveAndMerge: pull, flushDriveWrite: flush })),
    );
    await flushPromises();
    expect(flush).toHaveBeenCalledOnce();
    expect(pull.mock.invocationCallOrder[0]).toBeLessThan(flush.mock.invocationCallOrder[0]!);
  });

  it('does not push after a silent pull that stopped for a question', async () => {
    const flush = vi.fn().mockResolvedValue(undefined);
    let answered = true;
    renderHook(() =>
      useLabsDrivePortfolioAutoSync(
        baseOptions({
          allowAutoPush: () => answered,
          pullFromDriveAndMerge: async () => {
            answered = false;
          },
          flushDriveWrite: flush,
        }),
      ),
    );
    await flushPromises();
    expect(flush).not.toHaveBeenCalled();
  });

  it('pushes the first local change once the quiet period ends', async () => {
    let onChange: ((event?: { immediate?: boolean }) => void) | undefined;
    const flush = vi.fn().mockResolvedValue(undefined);
    renderHook(() =>
      useLabsDrivePortfolioAutoSync(
        baseOptions({
          flushDriveWrite: flush,
          subscribeLocalChanges: (cb) => {
            onChange = cb;
            return () => {};
          },
        }),
      ),
    );

    await flushPromises();
    expect(onChange).toBeTypeOf('function');

    await openingPushIsOver(flush);
    act(() => onChange?.());
    expect(flush).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS);
      await Promise.resolve();
    });
    expect(flush).toHaveBeenCalledOnce();
    expect(flush).toHaveBeenCalledWith({ silent: true });
  });

  it('auto-pushes on the first local change when immediate is set', async () => {
    let onChange: ((event?: { immediate?: boolean }) => void) | undefined;
    const flush = vi.fn().mockResolvedValue(undefined);
    renderHook(() =>
      useLabsDrivePortfolioAutoSync(
        baseOptions({
          flushDriveWrite: flush,
          subscribeLocalChanges: (cb) => {
            onChange = cb;
            return () => {};
          },
        }),
      ),
    );

    await flushPromises();
    act(() => onChange?.({ immediate: true }));
    await act(async () => {
      vi.advanceTimersByTime(LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS);
      await Promise.resolve();
    });
    expect(flush).toHaveBeenCalledWith({ silent: true });
  });

  it('blocks auto-push while merge is in progress', async () => {
    let onChange: ((event?: { immediate?: boolean }) => void) | undefined;
    const flush = vi.fn().mockResolvedValue(undefined);
    renderHook(() =>
      useLabsDrivePortfolioAutoSync(
        baseOptions({
          flushDriveWrite: flush,
          isMergeInProgress: () => true,
          subscribeLocalChanges: (cb) => {
            onChange = cb;
            return () => {};
          },
        }),
      ),
    );

    await flushPromises();
    act(() => onChange?.());
    act(() => onChange?.());
    await act(async () => {
      vi.advanceTimersByTime(LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS);
      await Promise.resolve();
    });
    expect(flush).not.toHaveBeenCalled();
  });

  it('queues push while gated and flushes after pull unlocks', async () => {
    let onChange: ((event?: { immediate?: boolean }) => void) | undefined;
    let allow = false;
    let resolvePull: (() => void) | undefined;
    const flush = vi.fn().mockResolvedValue(undefined);
    const pull = vi.fn().mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolvePull = () => {
            allow = true;
            resolve();
          };
        }),
    );
    renderHook(() =>
      useLabsDrivePortfolioAutoSync(
        baseOptions({
          allowAutoPush: () => allow,
          flushDriveWrite: flush,
          pullFromDriveAndMerge: pull,
          subscribeLocalChanges: (cb) => {
            onChange = cb;
            return () => {};
          },
        }),
      ),
    );

    // Pull is in flight; edits while still gated should not flush yet.
    await act(async () => {
      await Promise.resolve();
    });
    expect(pull).toHaveBeenCalled();
    act(() => onChange?.({ immediate: true }));
    await act(async () => {
      vi.advanceTimersByTime(LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS);
      await Promise.resolve();
    });
    expect(flush).not.toHaveBeenCalled();

    await act(async () => {
      resolvePull?.();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(flush).toHaveBeenCalled();
  });

  it('notifyAutoPushCompleted allows another debounced push', async () => {
    let onChange: ((event?: { immediate?: boolean }) => void) | undefined;
    const flush = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useLabsDrivePortfolioAutoSync(
        baseOptions({
          flushDriveWrite: flush,
          subscribeLocalChanges: (cb) => {
            onChange = cb;
            return () => {};
          },
        }),
      ),
    );

    await flushPromises();
    act(() => onChange?.());
    act(() => onChange?.());
    await act(async () => {
      vi.advanceTimersByTime(LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS);
      await Promise.resolve();
    });
    expect(flush).toHaveBeenCalledOnce();

    act(() => result.current.notifyAutoPushCompleted());
    act(() => onChange?.());
    act(() => onChange?.());
    await act(async () => {
      vi.advanceTimersByTime(
        LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS + LABS_DRIVE_AUTO_PUSH_MIN_INTERVAL_MS,
      );
      await Promise.resolve();
    });
    expect(flush).toHaveBeenCalledTimes(2);
  });

  it('runs periodic silent pull while enabled and visible', async () => {
    const pull = vi.fn().mockResolvedValue({});
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });

    renderHook(() => useLabsDrivePortfolioAutoSync(baseOptions({ pullFromDriveAndMerge: pull })));
    await flushPromises();
    expect(pull).toHaveBeenCalledOnce();

    await act(async () => {
      vi.advanceTimersByTime(LABS_DRIVE_AUTO_PULL_INTERVAL_MS);
      await Promise.resolve();
    });
    expect(pull).toHaveBeenCalledTimes(2);
  });

  it('flushes pending debounced push when the tab hides', async () => {
    let onChange: ((event?: { immediate?: boolean }) => void) | undefined;
    const flush = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });

    renderHook(() =>
      useLabsDrivePortfolioAutoSync(
        baseOptions({
          flushDriveWrite: flush,
          subscribeLocalChanges: (cb) => {
            onChange = cb;
            return () => {};
          },
        }),
      ),
    );

    await flushPromises();
    await openingPushIsOver(flush);
    act(() => onChange?.());
    act(() => onChange?.());
    expect(flush).not.toHaveBeenCalled();

    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await flushPromises();
    expect(flush).toHaveBeenCalledWith({ silent: true });
  });

  it('force-pushes after first pull when a persisted needs-push flag survives a tab kill', async () => {
    const persistKey = 'TestApp';
    localStorage.setItem(`labs_drive_needs_push_${persistKey}`, '1');
    try {
      const flush = vi.fn().mockResolvedValue(undefined);
      renderHook(() =>
        useLabsDrivePortfolioAutoSync(baseOptions({ persistKey, flushDriveWrite: flush })),
      );

      await flushPromises();
      expect(flush).toHaveBeenCalledWith({ silent: true });
      // Successful push clears the persisted flag.
      expect(localStorage.getItem(`labs_drive_needs_push_${persistKey}`)).toBeNull();
    } finally {
      localStorage.removeItem(`labs_drive_needs_push_${persistKey}`);
    }
  });

  it('backs off auto-push after a failure and retries once the window passes', async () => {
    let onChange: ((event?: { immediate?: boolean }) => void) | undefined;
    const flush = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    const onAutoPushError = vi.fn();
    renderHook(() =>
      useLabsDrivePortfolioAutoSync(
        baseOptions({
          flushDriveWrite: flush,
          onAutoPushError,
          subscribeLocalChanges: (cb) => {
            onChange = cb;
            return () => {};
          },
        }),
      ),
    );
    await flushPromises();

    act(() => onChange?.({ immediate: true }));
    await act(async () => {
      vi.advanceTimersByTime(LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS);
      await Promise.resolve();
    });
    await flushPromises();
    expect(flush).toHaveBeenCalledOnce();
    expect(onAutoPushError).toHaveBeenCalledOnce();

    // Within the backoff window the retry is skipped.
    act(() => onChange?.({ immediate: true }));
    await act(async () => {
      vi.advanceTimersByTime(LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS);
      await Promise.resolve();
    });
    await flushPromises();
    expect(flush).toHaveBeenCalledOnce();

    // Past the 30s base backoff the next change flushes again.
    await act(async () => {
      vi.advanceTimersByTime(LABS_DRIVE_AUTO_SYNC_BACKOFF_BASE_MS);
      await Promise.resolve();
    });
    act(() => onChange?.({ immediate: true }));
    await act(async () => {
      vi.advanceTimersByTime(LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS);
      await Promise.resolve();
    });
    await flushPromises();
    expect(flush).toHaveBeenCalledTimes(2);
  });

  it('pulls at most once a minute however often the tab regains focus (API-abuse floor)', async () => {
    const pull = vi.fn().mockResolvedValue({});
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    renderHook(() => useLabsDrivePortfolioAutoSync(baseOptions({ pullFromDriveAndMerge: pull })));
    await flushPromises();
    expect(pull).toHaveBeenCalledOnce();

    // The tab regains focus every second for just under a minute. Each focus would be a Drive
    // read without the floor; Google's per-user quota treats a burst like this as abuse.
    for (let second = 1; second < 60; second += 1) {
      await act(async () => {
        vi.advanceTimersByTime(1_000);
        window.dispatchEvent(new Event('focus'));
        document.dispatchEvent(new Event('visibilitychange'));
        await Promise.resolve();
      });
    }
    // Let any visibility pull scheduled by the last event fire.
    await act(async () => {
      vi.advanceTimersByTime(1_000);
      await Promise.resolve();
    });
    await flushPromises();

    expect(pull).toHaveBeenCalledOnce();
  });

  describe('an edit is never dropped', () => {
    const persistKey = 'NeverDropped';
    const flag = () => localStorage.getItem(`labs_drive_needs_push_${persistKey}`);
    type Options = Parameters<typeof useLabsDrivePortfolioAutoSync>[0];

    beforeEach(() => {
      localStorage.clear();
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    });

    /** Mounts the hook the way the apps call it: a new subscribe function on every render. */
    async function mountApp(overrides: Partial<Options> = {}) {
      const listeners = new Set<() => void>();
      const flush = vi.fn<Options['flushDriveWrite']>().mockResolvedValue(undefined);
      const pull = vi.fn<Options['pullFromDriveAndMerge']>().mockResolvedValue({});
      const view = renderHook(
        (props: Partial<Options>) =>
          useLabsDrivePortfolioAutoSync(
            baseOptions({
              persistKey,
              flushDriveWrite: flush,
              pullFromDriveAndMerge: pull,
              onAutoPushError: () => {},
              subscribeLocalChanges: (cb) => {
                const listener = () => cb();
                listeners.add(listener);
                return () => listeners.delete(listener);
              },
              ...overrides,
              ...props,
            }),
          ),
        { initialProps: {} },
      );
      await flushPromises();
      await openingPushIsOver(flush);
      return {
        ...view,
        flush,
        pull,
        edit: () => act(() => [...listeners].forEach((listener) => listener())),
      };
    }

    async function wait(ms: number) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
    }

    it('pushes one lone edit once, though the app renders again before the push', async () => {
      const app = await mountApp();
      app.edit();
      app.rerender({});
      await wait(LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS);
      expect(app.flush).toHaveBeenCalledOnce();
      expect(flag()).toBeNull();
      await wait(60_000);
      expect(app.flush).toHaveBeenCalledOnce();
    });

    it('pushes every lone edit, not every second one', async () => {
      const app = await mountApp();
      for (let n = 1; n <= 4; n += 1) {
        app.edit();
        app.rerender({});
        await wait(20_000);
        expect(app.flush).toHaveBeenCalledTimes(n);
      }
    });

    it('does not push when nothing changed', async () => {
      const app = await mountApp();
      app.rerender({});
      await wait(60_000);
      expect(app.flush).not.toHaveBeenCalled();
      expect(flag()).toBeNull();
    });

    it('sends an edit made during a push in the next one', async () => {
      const app = await mountApp();
      let finish = () => {};
      let pushing = false;
      app.rerender({ isMergeInProgress: () => pushing });
      app.flush.mockImplementationOnce(() => {
        pushing = true;
        return new Promise<void>((resolve) => {
          finish = () => {
            pushing = false;
            resolve();
          };
        });
      });
      app.edit();
      await wait(LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS);
      expect(app.flush).toHaveBeenCalledOnce();

      app.edit();
      // The push outlasts the quiet period of the second edit.
      await wait(LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS * 2);
      expect(app.flush).toHaveBeenCalledOnce();
      finish();
      await flushPromises();
      expect(flag()).toBe('1');

      await wait(LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS + LABS_DRIVE_AUTO_PUSH_MIN_INTERVAL_MS);
      expect(app.flush).toHaveBeenCalledTimes(2);
      expect(flag()).toBeNull();
    });

    it('keeps the edit when the tab hides during a push', async () => {
      const app = await mountApp();
      let finish = () => {};
      app.flush.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      );
      app.edit();
      await wait(LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS);
      app.edit();
      act(() => {
        window.dispatchEvent(new Event('pagehide'));
      });
      finish();
      await flushPromises();
      expect(flag()).toBe('1');
      await wait(LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS + LABS_DRIVE_AUTO_PUSH_MIN_INTERVAL_MS);
      expect(app.flush).toHaveBeenCalledTimes(2);
    });

    it('holds an edit until a blocking job ends', async () => {
      let busy = true;
      const app = await mountApp({ isMergeInProgress: () => busy });
      app.edit();
      await wait(20_000);
      expect(app.flush).not.toHaveBeenCalled();
      expect(flag()).toBe('1');
      busy = false;
      // The edit's push, and the one after the opening pull, which the job also held up.
      await wait(LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS);
      expect(app.flush).toHaveBeenCalled();
      expect(flag()).toBeNull();
    });

    it('holds an edit while a question is open, and pushes it once that is answered', async () => {
      const app = await mountApp({ allowAutoPush: () => false });
      app.edit();
      await wait(20_000);
      expect(app.flush).not.toHaveBeenCalled();
      expect(flag()).toBe('1');
      app.rerender({ allowAutoPush: () => true });
      await wait(LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS);
      expect(app.flush).toHaveBeenCalledOnce();
    });

    it('cancels a waiting push on unmount and leaves the flag for the next session', async () => {
      const app = await mountApp();
      app.edit();
      app.unmount();
      await wait(60_000);
      expect(app.flush).not.toHaveBeenCalled();
      expect(flag()).toBe('1');
    });

    it('cancels a waiting push on sign-out and sends it after the pull that follows sign-in', async () => {
      const app = await mountApp();
      app.edit();
      app.rerender({ enabled: false });
      await wait(60_000);
      expect(app.flush).not.toHaveBeenCalled();
      expect(flag()).toBe('1');

      app.rerender({ enabled: true });
      await flushPromises();
      expect(app.pull).toHaveBeenCalledTimes(2);
      expect(app.flush).toHaveBeenCalledOnce();
      expect(app.pull.mock.invocationCallOrder[1]).toBeLessThan(app.flush.mock.invocationCallOrder[0]!);
    });

    it('retries a failed push when the backoff ends, without another edit', async () => {
      const app = await mountApp();
      app.flush.mockRejectedValueOnce(new Error('offline'));
      app.edit();
      await wait(LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS);
      expect(app.flush).toHaveBeenCalledOnce();
      await wait(LABS_DRIVE_AUTO_SYNC_BACKOFF_BASE_MS - LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS);
      expect(app.flush).toHaveBeenCalledOnce();
      await wait(LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS * 2);
      expect(app.flush).toHaveBeenCalledTimes(2);
      expect(flag()).toBeNull();
      expect(app.pull).toHaveBeenCalledOnce();
    });

    it('sends the edit as soon as the person signs in again after a failed push', async () => {
      const app = await mountApp();
      app.flush.mockRejectedValueOnce(new Error('expired'));
      app.edit();
      await wait(LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS);
      act(() => app.result.current.resumeAutoPush());
      await flushPromises();
      expect(app.flush).toHaveBeenCalledTimes(2);
      expect(flag()).toBeNull();
    });

    it('does not back off, or report an error, when a push meets a sync question', async () => {
      let answered = true;
      const onAutoPushError = vi.fn();
      const app = await mountApp({ allowAutoPush: () => answered, onAutoPushError });
      app.flush.mockImplementationOnce(async () => {
        answered = false;
        throw new LabsDriveRemoteNeedsReviewError('Test');
      });
      app.edit();
      await wait(20_000);
      expect(app.flush).toHaveBeenCalledOnce();
      expect(onAutoPushError).not.toHaveBeenCalled();
      expect(flag()).toBe('1');
      answered = true;
      await wait(LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS);
      expect(app.flush).toHaveBeenCalledTimes(2);
    });

    it('pulls again on its own after a failed pull, then sends what waited', async () => {
      const pull = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({});
      let pulled = false;
      const onAutoSyncRecovered = vi.fn();
      const app = await mountApp({
        pullFromDriveAndMerge: async () => {
          await pull();
          pulled = true;
        },
        allowAutoPush: () => pulled,
        onAutoSyncRecovered,
      });
      app.edit();
      await wait(LABS_DRIVE_AUTO_SYNC_BACKOFF_BASE_MS + LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS);
      expect(pull).toHaveBeenCalledTimes(2);
      expect(app.flush).toHaveBeenCalledOnce();
      expect(onAutoSyncRecovered).toHaveBeenCalledWith('offline');
      expect(flag()).toBeNull();
    });

    it('sends a failed edit at once when the network comes back', async () => {
      const app = await mountApp();
      app.flush.mockRejectedValueOnce(new Error('offline'));
      app.edit();
      await wait(LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS);
      act(() => {
        window.dispatchEvent(new Event('online'));
      });
      await flushPromises();
      expect(app.flush).toHaveBeenCalledTimes(2);
      expect(flag()).toBeNull();
    });

    it('makes the first pull even while a practice session defers pulls', async () => {
      const app = await mountApp({ shouldDeferAutoPull: () => true });
      expect(app.pull).toHaveBeenCalledOnce();
      app.edit();
      await wait(LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS);
      expect(app.flush).toHaveBeenCalledOnce();
      await wait(LABS_DRIVE_AUTO_PULL_INTERVAL_MS);
      expect(app.pull).toHaveBeenCalledOnce();
    });

    it('pulls once a sync that was running when the app opened ends', async () => {
      let busy = true;
      const app = await mountApp({ isMergeInProgress: () => busy });
      app.edit();
      expect(app.pull).not.toHaveBeenCalled();
      busy = false;
      await wait(LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS);
      expect(app.pull).toHaveBeenCalledOnce();
      expect(app.flush).toHaveBeenCalled();
      expect(flag()).toBeNull();
    });
  });
});
