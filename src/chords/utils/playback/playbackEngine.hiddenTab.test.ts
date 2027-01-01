// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayNoteParams } from '../../../shared/playback/instruments';
import type { StyledChordNotes } from '../chordStyling';

/**
 * A hidden tab fires no animation frames and runs timers about once a second, while audio plays on.
 * The clicks are queued from the engine's update callback and the notes from its scheduler, so both
 * must keep going, and look further ahead than the gap between two ticks.
 */
const audio = vi.hoisted(() => ({
  startedMs: 0,
  /** Set while the browser has suspended audio: the clock stands still. */
  frozenAt: null as number | null,
  ctx: {
    get state(): string {
      return audio.frozenAt === null ? 'running' : 'suspended';
    },
    resume: async () => undefined,
    get currentTime(): number {
      return audio.frozenAt ?? (performance.now() - audio.startedMs) / 1000;
    },
    createGain: () => ({
      gain: { value: 1, setValueAtTime: () => undefined, linearRampToValueAtTime: () => undefined },
      connect: () => undefined,
      disconnect: () => undefined,
    }),
    createDynamicsCompressor: () => ({
      threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 }, attack: { value: 0 }, release: { value: 0 },
      connect: () => undefined,
      disconnect: () => undefined,
    }),
    destination: {},
  },
  notes: [] as { startTime: number; frequency: number; at: number }[],
  stops: [] as number[],
}));

vi.mock('../../../shared/playback/audioContextLifecycle', () => ({
  createManagedAudioContext: () => ({ context: audio.ctx, dispose: () => undefined }),
  ensureAudioContextRunning: async () => true,
}));
vi.mock('../../../shared/audio/reverb', () => ({
  createReverb: async () => {
    throw new Error('no reverb in this test');
  },
}));
vi.mock('../../../shared/playback/instrumentFactory', () => ({
  createInstrumentForSoundType: () => ({
    playNote: ({ startTime, frequency }: PlayNoteParams) =>
      audio.notes.push({ startTime, frequency, at: audio.ctx.currentTime }),
    stopAll: () => audio.stops.push(audio.ctx.currentTime),
    cancelPending: (now: number) => {
      audio.notes = audio.notes.filter((n) => n.startTime <= now);
    },
    connect: () => undefined,
    disconnect: () => undefined,
  }),
}));

import { PlaybackEngine } from './playbackEngine';

const quarters = (midi: number) => [0, 1, 2, 3].map(() => ({ notes: [midi], duration: 'q' }));
const bar = (midi: number) =>
  ({ trebleNotes: quarters(midi), bassNotes: [{ notes: [], duration: 'wr' }] }) as unknown as StyledChordNotes;

const setHidden = (hidden: boolean) => {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
  document.dispatchEvent(new Event('visibilitychange'));
};

const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);

/** While hidden: no frames, and each interval runs at most once in any second. */
function throttleHiddenTab() {
  const interval = window.setInterval;
  vi.spyOn(window, 'setInterval').mockImplementation(((fn: () => void, ms: number) => {
    let lastSec = -1;
    return interval(() => {
      const sec = Math.floor(performance.now() / 1000);
      if (document.hidden && sec === lastSec) return;
      lastSec = sec;
      fn();
    }, ms);
  }) as typeof window.setInterval);
  const frame = window.requestAnimationFrame;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    const whenVisible = (t: number): void => {
      if (document.hidden) frame(whenVisible);
      else cb(t);
    };
    return frame(whenVisible);
  });
}

let engine: PlaybackEngine;
const onUpdate = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  throttleHiddenTab();
  audio.frozenAt = null;
  audio.startedMs = performance.now();
  audio.notes.length = 0;
  audio.stops.length = 0;
  onUpdate.mockClear();
  engine = new PlaybackEngine();
});

