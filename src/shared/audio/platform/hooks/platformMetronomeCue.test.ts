// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GridMetronomeScheduler } from '../../metronome/gridMetronomePlayback';
import { defaultMetronomePreferences } from '../metronome/preferences';
import {
  __resetPlatformMetronomeAudioForTests,
  primePlatformMetronomeAudio,
  usePlatformMediaMetronome,
  type UsePlatformMediaMetronomeOptions,
} from './usePlatformMediaMetronome';

/**
 * Play re-renders the Stanza workspace, and the click used to wait for that render: on the dev
 * server it lost beat 1 in 6 of 8 runs. `cue` starts the poll loop at the media `play` event, and
 * the render that follows must take that loop over, not reset it.
 */
const timeSignature = { numerator: 4, denominator: 4 } as const;
const base: UsePlatformMediaMetronomeOptions = {
  enabled: true,
  bpm: 120,
  timeSignature,
  anchorMediaTime: 0,
  getMediaTime: () => 2,
  isPlaying: false,
  audioEnabled: true,
  preferences: defaultMetronomePreferences(timeSignature),
  muted: false,
};

const poll = vi.spyOn(GridMetronomeScheduler.prototype, 'pollTimeline');
const reset = vi.spyOn(GridMetronomeScheduler.prototype, 'reset');
const warm = vi.spyOn(GridMetronomeScheduler.prototype, 'warm');
const cancelFrame = vi.fn();

beforeEach(() => {
  __resetPlatformMetronomeAudioForTests();
  vi.stubGlobal(
    'AudioContext',
    class {
      state = 'running';
      currentTime = 0;
      resume = vi.fn(async () => undefined);
      addEventListener = vi.fn();
      removeEventListener = vi.fn();
    }
  );
  vi.stubGlobal(
    'requestAnimationFrame',
    vi.fn(() => 7)
  );
  vi.stubGlobal('cancelAnimationFrame', cancelFrame);
  poll.mockResolvedValue(undefined);
  warm.mockResolvedValue(undefined);
  primePlatformMetronomeAudio();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function cued(options = base) {
  const hook = renderHook(
    (props: UsePlatformMediaMetronomeOptions) =>
      usePlatformMediaMetronome(props),
    { initialProps: options }
  );
  reset.mockClear();
  hook.result.current.cue();
  // The first poll settles and asks for a frame.
  await vi.waitFor(() =>
    expect(window.requestAnimationFrame).toHaveBeenCalledTimes(
      poll.mock.calls.length
    )
  );
  return hook;
}

describe('metronome cue', () => {
  it('polls at once, marked as starting, and the render takes the loop over', async () => {
    const { rerender } = await cued();
    expect(poll).toHaveBeenCalledTimes(1);
    expect(poll.mock.calls[0][6]).toMatchObject({ starting: true });

    rerender({ ...base, isPlaying: true });
    expect(reset).not.toHaveBeenCalled();
    expect(cancelFrame).not.toHaveBeenCalled();
    expect(poll).toHaveBeenCalledTimes(1);

    rerender(base);
    expect(reset).toHaveBeenCalled();
    expect(cancelFrame).toHaveBeenCalled();
  });

  it('polls when the player reports, without waiting for a frame, and not once stopped', async () => {
    const { result } = await cued();
    result.current.tickNow();
    expect(poll).toHaveBeenCalledTimes(2);
    result.current.uncue();
    result.current.tickNow();
    expect(poll).toHaveBeenCalledTimes(2);
  });

  it('calls the clicks off when playback stops before the render', async () => {
    const { result } = await cued();
    result.current.uncue();
    expect(reset).toHaveBeenCalled();
    expect(cancelFrame).toHaveBeenCalled();
  });

  it('stops when the render says the click is muted', async () => {
    const { rerender } = await cued();
    rerender({ ...base, isPlaying: true, muted: true });
    expect(reset).toHaveBeenCalled();
    expect(cancelFrame).toHaveBeenCalled();
  });

  it('keeps polling in a hidden tab, where no frame fires, far enough ahead for 1 Hz timers', async () => {
    // Not requestAnimationFrame: faking it would bring the frames back.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    try {
      const { unmount } = renderHook(() =>
        usePlatformMediaMetronome({ ...base, isPlaying: true })
      );
      await vi.advanceTimersByTimeAsync(0);
      poll.mockClear();
      await vi.advanceTimersByTimeAsync(3000);
      expect(poll.mock.calls.length).toBeGreaterThanOrEqual(3);
      // Twice the gap between two ticks, at least.
      expect(poll.mock.calls[0][5]).toBeGreaterThanOrEqual(2);
      unmount();
      poll.mockClear();
      await vi.advanceTimersByTimeAsync(3000);
      expect(poll).not.toHaveBeenCalled();
    } finally {
      hidden.mockRestore();
      vi.useRealTimers();
    }
  });

  it('does nothing when the metronome is off', async () => {
    await cued({ ...base, enabled: false });
    expect(poll).not.toHaveBeenCalled();
  });
});

/**
 * Stanza learns a song's tempo one database read after the song itself. The click sample used to
 * wait for it, so it loaded 150-240 ms after the drums; on a slow CI run it missed Play's 1 s wait
 * and beat 1 clicked 145 ms late (run 52065934051).
 */
describe('metronome sample preload', () => {
  const noTempo = { ...base, enabled: false, bpm: undefined };
  const render = (options: UsePlatformMediaMetronomeOptions) =>
    renderHook(() => usePlatformMediaMetronome(options));

  it('loads the samples before the tempo is known', () => {
    const { result } = render({ ...noTempo, preload: true });
    expect(warm).toHaveBeenCalledTimes(1);
    // With no tempo there is no click to wait for, so Play must not.
    expect(result.current.isReady()).toBe(true);
  });

  it('loads nothing when the metronome is off or muted', () => {
    render(noTempo);
    render({ ...noTempo, preload: true, muted: true });
    expect(warm).not.toHaveBeenCalled();
  });
});
