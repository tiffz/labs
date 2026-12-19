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

  it('does nothing when the metronome is off', async () => {
    await cued({ ...base, enabled: false });
    expect(poll).not.toHaveBeenCalled();
  });
});
