import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MediaTransposeMirror } from './mediaTransposeMirror';
import type { StretchNodeLike, StretchSchedule } from './stretchNode';

/**
 * The audible-content check: wherever the mirror's audio comes from, the buffer position it
 * plays must stay on the media element, which is the transport clock the click follows.
 *
 * The old mirror played an AudioBufferSourceNode with `playbackRate = r` and
 * `detune = 100 * semitones - 1200 * log2(r)`. Web Audio plays such a node at
 * `playbackRate * 2^(detune / 1200)` = `2^(semitones / 12)`: tempo moved with pitch, so +2
 * semitones ran 7 s ahead after a minute. This file models both node kinds so it measures that.
 */

class FakeContext {
  currentTime = 0;
  sampleRate = 48000;
  state: AudioContextState = 'running';
  destination = {} as AudioNode;
  sources: Array<{
    playbackRate: number;
    detune: number;
    offset: number;
    at: number;
  }> = [];
  resume = vi.fn(async () => undefined);
  close = vi.fn(async () => undefined);
  addEventListener = vi.fn();
  removeEventListener = vi.fn();
  createGain() {
    return { gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() };
  }
  createBufferSource() {
    const record = { playbackRate: 1, detune: 0, offset: 0, at: 0 };
    this.sources.push(record);
    const now = () => this.currentTime;
    return {
      buffer: null,
      playbackRate: {
        set value(v: number) {
          record.playbackRate = v;
        },
      },
      detune: {
        set value(v: number) {
          record.detune = v;
        },
      },
      connect: vi.fn(),
      disconnect: vi.fn(),
      stop: vi.fn(),
      start(_when: number, offset: number) {
        record.offset = offset;
        record.at = now();
      },
    };
  }
}

class FakeStretch implements StretchNodeLike {
  inputTime = 0;
  /** Each change, stamped with the context time it took effect. */
  segments: Array<
    Required<
      Pick<StretchSchedule, 'active' | 'input' | 'rate' | 'semitones'>
    > & { output: number }
  > = [];
  constructor(private readonly ctx: FakeContext) {}
  connect() {
    return undefined;
  }
  disconnect() {}
  async addBuffers() {
    return 0;
  }
  async dropBuffers() {
    return 0;
  }
  schedule(change: StretchSchedule) {
    const output = change.output ?? this.ctx.currentTime;
    const prev = this.segments.at(-1);
    const carriedInput = prev
      ? prev.input + (output - prev.output) * prev.rate
      : 0;
    this.segments.push({
      output,
      active: change.active ?? prev?.active ?? false,
      input: change.input ?? carriedInput,
      rate: change.rate ?? prev?.rate ?? 1,
      semitones: change.semitones ?? prev?.semitones ?? 0,
    });
  }
}

/** Buffer position audible at context time `t`, whichever node kind the mirror used. */
function audiblePosition(
  ctx: FakeContext,
  stretches: FakeStretch[],
  t: number
): number | null {
  const source = ctx.sources.at(-1);
  if (source)
    return (
      source.offset +
      (t - source.at) * source.playbackRate * 2 ** (source.detune / 1200)
    );
  const segs = stretches.at(-1)?.segments.filter((s) => s.output <= t) ?? [];
  const seg = segs.at(-1);
  if (!seg?.active) return null;
  return seg.input + (t - seg.output) * seg.rate;
}

function audibleSemitones(
  ctx: FakeContext,
  stretches: FakeStretch[]
): number | null {
  const source = ctx.sources.at(-1);
  if (source)
    return 12 * Math.log2(source.playbackRate * 2 ** (source.detune / 1200));
  return stretches.at(-1)?.segments.at(-1)?.semitones ?? null;
}

const buffer = {
  duration: 240,
  numberOfChannels: 2,
  sampleRate: 48000,
  getChannelData: () => new Float32Array(4),
} as unknown as AudioBuffer;

