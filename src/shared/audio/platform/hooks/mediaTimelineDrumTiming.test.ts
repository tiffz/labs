// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * When the media-slaved drum layer's hits sound, against a scripted media clock and audio clock.
 *
 * The drums are scheduled half a second ahead on animation frames. That horizon has to outlast a
 * main-thread stall (a Stanza re-render blocks frames for 260-350 ms at 4x CPU throttle; at the old
 * 250 ms horizon a stall dropped beat 2 on CI), and everything queued inside it has to be called off
 * when the moment it was timed for stops existing: a pause, a seek, a loop wrap, a Beat 1 drag, a
 * speed change. Each test below names the case. The e2e twin is
 * `e2e/smoke/stanza-metronome-drums-grid.spec.ts`.
 */

type FakeSource = {
  buffer: unknown;
  playbackRate: { value: number };
  onended: (() => void) | null;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: (when?: number) => void;
  stop: (when?: number) => void;
  startAt: number | null;
  stoppedAt: number | null;
};

class FakeCtx {
  state: AudioContextState = 'running';
  currentTime = 0;
  destination = {};
  sources: FakeSource[] = [];
  createGain = vi.fn(() => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
    gain: {
      value: 1,
      setValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    },
  }));
  createBufferSource = vi.fn(() => {
    const source: FakeSource = {
      buffer: null,
      playbackRate: { value: 1 },
      onended: null,
      connect: vi.fn(),
      disconnect: vi.fn(),
      startAt: null,
      stoppedAt: null,
      start: (when) => {
        source.startAt = when ?? this.currentTime;
      },
      stop: (when) => {
        source.stoppedAt = when ?? this.currentTime;
      },
    };
    this.sources.push(source);
    return source;
  });
  decodeAudioData = vi.fn(async () => ({ duration: 1 }));
  resume = vi.fn(async () => {
    this.state = 'running';
  });
  close = vi.fn(async () => {
    this.state = 'closed';
  });
  addEventListener = vi.fn();
  removeEventListener = vi.fn();

  /** Audio times of hits that sound: started, and not stopped before they began. */
  sounding(): number[] {
    return this.sources
      .filter(
        (s) =>
          s.startAt !== null &&
          (s.stoppedAt === null || s.stoppedAt > s.startAt)
      )
      .map((s) => Math.round(s.startAt! * 1000) / 1000)
      .sort((a, b) => a - b);
  }
}

let ctx: FakeCtx;
/** The scheduler mints its own context; keep hold of the latest. */
const registerCtx = (created: FakeCtx): void => {
  ctx = created;
};
const frames: FrameRequestCallback[] = [];

beforeEach(() => {
  frames.length = 0;
  vi.stubGlobal(
    'AudioContext',
    class extends FakeCtx {
      constructor() {
        super();
        registerCtx(this);
      }
    } as unknown as typeof AudioContext
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(8) }))
  );
  vi.stubGlobal(
    'requestAnimationFrame',
    vi.fn((cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    })
  );
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

const FRAME_SEC = 1 / 60;

/** `audioTime`: the audio clock when playback starts; the driver ticks once then. */
async function startPlaying(
  initial: { rate?: number; audioTime?: number; cued?: boolean } = {}
) {
  const { createMediaTimelineDrumScheduler } =
    await import('./useMediaTimelineDrumScheduler');
  const clock = { media: 0, rate: initial.rate ?? 1 };
  // Mutated in place, as StanzaWorkspace does.
  const opts = {
    bpm: 120,
    timeSignature: { numerator: 4, denominator: 4 } as const,
    anchorMediaTime: 0,
    getMediaTime: () => clock.media,
    getPlaybackRate: () => clock.rate,
    getLoopEnd: undefined as
      | ((mediaTime: number) => { start: number; end: number } | null)
      | undefined,
    isPlaying: !initial.cued,
  };
  const scheduler = createMediaTimelineDrumScheduler(opts);
  await scheduler.whenReady();
  ctx.currentTime = initial.audioTime ?? 0;
  // A drum on every beat, the way DrumAccompaniment walks a window.
  scheduler.setCallback((fromBeat, toBeat, beatZeroAudioTime, tempo) => {
    for (let beat = Math.ceil(fromBeat); beat < toBeat; beat += 1) {
      scheduler.playAt('dum', beatZeroAudioTime + (beat * 60) / tempo, 1);
    }
  });
  await scheduler.whenReady();
  await Promise.resolve();
  if (initial.cued) scheduler.cue();

  /** One animation frame with the clocks at these readings. */
  const frame = (audioTime: number, mediaTime: number) => {
    ctx.currentTime = audioTime;
    clock.media = mediaTime;
    const next = frames.shift();
    if (!next) throw new Error('the drum driver stopped requesting frames');
    next(audioTime * 1000);
  };
  /** Steady playback: frames from `fromAudio` to `toAudio`, media following at `clock.rate`. */
  const play = (fromAudio: number, toAudio: number, mediaAtFrom: number) => {
    for (let t = fromAudio; t <= toAudio + 1e-9; t += FRAME_SEC) {
      frame(t, mediaAtFrom + (t - fromAudio) * clock.rate);
    }
  };
  return { scheduler, opts, clock, frame, play };
}

