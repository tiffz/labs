// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { StyledChordNotes } from '../chordStyling';

/**
 * An edit while playing calls off the queued notes and queues the new ones. Each beat must come out
 * of it once: not twice, and not never. The real synths run here on a clock that steps as Chrome's.
 */
interface Voice {
  hz: number;
  start: number;
  stop: number;
}
const audio = vi.hoisted(() => {
  const QUANTUM = 128 / 48000;
  const param = () => {
    const p: Record<string, unknown> = { value: 1 };
    for (const name of [
      'setValueAtTime',
      'linearRampToValueAtTime',
      'exponentialRampToValueAtTime',
      'setTargetAtTime',
      'cancelScheduledValues',
    ]) {
      p[name] = () => p;
    }
    return p as { value: number };
  };
  const node = () => ({ gain: param(), connect: () => undefined, disconnect: () => undefined });
  const state = { clock: 0, voices: [] as Voice[], QUANTUM };
  const ctx = {
    state: 'running',
    get currentTime(): number {
      return Math.floor(state.clock / QUANTUM + 1e-6) * QUANTUM;
    },
    destination: {},
    createGain: node,
    createDynamicsCompressor: () => ({
      ...node(),
      threshold: param(),
      knee: param(),
      ratio: param(),
      attack: param(),
      release: param(),
    }),
    createOscillator: () => {
      const voice: Voice = { hz: 0, start: 0, stop: Infinity };
      const frequency = param();
      state.voices.push(voice);
      return {
        ...node(),
        frequency,
        detune: param(),
        start: (at: number) => {
          voice.hz = frequency.value;
          voice.start = Math.max(at, ctx.currentTime);
        },
        stop: (at = 0) => {
          voice.stop = Math.max(at, ctx.currentTime);
        },
      };
    },
  };
  return Object.assign(state, { ctx });
});
vi.mock('../../../shared/playback/audioContextLifecycle', () => ({
  createManagedAudioContext: () => ({ context: audio.ctx, dispose: () => undefined }),
  ensureAudioContextRunning: async () => true,
}));
vi.mock('../../../shared/audio/reverb', () => ({
  createReverb: async () => {
    throw new Error('no reverb in this test');
  },
}));

import { PlaybackEngine } from './playbackEngine';

let engine: PlaybackEngine;
beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  audio.clock = 0;
  audio.voices = [];
  engine = new PlaybackEngine();
});
afterEach(() => {
  engine.dispose();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const run = (ms: number) => {
  for (let i = 0; i < ms; i += 1) {
    audio.clock += 0.001;
    vi.advanceTimersByTime(1);
  }
};
const HZ = 440 * 2 ** ((60 - 69) / 12);
/** One bar of middle C: four quarter notes, or one whole note. */
const bar = (duration: 'q' | 'w' = 'q') =>
  ({
    trebleNotes: Array.from({ length: duration === 'q' ? 4 : 1 }, () => ({ notes: [60], duration })),
    bassNotes: [{ notes: [], duration: 'wr' }],
  }) as unknown as StyledChordNotes;
const play = (
  bars: StyledChordNotes[],
  tempo: number,
  soundType: 'piano' | 'sine',
  onUpdate: () => void = () => undefined,
) =>
  engine.start(
    { styledChords: bars, tempo, timeSignature: { numerator: 4, denominator: 4 }, soundType },
    onUpdate,
  );
/** When each note that sounds starts. The synths also make harmonics, at other pitches. */
const heard = () =>
  audio.voices
    .filter((v) => v.stop > v.start && Math.abs(v.hz - HZ) < 0.01)
    .map((v) => v.start)
    .sort((a, b) => a - b);

const LEAD_IN = 0.12;

it.each(['piano', 'sine'] as const)(
  'plays a beat once when the tempo changes on it, or a clock reading either side: %s',
  async (sound) => {
    const wrong: string[] = [];
    for (let tempo = 40; tempo <= 300; tempo += 20) {
      for (const beat of [1, 3, 4, 8]) {
        for (const readings of [-1, 0, 1, 2]) {
          audio.clock = 0;
          audio.voices = [];
          await play([bar(), bar()], tempo, sound);
          const due = LEAD_IN + (beat * 60) / tempo;
          const at = (Math.ceil(due / audio.QUANTUM - 1e-6) + readings) * audio.QUANTUM + 1e-6;
          run(Math.floor((at - audio.clock) * 1000));
          audio.clock = at;
          engine.setTempo(tempo + 1);
          run(60);
          const copies = heard().filter((t) => Math.abs(t - due) < 0.03).length;
          if (copies !== 1) wrong.push(`${tempo} BPM, beat ${beat}, ${readings} readings on: ${copies}`);
          engine.stop();
        }
      }
    }
    expect(wrong).toEqual([]);
  },
);

it.each(['piano', 'sine'] as const)(
  'keeps the first chord through two edits 3 ms apart in the lead-in: %s',
  async (sound) => {
    await play([bar('w')], 120, sound);
    run(50);
    engine.setTempo(121);
    run(3);
    engine.setTempo(122);
    run(500);
    expect(heard()).toHaveLength(1);
  },
);

it('gives each beat one note through runs of random edits', async () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const sound of ['piano', 'sine'] as const) {
    for (let round = 0; round < 12; round += 1) {
      audio.clock = 0;
      audio.voices = [];
      await play([bar(), bar()], 200, sound);
      for (let i = 0; i < 30; i += 1) {
        run(Math.ceil(random() < 0.3 ? random() * 12 : random() * 400));
        if (random() < 0.25) engine.updateContent([bar(), bar()]);
        else engine.setTempo([120, 160, 200, 300][Math.floor(random() * 4)]);
      }
      run(300);
      const starts = heard();
      const gaps = starts.slice(1).map((t, i) => t - starts[i]);
      // At 120 to 300 BPM, beats are 0.2 to 0.5 s apart.
      expect(Math.min(...gaps), `${sound} ${round}: a doubled beat`).toBeGreaterThan(0.17);
      expect(Math.max(...gaps), `${sound} ${round}: a lost beat`).toBeLessThan(0.53);
      engine.stop();
    }
  }
});

// The clicks are queued first, from the update callback. When that outlasted the lead-in, the first
// chord was too late to play and its bar was silent.
it.each([50, 200, 600])('plays the first chord when queueing the clicks stalls %i ms', async (stallMs) => {
  let stalled = false;
  /** Where the clicks were last told beat 1 is. */
  let beatOne = 0;
  await play([bar('w')], 120, 'piano', () => {
    const clock = engine.getMetronomeClock();
    if (clock) beatOne = clock.audioTime - clock.beats * 0.5;
    if (!stalled) audio.clock += stallMs / 1000;
    stalled = true;
  });
  run(100);
  expect(heard()).toHaveLength(1);
  expect(heard()[0]).toBeCloseTo(beatOne, 6);
});