describe('MediaTransposeMirror keeps tempo when transposing', () => {
  let ctx: FakeContext;
  let stretches: FakeStretch[];

  beforeEach(() => {
    vi.useFakeTimers();
    ctx = new FakeContext();
    stretches = [];
    // The old mirror built its own context; route it here too so both versions are measured.
    vi.stubGlobal(
      'AudioContext',
      vi.fn(() => ctx)
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function makeMirror() {
    return new MediaTransposeMirror({
      createContext: () => ({
        context: ctx as unknown as AudioContext,
        dispose: () => undefined,
      }),
      createNode: async () => {
        const node = new FakeStretch(ctx);
        stretches.push(node);
        return node;
      },
    });
  }

  async function play(
    mirror: MediaTransposeMirror,
    media: { currentTime: number; playbackRate: number; paused: boolean },
    semitones: number
  ) {
    mirror.startOrRestart(media, semitones, 1);
    // Let the node load (two awaits) and the follower schedule it.
    for (let i = 0; i < 5; i++) await Promise.resolve();
  }

  /** Advance both clocks by `seconds` in 10 ms steps; return the worst audible error after 1 s. */
  function run(
    media: { currentTime: number; playbackRate: number },
    seconds: number
  ) {
    let worst = 0;
    const errors: number[] = [];
    for (let step = 0; step < seconds * 100; step++) {
      ctx.currentTime += 0.01;
      media.currentTime += 0.01 * media.playbackRate;
      vi.advanceTimersByTime(10);
      const heard = audiblePosition(ctx, stretches, ctx.currentTime);
      // The first moments are silent: the mirror waits until the element proves it is playing.
      if (step >= 100) expect(heard).not.toBeNull();
      const error = (heard ?? media.currentTime) - media.currentTime;
      errors.push(error);
      if (step >= 100) worst = Math.max(worst, Math.abs(error));
    }
    return { worst, drift: errors.at(-1)! - errors[100]! };
  }

  for (const rate of [1, 0.75, 0.5]) {
    for (const semitones of [2, -2, 5, -5]) {
      it(`${semitones > 0 ? '+' : ''}${semitones} st at ${rate}x stays on the element for a minute`, async () => {
        const mirror = makeMirror();
        mirror.setBuffer(buffer);
        const media = { currentTime: 30, playbackRate: rate, paused: false };
        await play(mirror, media, semitones);
        const { worst, drift } = run(media, 60);
        expect(Math.abs(drift)).toBeLessThan(0.01);
        expect(worst).toBeLessThan(0.01);
        expect(audibleSemitones(ctx, stretches)).toBeCloseTo(semitones, 6);
        mirror.dispose();
      });
    }
  }

  it('follows a speed change and a seek without being restarted', async () => {
    const mirror = makeMirror();
    mirror.setBuffer(buffer);
    const media = { currentTime: 10, playbackRate: 1, paused: false };
    await play(mirror, media, 3);
    run(media, 5);
    media.playbackRate = 0.5;
    expect(run(media, 10).worst).toBeLessThan(0.01);
    media.currentTime = 90;
    expect(run(media, 10).worst).toBeLessThan(0.01);
    mirror.dispose();
  });

  it('stays silent through a loop wrap until the element really plays, then lands on it', async () => {
    const mirror = makeMirror();
    mirror.setBuffer(buffer);
    const media = { currentTime: 20, playbackRate: 1, paused: false };
    await play(mirror, media, 2);
    run(media, 3);
    // As Chrome does it: `currentTime` reads the target, frozen, for a few hundred ms.
    media.currentTime = 8;
    for (let i = 0; i < 30; i++) {
      ctx.currentTime += 0.01;
      vi.advanceTimersByTime(10);
      if (i >= 2)
        expect(audiblePosition(ctx, stretches, ctx.currentTime)).toBeNull();
    }
    expect(run(media, 3).worst).toBeLessThan(0.01);
    mirror.dispose();
  });

  it('takes a new pitch while playing without losing its place', async () => {
    const mirror = makeMirror();
    mirror.setBuffer(buffer);
    const media = { currentTime: 10, playbackRate: 0.75, paused: false };
    await play(mirror, media, 3);
    run(media, 3);
    mirror.startOrRestart(media, -4, 1);
    expect(run(media, 3).worst).toBeLessThan(0.01);
    expect(audibleSemitones(ctx, stretches)).toBe(-4);
    media.currentTime = 2;
    vi.advanceTimersByTime(40);
    expect(audiblePosition(ctx, stretches, ctx.currentTime)).toBeNull();
    mirror.dispose();
  });

  it('goes silent when the element pauses', async () => {
    const mirror = makeMirror();
    mirror.setBuffer(buffer);
    const media = { currentTime: 10, playbackRate: 1, paused: false };
    await play(mirror, media, 3);
    run(media, 2);
    expect(audiblePosition(ctx, stretches, ctx.currentTime)).not.toBeNull();
    media.paused = true;
    vi.advanceTimersByTime(200);
    expect(audiblePosition(ctx, stretches, ctx.currentTime)).toBeNull();
    mirror.dispose();
  });
});
