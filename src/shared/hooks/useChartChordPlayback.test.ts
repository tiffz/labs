// @vitest-environment jsdom
import { renderHook, act } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { useChartChordPlayback } from './useChartChordPlayback';
import { ensureAudioContextRunning } from '../playback/audioContextLifecycle';
import type { ChartLayout } from '../music/chordPro/chordChartLayout';
import { chartPlaybackMeasureDurationMs } from '../music/chordPro/chartPlaybackSequence';

const scheduleStyledChordMeasure = vi.fn();
const scheduleDrumMeasure = vi.fn();
const gridConfigure = vi.fn();
const gridPollTimeline = vi.fn().mockResolvedValue(undefined);
const gridReset = vi.fn();
const ensureInstrument = vi.fn();
const stopAll = vi.fn();

// Capture the context handed to the drum-player factory so a test can assert the
// ADR 0025 "one AudioContext" wiring: the drum player must be built on the SAME
// ctx the chord session exposes, never a freshly minted second one.
const createChartDrumAudioPlayer = vi.fn<(...args: unknown[]) => unknown>(() => ({
  initialize: vi.fn().mockResolvedValue(undefined),
  ensureResumed: vi.fn().mockResolvedValue(true),
  getAudioContext: () => ({ currentTime: 0, state: 'running' }),
  stopAll: vi.fn(),
  destroy: vi.fn(),
}));

// Stable reference for the chord session's AudioContext — identity is what the
// single-context invariant checks, so it must be the same object every resolve.
const chordSessionCtx = { currentTime: 0, state: 'running' as const };

// Shared, resettable preload ref (production returns a per-mount `useRef`). The hook's
// unmount cleanup nulls `.current`, so re-seat it before each test for isolation.
const preloadState = vi.hoisted(() => ({ ref: { current: null as unknown } }));
function seatPreloadRef(): void {
  preloadState.ref.current = {
    isDisposed: () => false,
    primeAudioContext: vi.fn(),
    setSampleLoadListener: vi.fn(),
    getAudioContext: () => ({ currentTime: 0, state: 'running' }),
    ensureInstrument: (...args: unknown[]) => ensureInstrument(...args),
    stopAll: (...args: unknown[]) => stopAll(...args),
    dispose: vi.fn(),
  };
}

vi.mock('../music/scheduleStyledChordMeasure', () => ({
  scheduleStyledChordMeasure: (...args: unknown[]) => scheduleStyledChordMeasure(...args),
}));

vi.mock('../music/scheduleDrumMeasure', () => ({
  createChartDrumAudioPlayer: (...args: unknown[]) => createChartDrumAudioPlayer(...args),
  scheduleDrumMeasure: (...args: unknown[]) => scheduleDrumMeasure(...args),
}));

vi.mock('../audio/metronome/gridMetronomePlayback', () => ({
  GridMetronomeScheduler: class {
    configure(...args: unknown[]) {
      gridConfigure(...args);
    }
    reset(...args: unknown[]) {
      gridReset(...args);
    }
    async warm() {}
    pollTimeline(...args: unknown[]) {
      return gridPollTimeline(...args);
    }
  },
}));

vi.mock('../music/chordInstrumentSession', () => ({
  ChordInstrumentSession: vi.fn().mockImplementation(() => ({
    isDisposed: () => false,
    primeAudioContext: vi.fn(),
    setSampleLoadListener: vi.fn(),
    getAudioContext: () => ({ currentTime: 0, state: 'running' }),
    ensureInstrument: (...args: unknown[]) => ensureInstrument(...args),
    stopAll: (...args: unknown[]) => stopAll(...args),
    dispose: vi.fn(),
  })),
}));

vi.mock('../playback/audioContextLifecycle', () => ({
  ensureAudioContextRunning: vi.fn().mockResolvedValue(true),
}));

vi.mock('../audio/usePlaybackWakeLock', () => ({
  usePlaybackWakeLock: vi.fn(),
}));

vi.mock('./useSampledPianoPreload', () => ({
  // Stable ref across renders (production returns a `useRef`). A fresh object each
  // render would churn the [instrumentSessionRef] cleanup effect (it calls stopAll on
  // teardown) on any background re-render.
  useSampledPianoPreload: () => preloadState.ref,
}));