afterEach(() => {
  engine.dispose();
  setHidden(false);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const start = (bars: StyledChordNotes[], tempo: number) =>
  engine.start(
    { styledChords: bars, tempo, timeSignature: { numerator: 4, denominator: 4 }, soundType: 'piano' },
    onUpdate,
  );

/** Every beat up to `untilSec` sounds once, on time. */
function expectOneNotePerBeat(tempo: number, untilSec: number) {
  const beatSec = 60 / tempo;
  const beats = audio.notes
    .map((n) => (n.startTime - 0.12) / beatSec)
    .filter((b) => b * beatSec < untilSec - 0.12)
    .sort((a, b) => a - b);
  expect(beats.map((b) => Math.round(b * 1000) / 1000)).toEqual(beats.map((_, i) => i));
  expect(beats.length).toBeGreaterThanOrEqual(Math.floor((untilSec - 0.12) / beatSec));
  for (const n of audio.notes) expect(n.at).toBeLessThanOrEqual(n.startTime + 0.001);
}

describe('PlaybackEngine in a hidden tab', () => {
  it('keeps calling back, so the clicks keep coming', async () => {
    await start([bar(60), bar(62)], 120);
    await seconds(0.5);
    setHidden(true);
    onUpdate.mockClear();
    await seconds(4);
    expect(onUpdate.mock.calls.length).toBeGreaterThanOrEqual(4);

    engine.stop();
    onUpdate.mockClear();
    await seconds(3);
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it.each([
    ['a two-bar loop', [bar(60), bar(62)], 120],
    ['a one-bar loop shorter than the look-ahead', [bar(60)], 240],
  ])('plays every note once, there and back: %s', async (_name, bars, tempo) => {
    await start(bars, tempo);
    await seconds(0.7);
    setHidden(true);
    await seconds(7);
    setHidden(false);
    await seconds(5);
    expectOneNotePerBeat(tempo, audio.ctx.currentTime);
  });

  it('queues nothing twice when the browser suspends audio and brings it back', async () => {
    await start([bar(60), bar(62)], 120);
    await seconds(1.05);
    const frozenAt = audio.ctx.currentTime;
    audio.frozenAt = frozenAt;
    await seconds(2);
    audio.frozenAt = null;
    audio.startedMs = performance.now() - frozenAt * 1000;
    await seconds(3);
    expectOneNotePerBeat(120, audio.ctx.currentTime);
  });

  it('lets the ringing chord ring when the tempo changes with seconds queued', async () => {
    const whole = { trebleNotes: [{ notes: [60], duration: 'w' }], bassNotes: [{ notes: [], duration: 'wr' }] };
    await start([whole, whole] as unknown as StyledChordNotes[], 60);
    setHidden(true);
    await seconds(4);
    setHidden(false);
    await seconds(0.5);
    const changedAt = audio.ctx.currentTime;
    engine.setTempo(61);
    await seconds(9);

    expect(audio.stops).toEqual([]);
    // The old bars 1 and 2 have started; bar 3 comes once, at the new tempo.
    const starts = audio.notes.map((n) => n.startTime).filter((at) => at < 11);
    expect(starts).toHaveLength(3);
    expect(starts[1]).toBeCloseTo(4.12, 2);
    expect(starts[2]).toBeCloseTo(changedAt + ((8.12 - changedAt) * 60) / 61, 2);
  });

  it('queues foreground chords as far ahead as clicks so a 700 ms stall drops no bar', async () => {
    const whole = { trebleNotes: [{ notes: [60], duration: 'w' }], bassNotes: [{ notes: [], duration: 'wr' }] };
    await start([whole, whole] as unknown as StyledChordNotes[], 180);
    // At 180 BPM, bar 1 is at 0.12 s and bar 2 is at 0.12 + 4/3 ≈ 1.453 s.
    // Advance to 0.80 s (0.653 s before bar 2), then freeze timers across bar 2 as a 700 ms stall would.
    await seconds(0.8);
    audio.startedMs -= 700;
    await seconds(0.5);

    const starts = audio.notes.map((n) => n.startTime).sort((a, b) => a - b);
    expect(starts.some((t) => Math.abs(t - (0.12 + 4 / 3)) < 0.01)).toBe(true);
  });
});