describe('media-timeline drum timing', () => {
  /*
   * Play re-renders the Stanza workspace, and the drums used to wait for it. Measured on the dev
   * server: the render outlasted the start of the music by 50 ms at 1x CPU and 370 ms at 4x.
   */
  describe('cued at Play, before the host renders', () => {
    it('plays beat 1 as the frozen clock starts to move, and once only', async () => {
      const { scheduler, opts, frame, play } = await startPlaying({
        cued: true,
      });
      frame(0.02, 0);
      frame(0.04, 0);
      expect(ctx.sounding()).toEqual([]);
      frame(0.06, 0.013);
      expect(ctx.sounding()).toEqual([0.06, 0.547]);
      // The host renders: the drums carry on.
      opts.isPlaying = true;
      scheduler.uncue();
      scheduler.syncPlayback();
      play(0.077, 0.8, 0.03);
      expect(ctx.sounding().filter((t) => t <= 0.8)).toEqual([0.06, 0.547]);
    });

    it('plays beat 1 late rather than never when the page blocks over it', async () => {
      const { frame } = await startPlaying({ cued: true });
      frame(0.43, 0.37);
      expect(ctx.sounding()).toEqual([0.43, 0.56]);
    });

    it('plays beat 1 when the player reports, without waiting for a frame', async () => {
      const { scheduler, clock, frame } = await startPlaying({ cued: true });
      frame(0.02, 0);
      ctx.currentTime = 0.3;
      clock.media = 0.19;
      scheduler.tickNow();
      expect(ctx.sounding()).toEqual([0.3, 0.61]);
      // The frame that follows adds nothing.
      frame(0.46, 0.35);
      expect(ctx.sounding()).toEqual([0.3, 0.61]);
    });

    it('a report after playback stops sounds nothing', async () => {
      const { scheduler, clock } = await startPlaying({ cued: true });
      scheduler.uncue();
      clock.media = 0.19;
      scheduler.tickNow();
      expect(ctx.sounding()).toEqual([]);
    });

    it('stops when playback stops before the host renders', async () => {
      const { scheduler, frame } = await startPlaying({ cued: true });
      frame(0.06, 0.013);
      ctx.currentTime = 0.1;
      scheduler.uncue();
      expect(ctx.sounding()).toEqual([0.06]);
      frame(0.12, 0.07);
      expect(ctx.sounding()).toEqual([0.06]);
      expect(frames).toHaveLength(0);
    });
  });

  it('a main-thread stall does not drop the beat behind it', async () => {
    const { play, frame } = await startPlaying();
    play(0, 0.2, 0);
    // The beat at 0.5 s must be queued BEFORE the frames stop: nothing runs during a stall.
    expect(ctx.sounding()).toContain(0.5);
    // A 350 ms stall, then frames resume.
    frame(0.55, 0.55);
    play(0.55 + FRAME_SEC, 1.2, 0.55 + FRAME_SEC);
    expect(ctx.sounding().filter((t) => t <= 1.2)).toEqual([0, 0.5, 1]);
  });

  /*
   * Measured at 4x CPU throttle: the first tick reads 0.000, the next, 44 ms later, 0.39 s — the
   * clock was stale, not stopped — and then a 261 ms long task. Waiting for the clock to look steady
   * before queueing far ahead lost beat 2 every time this happened.
   */
  it('a stale clock that leaps at the start still queues the next beat before a stall', async () => {
    const { frame, play } = await startPlaying();
    frame(0, 0);
    frame(0.044, 0.39);
    // The long task: no frames until 0.305.
    play(0.305, 0.8, 0.651);
    // Beat 0.5 is 0.11 s after the leap; beat 1.0 is 0.61 s after it.
    expect(ctx.sounding().filter((t) => t <= 0.8)).toEqual([0, 0.154, 0.654]);
  });

  /*
   * Measured: two frames read the same audio time while the stale media clock moved 0.000 -> 0.022.
   * The first queued beat 1 for "now"; the second re-queued from exactly that beat, and it played
   * twice, 22 ms apart.
   */
  it('a clock that catches up between two frames does not play beat 1 twice', async () => {
    const { frame, play } = await startPlaying({ audioTime: 0.747 });
    frame(0.747, 0);
    frame(0.747, 0.022);
    play(0.757, 1.3, 0.03);
    expect(ctx.sounding().filter((t) => t <= 1.3)).toEqual([0.747, 1.225]);
  });

  it('pausing calls off the hits queued ahead', async () => {
    const { play, opts, scheduler } = await startPlaying();
    play(0, 0.3, 0);
    expect(ctx.sounding()).toContain(0.5);
    opts.isPlaying = false;
    scheduler.syncPlayback();
    expect(ctx.sounding()).toEqual([0]);
  });

  it('a loop wrap calls off the old pass and lands on the new one', async () => {
    const { play } = await startPlaying();
    play(0, 2.3, 0);
    // Queued for the end of the old pass.
    expect(ctx.sounding()).toContain(2.5);
    // Wrap back to the start at audio 2.32, then play on.
    play(2.32, 3.4, 0);
    const after = ctx.sounding().filter((t) => t >= 2.3 && t <= 3.4);
    // Beat 0 where the wrap lands, then every half second of the new pass. No 2.5 from the old one.
    // This clock runs the instant it wraps, with none of Chrome's creep and wait, so it takes 60 ms
    // to tell from a creep. Beat 0 then sounds at once.
    expect(after).toEqual([2.387, 2.82, 3.32]);
  });

  /*
   * Measured looping a section whose end is the next section's beat 1: that beat was queued ahead,
   * sounded as the wrap landed, and beat 1 of the new pass sounded 2-80 ms after it.
   */
  it("does not play the beat on the loop end: it is the next pass's beat 1", async () => {
    const { play, opts } = await startPlaying();
    opts.getLoopEnd = () => ({ start: 0, end: 2 });
    play(0, 1.95, 0);
    expect(ctx.sounding()).toEqual([0, 0.5, 1, 1.5]);
  });

  it('dragging Beat 1 calls off hits timed for the old grid', async () => {
    const { play, opts } = await startPlaying();
    play(0, 0.3, 0);
    expect(ctx.sounding()).toContain(0.5);
    opts.anchorMediaTime = 0.1;
    play(0.3 + FRAME_SEC, 1.2, 0.3 + FRAME_SEC);
    expect(ctx.sounding().filter((t) => t <= 1.2)).toEqual([0, 0.6, 1.1]);
  });

  it('at half speed the hits land a full second apart on the audio clock', async () => {
    const { play } = await startPlaying({ rate: 0.5 });
    play(0, 2.2, 0);
    // Beats at 0, 0.5 and 1.0 s of song are 0, 1 and 2 s of audio clock at 0.5x.
    expect(ctx.sounding().filter((t) => t <= 2.2)).toEqual([0, 1, 2]);
  });

  it('changing speed mid-song retimes the hits already queued', async () => {
    const { play, clock } = await startPlaying();
    play(0, 0.3, 0);
    expect(ctx.sounding()).toContain(0.5);
    clock.rate = 0.5;
    // Song 0.3 at audio 0.3; at 0.5x the 0.5 s beat is 0.4 s of audio clock away.
    play(0.3 + FRAME_SEC, 1.0, 0.3 + FRAME_SEC * 0.5);
    expect(ctx.sounding().filter((t) => t <= 1.0)).toEqual([0, 0.7]);
  });

  /*
   * Measured in Chrome after a loop wrap: the `<audio>` element reads 0.020 s 26 ms after the
   * seek, then barely moves for the next 40-70 ms while playback catches up. A hit timed half a
   * second ahead from that first reading sounded 40 ms early.
   */
  it('re-times queued hits when the media clock holds after a seek', async () => {
    const { play, frame } = await startPlaying();
    play(0, 2.3, 0);
    // The wrap, as measured: a reading that runs ahead, then a hold.
    frame(2.4, 0);
    frame(2.426, 0.02);
    frame(2.447, 0.026);
    frame(2.47, 0.026);
    // Playback proper: from here the clock keeps step, 0.030 s at audio 2.474.
    play(2.474, 3.1, 0.03);
    const after = ctx.sounding().filter((t) => t > 2.45 && t < 3.2);
    // Beat 0.5 is 0.47 s after the clock settled, at 2.944. From the early reading it was 2.906.
    // Beat 0 was held through the creep, and the music really started at 2.444.
    expect(after).toHaveLength(2);
    expect(after[0]).toBeGreaterThanOrEqual(2.444);
    expect(after[1]).toBeCloseTo(2.944, 2);
  });

  /*
   * Two wraps from a CI trace (run 49910633986): [ms from the moment the music really came back,
   * media time]. The clock creeps 8-31 ms after the seek, stalls for 50-100 ms, then runs; the first
   * creep even keeps step for one whole frame. Hits timed from the landing or the creep sounded
   * 58-65 ms BEFORE the music.
   */
  it.each([
    [
      'one full-speed frame inside the creep',
      [-102, 2.0],
      [-55, 2.01],
      [-36, 2.0295],
      [-21, 2.0311],
      [6, 2.0311],
      [27, 2.0311],
      [33, 2.0344],
      [51, 2.0521],
      [69, 2.0701],
    ],
    // CI run 50423917648: a second creep, in step for a whole frame. Beat 1 sounded 32 ms early.
    [
      'a second creep after the first stall',
      [-86, 2.011],
      [-54, 2.011],
      [-32, 2.032],
      [-4, 2.033],
      [27, 2.033],
      [52, 2.053],
      [81, 2.08],
    ],
    [
      'a landing already past the loop start',
      [-96, 2.0086],
      [-59, 2.0142],
      [-37, 2.0145],
      [-24, 2.016],
      [-1, 2.0161],
      [26, 2.034],
      [49, 2.0574],
      [72, 2.0812],
    ],
  ] as [string, ...[number, number][]][])(
    'after a loop wrap, beat 1 sounds once, with the music or just after: %s',
    async (_label, ...trace) => {
      const { play, frame } = await startPlaying();
      play(0, 3.85, 0);
      const before = ctx.sounding().filter((t) => t < 3.9).length;
      const restart = 4;
      for (const [ms, media] of trace) frame(restart + ms / 1000, media);
      const [lastMs, lastMedia] = trace[trace.length - 1];
      play(restart + lastMs / 1000 + FRAME_SEC, 4.9, lastMedia + FRAME_SEC);
      const after = ctx
        .sounding()
        .filter((t) => t <= 4.9)
        .slice(before);
      // Beat 1 and the beat after it.
      expect(after).toHaveLength(2);
      expect(after[0] - restart).toBeGreaterThanOrEqual(0);
      expect(after[0] - restart).toBeLessThan(0.1);
      expect(after[1] - restart).toBeCloseTo(0.5, 1);
    }
  );

  // CI, production build (run 50371133017): `ended` stops playback between passes, so the layer
  // starts afresh on the creep. Beat 1 sounded 70 ms before the music.
  it('a whole-song wrap through a stop holds beat 1 for the music too', async () => {
    const { play, frame, opts, clock, scheduler } = await startPlaying();
    play(0, 3.7, 0);
    opts.isPlaying = false;
    scheduler.syncPlayback();
    frames.length = 0;
    const restart = 4;
    ctx.currentTime = restart - 0.07;
    clock.media = 0.0262;
    opts.isPlaying = true;
    scheduler.syncPlayback();
    for (const [ms, media] of [
      [-67, 0.0288],
      [-6, 0.0296],
      [-1, 0.0296],
      [30, 0.0299],
      [59, 0.0586],
      [89, 0.0893],
    ])
      frame(restart + ms / 1000, media);
    play(restart + 0.089 + FRAME_SEC, 4.6, 0.0893 + FRAME_SEC);
    const after = ctx.sounding().filter((t) => t > 3.7 && t < 4.6);
    expect(after).toHaveLength(2);
    expect(after[0]).toBeGreaterThanOrEqual(restart);
    expect(after[0]).toBeLessThan(restart + 0.1);
    expect(after[1]).toBeCloseTo(restart + 0.5, 2);
  });

  // Measured at 4x CPU throttle: no frame for 372 ms after the wrap. Late, not missing.
  it('plays beat 1 late rather than not at all when no frame runs after a wrap', async () => {
    const { play, frame } = await startPlaying();
    play(0, 3.9, 0);
    frame(3.95, 2);
    frame(4.372, 2.372);
    play(4.372 + FRAME_SEC, 4.6, 2.372 + FRAME_SEC);
    expect(ctx.sounding().filter((t) => t > 3.9 && t < 4.6)).toEqual([
      4.372, 4.5,
    ]);
  });

  // CI run 50382786943: no frame for the first 467 ms of the pass, 33 ms before beat 2 was due.
  it('still plays beat 1 when the first frame after a wrap is 467 ms in', async () => {
    const { play, frame, opts } = await startPlaying();
    opts.getLoopEnd = () => ({ start: 0, end: 3.4 });
    play(0, 3.391, 0);
    frame(4.467, 0.4674);
    frame(4.49, 0.4896);
    frame(4.559, 0.5586);
    const after = ctx.sounding().filter((t) => t > 4 && t < 4.6);
    expect(after).toHaveLength(2);
    expect(after[0]).toBeCloseTo(4.467, 3);
    expect(after[1]).toBeCloseTo(4.5, 2);
  });

  it('in a hidden tab, a loop wrap schedules the next seconds at once', async () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const { frame } = await startPlaying();
    frame(0, 0);
    frame(1, 1);
    frame(2, 2);
    // Wrap at audio 2.3; the next tick is a second away, so it must cover what comes before it.
    frame(2.3, 0);
    expect(ctx.sounding().filter((t) => t >= 2.3 && t < 3.4)).toEqual([
      2.3, 2.8, 3.3,
    ]);
  });

  // A hidden tab stops frames but not the song, and wakes its timers about once a second.
  it('plays every beat in a hidden tab, with no frames and one timer tick a second', async () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    // Not requestAnimationFrame: faking it would bring the frames back.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    try {
      const { clock, scheduler } = await startPlaying();
      for (let second = 1; second <= 6; second += 1) {
        ctx.currentTime = second;
        clock.media = second;
        vi.advanceTimersByTime(500);
      }
      const beats = Array.from({ length: 13 }, (_, i) => i / 2);
      expect(ctx.sounding().filter((t) => t <= 6)).toEqual(beats);
      scheduler.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits for slow samples, then still has beat 1 to play', async () => {
    let load: () => void = () => undefined;
    const loaded = new Promise<void>((resolve) => (load = resolve));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        await loaded;
        return { arrayBuffer: async () => new ArrayBuffer(8) };
      })
    );
    const { createMediaTimelineDrumScheduler } =
      await import('./useMediaTimelineDrumScheduler');
    const scheduler = createMediaTimelineDrumScheduler({
      bpm: 120,
      timeSignature: { numerator: 4, denominator: 4 },
      anchorMediaTime: 0,
      getMediaTime: () => 0,
      isPlaying: true,
    });
    const windows: number[] = [];
    scheduler.setCallback((fromBeat) => windows.push(fromBeat));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(windows).toEqual([]);
    load();
    await scheduler.whenReady();
    await Promise.resolve();
    expect(windows[0]).toBeLessThanOrEqual(0);
    scheduler.destroy();
  });
});