const layout: ChartLayout = {
  sections: [
    {
      sectionId: 'verse-1',
      type: 'Verse',
      header: 'Verse 1',
      lines: [
        {
          lineId: 'line-1',
          text: 'Hello',
          chords: [{ id: 'c1', charIndex: 0, chordName: 'C' }],
        },
      ],
    },
  ],
};

describe('useChartChordPlayback stop', () => {
  beforeEach(() => {
    seatPreloadRef();
    scheduleStyledChordMeasure.mockClear();
    scheduleDrumMeasure.mockClear();
    gridConfigure.mockClear();
    gridPollTimeline.mockClear();
    gridReset.mockClear();
    stopAll.mockClear();
    createChartDrumAudioPlayer.mockClear();
    ensureInstrument.mockResolvedValue({
      ctx: chordSessionCtx,
      instrument: { stopAll: vi.fn() },
    });
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  });

  it('does not schedule audio after stop invalidates an in-flight measure', async () => {
    let resolveInstrument: ((value: unknown) => void) | null = null;
    ensureInstrument.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveInstrument = resolve;
        }),
    );

    const { result } = renderHook(() =>
      useChartChordPlayback({
        layout,
        tempo: 120,
        storageKey: 'test-chart-playback-stop',
      }),
    );

    act(() => {
      result.current.start();
    });

    await act(async () => {
      result.current.stop();
      resolveInstrument?.({
        ctx: { currentTime: 0, state: 'running' },
        instrument: { stopAll: vi.fn() },
      });
      await Promise.resolve();
    });

    expect(scheduleStyledChordMeasure).not.toHaveBeenCalled();
    expect(scheduleDrumMeasure).not.toHaveBeenCalled();
    expect(stopAll).toHaveBeenCalled();
    expect(result.current.playing).toBe(false);
  });

  it('loops a single section until stop', async () => {
    vi.useFakeTimers();
    const multiSectionLayout: ChartLayout = {
      sections: [
        {
          sectionId: 'verse-1',
          type: 'Verse',
          header: 'Verse 1',
          lines: [
            {
              lineId: 'line-1',
              text: 'Hello',
              chords: [{ id: 'c1', charIndex: 0, chordName: 'C' }],
            },
          ],
        },
        {
          sectionId: 'chorus-0',
          type: 'Chorus',
          header: 'Chorus',
          lines: [
            {
              lineId: 'line-2',
              text: 'World',
              chords: [{ id: 'c2', charIndex: 0, chordName: 'G' }],
            },
          ],
        },
      ],
    };

    const { result } = renderHook(() =>
      useChartChordPlayback({
        layout: multiSectionLayout,
        tempo: 120,
        storageKey: 'test-chart-playback-section-loop',
      }),
    );

    await act(async () => {
      result.current.startSectionLoop('verse-1');
      await Promise.resolve();
    });

    expect(result.current.playing).toBe(true);
    expect(result.current.playingSectionId).toBe('verse-1');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(chartPlaybackMeasureDurationMs(120) * 2);
    });

    expect(result.current.playing).toBe(true);
    expect(result.current.playingSectionId).toBe('verse-1');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(chartPlaybackMeasureDurationMs(120) * 2);
    });

    act(() => {
      result.current.stop();
    });

    expect(result.current.playing).toBe(false);
    expect(result.current.playingSectionId).toBeNull();
    vi.useRealTimers();
  });

  it('loops the whole song when loopWholeSong is on, and stops at the end when off', async () => {
    vi.useFakeTimers();
    // Two single-chord sections → four one-measure playback steps (the whole song).
    const multiSectionLayout: ChartLayout = {
      sections: [
        {
          sectionId: 'verse-1',
          type: 'Verse',
          header: 'Verse 1',
          lines: [
            { lineId: 'line-1', text: 'Hello', chords: [{ id: 'c1', charIndex: 0, chordName: 'C' }] },
          ],
        },
        {
          sectionId: 'chorus-0',
          type: 'Chorus',
          header: 'Chorus',
          lines: [
            { lineId: 'line-2', text: 'World', chords: [{ id: 'c2', charIndex: 0, chordName: 'G' }] },
          ],
        },
      ],
    };
    const measureMs = chartPlaybackMeasureDurationMs(120);
    const SONG_STEPS = 4;

    const { result } = renderHook(() =>
      useChartChordPlayback({
        layout: multiSectionLayout,
        tempo: 120,
        storageKey: 'test-chart-playback-loop-all',
      }),
    );

    // Off (default) → the main Play runs the whole song once (4 measures) then stops.
    await act(async () => {
      result.current.start();
      await vi.advanceTimersByTimeAsync(measureMs * 8);
    });
    expect(result.current.playingSectionId).toBeNull();
    expect(scheduleStyledChordMeasure).toHaveBeenCalledTimes(SONG_STEPS);
    expect(result.current.playing).toBe(false);

    // On → the same main Play loops the whole song: it plays past the end
    // (more measures than the song is long) and never stops on its own.
    scheduleStyledChordMeasure.mockClear();
    act(() => {
      result.current.updateSettings({ loopWholeSong: true });
    });
    await act(async () => {
      result.current.start();
      await vi.advanceTimersByTimeAsync(measureMs * 8);
    });
    expect(result.current.playing).toBe(true);
    expect(result.current.playingSectionId).toBeNull();
    expect(scheduleStyledChordMeasure.mock.calls.length).toBeGreaterThan(SONG_STEPS);

    act(() => {
      result.current.stop();
    });
    expect(result.current.playing).toBe(false);

    vi.useRealTimers();
  });

  it('persists loopWholeSong across hook instances via storageKey', async () => {
    const storageKey = 'test-chart-playback-loop-persist';
    localStorage.removeItem(storageKey);

    const first = renderHook(() =>
      useChartChordPlayback({ layout, tempo: 120, storageKey }),
    );
    expect(first.result.current.settings.loopWholeSong).toBe(false);
    act(() => {
      first.result.current.updateSettings({ loopWholeSong: true });
    });
    first.unmount();

    const second = renderHook(() =>
      useChartChordPlayback({ layout, tempo: 120, storageKey }),
    );
    expect(second.result.current.settings.loopWholeSong).toBe(true);
    localStorage.removeItem(storageKey);
  });

  it('keeps playing when the tab is hidden — no flush blast (ADR 0025 background playback)', async () => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    const { result } = renderHook(() =>
      useChartChordPlayback({
        layout,
        tempo: 120,
        storageKey: 'test-chart-playback-visibility',
      }),
    );

    await act(async () => {
      result.current.startSectionLoop('verse-1');
      await Promise.resolve();
    });
    expect(result.current.playing).toBe(true);
    stopAll.mockClear();

    await act(async () => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    // Hidden no longer stops or flushes — playback continues in the background.
    expect(stopAll).not.toHaveBeenCalled();
    expect(result.current.playing).toBe(true);

    // Returning to visible keeps playing (re-anchors only if the clock actually froze).
    await act(async () => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: false });
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });
    expect(result.current.playing).toBe(true);
  });

  it('builds the drum player on the chord session context — one AudioContext (ADR 0025 step 1)', async () => {
    const { result } = renderHook(() =>
      useChartChordPlayback({
        layout,
        tempo: 120,
        storageKey: 'test-chart-playback-single-context',
      }),
    );

    // Drums off by default — enable so the drum player is actually built.
    act(() => {
      result.current.updateSettings({ drumsEnabled: true });
    });

    await act(async () => {
      result.current.start();
      // Drain ensureInstrument -> ensureAudioContextRunning -> ensureDrumPlayerReady.
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });

    // The invariant: the drum-player factory received the EXACT ctx object the chord
    // session exposed — not a second minted context (the dual-clock regression).
    // Assert object IDENTITY (`toBe`), not `toHaveBeenCalledWith` — the latter deep-
    // equals, so a freshly minted `{currentTime,state}` would slip past.
    expect(createChartDrumAudioPlayer).toHaveBeenCalledTimes(1);
    expect(createChartDrumAudioPlayer.mock.calls[0]?.[0]).toBe(chordSessionCtx);

    act(() => {
      result.current.stop();
    });
  });

  it('drives the shared metronome grid scheduler on the chart context when metronome is on', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() =>
      useChartChordPlayback({
        layout,
        tempo: 120,
        storageKey: 'test-chart-playback-metronome-on',
      }),
    );

    act(() => {
      result.current.updateSettings({ metronomeEnabled: true });
    });

    await act(async () => {
      result.current.startSectionLoop('verse-1');
      await Promise.resolve();
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(chartPlaybackMeasureDurationMs(120) * 2);
    });

    // The shared grid scheduler is polled on the chart's AudioContext — one transport.
    expect(gridPollTimeline).toHaveBeenCalled();
    // Queued ahead with no delay: a lead here sounds every click that much after the chord.
    const [, , , , leadSec, lookAheadSec] = gridPollTimeline.mock.calls[0];
    expect(leadSec).toBe(0);
    expect(lookAheadSec).toBeGreaterThan(0);

    act(() => {
      result.current.stop();
    });
    vi.useRealTimers();
  });

  it('stops when the browser suspends audio while samples load, rather than show a silent play', async () => {
    const { result } = renderHook(() =>
      useChartChordPlayback({ layout, tempo: 120, storageKey: 'test-chart-playback-suspended' }),
    );
    vi.mocked(ensureAudioContextRunning).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await act(async () => {
      result.current.startSectionLoop('verse-1');
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(result.current.playing).toBe(false);
    expect(scheduleStyledChordMeasure).not.toHaveBeenCalled();
  });

  it('queues clicks as far ahead as chords, but none past the end of the song', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() =>
      useChartChordPlayback({ layout, tempo: 120, storageKey: 'test-chart-playback-click-horizon' }),
    );
    act(() => result.current.updateSettings({ metronomeEnabled: true, loopWholeSong: false }));
    const barSec = chartPlaybackMeasureDurationMs(120) / 1000;

    // Looped: a chord bar is queued whole, up to a second before it starts. So are its clicks.
    await act(async () => {
      result.current.startSectionLoop('verse-1');
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(gridPollTimeline.mock.calls.at(-1)?.[5]).toBeGreaterThanOrEqual(1 + barSec);
    act(() => result.current.stop());

    // One pass: this chart plays two bars and starts 0.18 s after Play.
    const songSec = 2 * barSec;
    const startedAt = performance.now();
    const pastTheEnd: number[] = [];
    let polls = 0;
    gridPollTimeline.mockImplementation(async (...args: unknown[]) => {
      polls += 1;
      const lookAheadSec = args[5] as number;
      const endsInSec = 0.18 + songSec - (performance.now() - startedAt) / 1000;
      if (lookAheadSec <= 0 || lookAheadSec >= endsInSec) pastTheEnd.push(lookAheadSec - endsInSec);
    });
    await act(async () => {
      result.current.start();
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(songSec * 1000 + 400);
    });
    expect(polls).toBeGreaterThan(10);
    expect(pastTheEnd).toEqual([]);
    gridPollTimeline.mockReset().mockResolvedValue(undefined);
    act(() => result.current.stop());
    vi.useRealTimers();
  });

  it('stays silent while the instrument loads, on a second play too', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() =>
      useChartChordPlayback({ layout, tempo: 120, storageKey: 'test-chart-playback-metronome-loading' }),
    );
    act(() => result.current.updateSettings({ metronomeEnabled: true }));
    await act(async () => {
      result.current.startSectionLoop('verse-1');
      await vi.advanceTimersByTimeAsync(500);
    });
    act(() => result.current.stop());
    gridPollTimeline.mockClear();

    // `playing` is on, but the chords have no start time yet: a click now is a stray.
    ensureInstrument.mockReturnValueOnce(new Promise(() => {}));
    await act(async () => {
      result.current.startSectionLoop('verse-1');
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(result.current.playing).toBe(true);
    expect(gridPollTimeline).not.toHaveBeenCalled();

    act(() => result.current.stop());
    vi.useRealTimers();
  });

  it('queues beat 1 metronome click alongside measure 0 without waiting for requestAnimationFrame', async () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    try {
      const { result } = renderHook(() =>
        useChartChordPlayback({ layout, tempo: 80, storageKey: 'test-chart-playback-beat1-no-raf' }),
      );
      act(() => result.current.updateSettings({ metronomeEnabled: true }));

      await act(async () => {
        result.current.start();
        for (let i = 0; i < 10; i += 1) await Promise.resolve();
      });

      // Beat 1's chord is already queued at the anchor; if the metronome waits for the next
      // animation frame, a slow frame past the 180 ms lead clamps click 1 behind beat 1's chord.
      expect(scheduleStyledChordMeasure).toHaveBeenCalled();
      expect(gridPollTimeline).toHaveBeenCalled();

      act(() => result.current.stop());
    } finally {
      rafSpy.mockRestore();
    }
  });

  it('keeps the clicks coming in a hidden tab, where no animation frame fires', async () => {
    vi.useFakeTimers();
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    try {
      const { result } = renderHook(() =>
        useChartChordPlayback({ layout, tempo: 120, storageKey: 'test-chart-playback-hidden-clicks' }),
      );
      act(() => result.current.updateSettings({ metronomeEnabled: true }));
      await act(async () => {
        result.current.startSectionLoop('verse-1');
        await vi.advanceTimersByTimeAsync(50);
      });
      gridPollTimeline.mockClear();
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(gridPollTimeline.mock.calls.length).toBeGreaterThanOrEqual(3);

      act(() => result.current.stop());
      gridPollTimeline.mockClear();
      await vi.advanceTimersByTimeAsync(3000);
      expect(gridPollTimeline).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(document, 'hidden', { configurable: true, value: false });
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });

  // A busy machine froze the page for longer than the 180 ms lead between queueing the clicks and
  // the first chord: the late gate dropped the bar, and the song clicked for 3 s with no chord.
  it.each([100, 300, 900])('starts chords and clicks on one beat 1 when queueing them stalls %i ms', async (stallMs) => {
    const now = performance.now.bind(performance);
    let stalledMs = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now() + stalledMs);
    const ctx = {
      state: 'running' as const,
      get currentTime() {
        return performance.now() / 1000;
      },
    };
    ensureInstrument.mockResolvedValue({ ctx, instrument: { stopAll: vi.fn() } });
    const beatOnes: number[] = [];
    gridPollTimeline.mockImplementation(async (_ctx: unknown, timelineSec: number, ...rest: unknown[]) => {
      const { audioTime } = rest[4] as { audioTime: number };
      beatOnes.push(audioTime - timelineSec);
      if (stalledMs === 0) stalledMs = stallMs;
    });
    try {
      const { result } = renderHook(() =>
        useChartChordPlayback({ layout, tempo: 80, storageKey: 'test-chart-playback-stalled-start' }),
      );
      act(() => result.current.updateSettings({ metronomeEnabled: true }));
      await act(async () => {
        result.current.startSectionLoop('verse-1');
        for (let i = 0; i < 12; i += 1) await Promise.resolve();
      });
      const firstChord = scheduleStyledChordMeasure.mock.calls[0]?.[0] as { measureStartTime: number };
      expect(stalledMs).toBe(stallMs);
      expect(firstChord.measureStartTime).toBeCloseTo(beatOnes.at(-1)!, 3);
      act(() => result.current.stop());
    } finally {
      gridPollTimeline.mockReset().mockResolvedValue(undefined);
      clock.mockRestore();
    }
  });

  it('does not drive the metronome scheduler when metronome is off', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() =>
      useChartChordPlayback({
        layout,
        tempo: 120,
        storageKey: 'test-chart-playback-metronome-off',
      }),
    );

    await act(async () => {
      result.current.startSectionLoop('verse-1');
      await Promise.resolve();
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(chartPlaybackMeasureDurationMs(120) * 2);
    });

    // Chords scheduled (ticks fired), but the metronome stayed silent while off.
    expect(scheduleStyledChordMeasure).toHaveBeenCalled();
    expect(gridPollTimeline).not.toHaveBeenCalled();

    act(() => {
      result.current.stop();
    });
    vi.useRealTimers();
  });

  it('builds the drum player on the chord session context — one AudioContext (ADR 0025 step 1)', async () => {
    const { result } = renderHook(() =>
      useChartChordPlayback({
        layout,
        tempo: 120,
        storageKey: 'test-chart-playback-single-context',
      }),
    );

    // Drums off by default — enable so the drum player is actually built.
    act(() => {
      result.current.updateSettings({ drumsEnabled: true });
    });

    await act(async () => {
      result.current.start();
      // Drain ensureInstrument -> ensureAudioContextRunning -> ensureDrumPlayerReady.
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });

    // The invariant: the drum-player factory received the EXACT ctx object the chord
    // session exposed — not a second minted context (the dual-clock regression).
    // Assert object IDENTITY (`toBe`), not `toHaveBeenCalledWith` — the latter deep-
    // equals, so a freshly minted `{currentTime,state}` would slip past.
    expect(createChartDrumAudioPlayer).toHaveBeenCalledTimes(1);
    expect(createChartDrumAudioPlayer.mock.calls[0]?.[0]).toBe(chordSessionCtx);

    act(() => {
      result.current.stop();
    });
  });
});
