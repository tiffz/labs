import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadClickSample, playClickSampleAt } from '../clickService';
import { DEFAULT_SUBDIVISION_VOLUMES } from '../platform/metronome/preferences';
import { MEDIA_SLAVED_LOOK_AHEAD_SEC } from '../platform/clocks/mediaClockStep';
import { GridMetronomeScheduler } from './gridMetronomePlayback';

vi.mock('../clickService', () => ({
  loadClickSample: vi.fn().mockResolvedValue({ buffer: { duration: 0.05 } }),
  playClickSampleAt: vi.fn(),
}));

vi.mock('../../playback/audioContextLifecycle', () => ({
  ensureAudioContextRunning: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('./scheduleVoiceSample', () => ({
  scheduleVoiceSampleOnContext: vi.fn(),
}));

vi.mock('./metronomeDrumSamples', () => ({
  loadMetronomeDrumSamples: vi.fn().mockResolvedValue(new Map()),
  playMetronomeDrumSampleAt: vi.fn(),
}));

const basePrefs = {
  sourceEnabled: { click: true, voice: false, drum: false },
  subdivisionVolumes: { ...DEFAULT_SUBDIVISION_VOLUMES },
  levelChannelMutes: [],
  channelClickMutes: [],
  channelVoiceMutes: [],
  channelDrumMutes: [],
  clickGain: 0.5,
  voiceGain: 0,
  drumGain: 0,
  voiceMode: 'counting' as const,
  subdivisionLevel: 1 as const,
  masterVolume: 100,
  masterMuted: false,
};

describe('GridMetronomeScheduler', () => {
  beforeEach(() => {
    vi.mocked(playClickSampleAt).mockClear();
  });

  it('does not reschedule the same slot when configure is called with unchanged params', async () => {
    const scheduler = new GridMetronomeScheduler();
    const timeSignature = { numerator: 4, denominator: 4 };
    const ctx = { currentTime: 1 } as AudioContext;

    scheduler.configure(120, timeSignature, basePrefs, 0);
    await scheduler.pollTimeline(ctx, 0, basePrefs, 100, 0.05);
    expect(playClickSampleAt).toHaveBeenCalledTimes(1);

    scheduler.configure(120, timeSignature, basePrefs, 0);
    await scheduler.pollTimeline(ctx, 0, basePrefs, 100, 0.05);
    expect(playClickSampleAt).toHaveBeenCalledTimes(1);
  });

  it('reschedules after reset even when configure params are unchanged', async () => {
    const scheduler = new GridMetronomeScheduler();
    const timeSignature = { numerator: 4, denominator: 4 };
    const ctx = { currentTime: 1 } as AudioContext;

    scheduler.configure(120, timeSignature, basePrefs, 0);
    await scheduler.pollTimeline(ctx, 0, basePrefs, 100, 0.05);
    expect(playClickSampleAt).toHaveBeenCalledTimes(1);

    scheduler.reset();
    scheduler.configure(120, timeSignature, basePrefs, 0);
    await scheduler.pollTimeline(ctx, 0, basePrefs, 100, 0.05);
    expect(playClickSampleAt).toHaveBeenCalledTimes(2);
  });
});

/*
 * The click must not depend on how often it is polled.
 *
 * `pollTimeline` scheduled only slots ALREADY CROSSED — the loop ran to `globalSlot`, the slot at
 * `timelineSec` — so every scheduled click landed at or before `ctx.currentTime`, and the guard
 * that drops anything older than 50ms threw the rest away. The effective horizon was zero.
 *
 * That is invisible at 60Hz, because a frame is 16ms and almost nothing is missed. In a hidden tab
 * Chrome clamps timers to ~1Hz, so a whole second of slots collapses to whichever one happened to
 * fall inside the last 50ms: the click drops to roughly one tick a second and comes back on an
 * arbitrary beat. Meanwhile the drum layer schedules 4s ahead and keeps perfect time — the two aux
 * layers making opposite late decisions from the same clock, which is the ADR 0025 shape.
 *
 * Poll cadence is the dimension the bug lives in, so that is what this parametrises over.
 */
describe('click count is independent of poll cadence', () => {
  const timeSignature = { numerator: 4, denominator: 4 };

  /** Run `durationSec` of timeline at `pollHz`, returning how many clicks were scheduled. */
  async function clicksAtCadence(
    pollHz: number,
    durationSec: number
  ): Promise<number> {
    vi.mocked(playClickSampleAt).mockClear();
    const scheduler = new GridMetronomeScheduler();
    // Horizon must cover the gap between polls, exactly as a hidden tab requires.
    const lookAheadSec = Math.max(0.25, (1 / pollHz) * 2);
    const ctx = { currentTime: 0 } as { currentTime: number } as AudioContext;
    scheduler.configure(120, timeSignature, basePrefs, 0);

    const step = 1 / pollHz;
    for (let t = 0; t <= durationSec + 1e-9; t += step) {
      (ctx as { currentTime: number }).currentTime = t;
      await scheduler.pollTimeline(ctx, t, basePrefs, 100, 0, lookAheadSec);
    }
    /*
     * Count clicks landing INSIDE the window, not total calls. A larger horizon legitimately
     * schedules past the end of the run — that is the point of look-ahead — and counting those
     * would penalise the very behaviour under test. `playClickSampleAt(ctx, sample, audioTime, …)`.
     */
    return vi
      .mocked(playClickSampleAt)
      .mock.calls.filter(
        ([, , audioTime]) => (audioTime as number) <= durationSec + 1e-6
      ).length;
  }

  it('schedules the same clicks at 1Hz as at 60Hz', async () => {
    const fast = await clicksAtCadence(60, 10);
    const slow = await clicksAtCadence(1, 10);
    expect(
      fast,
      'sanity: 10s at 120bpm quarter grid should be ~20 clicks'
    ).toBeGreaterThan(15);
    expect(
      slow,
      `hidden-tab cadence dropped clicks: 60Hz=${fast}, 1Hz=${slow}`
    ).toBe(fast);
  });

  it('holds at intermediate cadences too', async () => {
    const fast = await clicksAtCadence(60, 6);
    for (const hz of [8, 4, 2]) {
      expect(await clicksAtCadence(hz, 6), `cadence ${hz}Hz`).toBe(fast);
    }
  });

  /**
   * Reported: "Offset seems to still start the metronome right away and mute it, making the offset
   * not useful for lining up the start", alongside "sometimes the first metronome beat doesn't
   * play". One mechanism produces both.
   *
   * `pollTimeline` used to `return` as soon as the current slot was negative — i.e. whenever the
   * playhead sat before the anchor, which is precisely what a first-beat offset creates. That
   * return skipped the LOOK-AHEAD too, so slot 0 was never scheduled in advance. It was first seen
   * on the poll after the anchor had already passed, when its audio time is in the past, and the
   * late-drop discarded it. The one beat the offset exists to place is the one that went missing.
   */
  describe('first beat with an offset', () => {
    const timeSignature = { numerator: 4, denominator: 4 };

    it('schedules beat 1 in advance while the playhead is still before the anchor', async () => {
      vi.mocked(playClickSampleAt).mockClear();
      const scheduler = new GridMetronomeScheduler();
      const ctx = { currentTime: 10 } as AudioContext;
      // Beat 1 is 2s into the media; the playhead is 40ms short of it, inside a 100ms look-ahead.
      scheduler.configure(120, timeSignature, basePrefs, 2);
      await scheduler.pollTimeline(ctx, 1.96, basePrefs, 100, 0.02, 0.1);
      expect(playClickSampleAt).toHaveBeenCalledTimes(1);
      // And scheduled for the FUTURE, not clamped to now.
      const when = vi.mocked(playClickSampleAt).mock.calls[0]?.[2] as number;
      expect(when).toBeGreaterThan(ctx.currentTime);
    });

    it('stays silent before the anchor is within reach', async () => {
      vi.mocked(playClickSampleAt).mockClear();
      const scheduler = new GridMetronomeScheduler();
      const ctx = { currentTime: 10 } as AudioContext;
      scheduler.configure(120, timeSignature, basePrefs, 2);
      // A full second early, far outside the look-ahead — nothing to schedule yet.
      await scheduler.pollTimeline(ctx, 1.0, basePrefs, 100, 0.02, 0.1);
      expect(playClickSampleAt).not.toHaveBeenCalled();
    });

    it('never emits a click before beat 1', async () => {
      vi.mocked(playClickSampleAt).mockClear();
      const scheduler = new GridMetronomeScheduler();
      const ctx = { currentTime: 10 } as AudioContext;
      scheduler.configure(120, timeSignature, basePrefs, 2);
      await scheduler.pollTimeline(ctx, 1.96, basePrefs, 100, 0.02, 0.1);
      const times = vi
        .mocked(playClickSampleAt)
        .mock.calls.map((c) => c[2] as number);
      // Exactly one click, and it is beat 1 — no earlier slot may be emitted.
      expect(times).toHaveLength(1);
      expect(times[0]).toBeGreaterThan(ctx.currentTime);
    });

    it('does not double-fire beat 1 once the playhead reaches the anchor', async () => {
      vi.mocked(playClickSampleAt).mockClear();
      const scheduler = new GridMetronomeScheduler();
      const ctx = { currentTime: 10 } as { currentTime: number };
      scheduler.configure(120, timeSignature, basePrefs, 2);
      await scheduler.pollTimeline(
        ctx as AudioContext,
        1.96,
        basePrefs,
        100,
        0.02,
        0.1
      );
      // The audio clock moves with the timeline. Holding it still while the timeline moves is a
      // media clock drifting from the audio clock, which re-times (cancels and re-queues) the click.
      ctx.currentTime = 10.04;
      await scheduler.pollTimeline(
        ctx as AudioContext,
        2.0,
        basePrefs,
        100,
        0.02,
        0.1
      );
      expect(playClickSampleAt).toHaveBeenCalledTimes(1);
    });
  });

  /**
   * The first poll loads the click sample, and the audio clock keeps running while it does. The
   * slot times are measured from the playhead read BEFORE that wait, so they must be anchored to
   * the audio time read with it. Anchoring them to the audio time AFTER the wait moved every click
   * of that poll late by the load time: measured in Stanza as beat 2 at 0.70s instead of 0.50s.
   */
  it('keeps clicks on the beat when the first poll waits for the sample to load', async () => {
    vi.mocked(playClickSampleAt).mockClear();
    const clock = { currentTime: 10 };
    const ctx = clock as unknown as AudioContext;
    vi.mocked(loadClickSample).mockImplementationOnce(async () => {
      clock.currentTime += 0.2;
      return { buffer: { duration: 0.05 } } as Awaited<
        ReturnType<typeof loadClickSample>
      >;
    });
    const scheduler = new GridMetronomeScheduler();
    scheduler.configure(120, { numerator: 4, denominator: 4 }, basePrefs, 0);

    // Playhead 0.3s in, at audio time 10.0: beat 2 (0.5s) is due at audio time 10.2.
    await scheduler.pollTimeline(ctx, 0.3, basePrefs, 100, 0, 0.25);

    const times = vi
      .mocked(playClickSampleAt)
      .mock.calls.map((c) => c[2] as number);
    expect(times).toHaveLength(1);
    expect(times[0]).toBeCloseTo(10.2, 6);
  });

  it('times clicks from the caller’s clock reading, not a later one', async () => {
    vi.mocked(playClickSampleAt).mockClear();
    const scheduler = new GridMetronomeScheduler();
    scheduler.configure(120, { numerator: 4, denominator: 4 }, basePrefs, 0);
    // Read at 10.0, 50 ms before beat 1; the clock moved on before the poll.
    const ctx = { currentTime: 10.0053 } as unknown as AudioContext;
    await scheduler.pollTimeline(ctx, -0.05, basePrefs, 100, 0, 0.2, { trustFrozen: true, audioTime: 10 });
    expect(vi.mocked(playClickSampleAt).mock.calls[0]?.[2]).toBeCloseTo(10.05, 6);
  });

  it('takes up a small tempo change at once', async () => {
    vi.mocked(playClickSampleAt).mockClear();
    const ctx = { currentTime: 10, state: 'running' } as unknown as AudioContext;
    const scheduler = new GridMetronomeScheduler();
    const poll = (bpm: number) => {
      scheduler.configure(bpm, { numerator: 4, denominator: 4 }, basePrefs, 0);
      // Beat 2.2, whatever the tempo: the position is worked out from beats, as Chords does.
      return scheduler.pollTimeline(ctx, 2.2 * (60 / bpm), basePrefs, 100, 0, 0.5, { trustFrozen: true });
    };
    await poll(120);
    await poll(121);
    const last = vi.mocked(playClickSampleAt).mock.calls.at(-1)?.[2];
    expect(last).toBeCloseTo(10 + 0.8 * (60 / 121), 6);
  });

  it('calls off queued clicks and queues them again when the volume or a mute changes', async () => {
    const ctx = { currentTime: 10, state: 'running' } as unknown as AudioContext;
    const stop = vi.fn();
    vi.mocked(playClickSampleAt).mockClear();
    vi.mocked(playClickSampleAt).mockReturnValue({ context: ctx, stop } as unknown as AudioBufferSourceNode);
    const scheduler = new GridMetronomeScheduler();
    scheduler.configure(120, { numerator: 4, denominator: 4 }, basePrefs, 0);
    const poll = (prefs: typeof basePrefs, volume: number) =>
      scheduler.pollTimeline(ctx, 0.1, prefs, volume, 0, 0.5, { trustFrozen: true });
    const queued = () => vi.mocked(playClickSampleAt).mock.calls.map((call) => call[2]);

    await poll(basePrefs, 100);
    await poll(basePrefs, 100);
    expect(queued()).toHaveLength(1); // beat 2, due in 0.4 s
    expect(stop).not.toHaveBeenCalled();

    await poll(basePrefs, 20);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(queued()).toHaveLength(2);
    expect(queued()[1]).toBeCloseTo(queued()[0], 6);

    // Clicks switched off: the one waiting is called off and nothing replaces it.
    await poll({ ...basePrefs, sourceEnabled: { ...basePrefs.sourceEnabled, click: false } }, 20);
    expect(stop).toHaveBeenCalledTimes(2);
    expect(queued()).toHaveLength(2);
    vi.mocked(playClickSampleAt).mockReset();
  });

  it('loads its sample again after a failed load', async () => {
    const ctx = { currentTime: 10, state: 'running' } as unknown as AudioContext;
    const scheduler = new GridMetronomeScheduler();
    vi.mocked(loadClickSample).mockResolvedValueOnce(null);
    await scheduler.warm(ctx, basePrefs);
    expect(scheduler.isWarm(basePrefs)).toBe(false);
    await scheduler.warm(ctx, basePrefs);
    expect(scheduler.isWarm(basePrefs)).toBe(true);
  });

  it('queues at once, before the caller goes on, when its samples are loaded', async () => {
    const ctx = { currentTime: 10, state: 'running' } as unknown as AudioContext;
    const scheduler = new GridMetronomeScheduler();
    scheduler.configure(120, { numerator: 4, denominator: 4 }, basePrefs, 0);
    await scheduler.warm(ctx, basePrefs);
    vi.mocked(playClickSampleAt).mockClear();

    const poll = scheduler.pollTimeline(ctx, -0.1, basePrefs, 100, 0, 0.2, { trustFrozen: true });
    expect(playClickSampleAt).toHaveBeenCalledTimes(1);
    await poll;
  });

  it('keeps beat 1 for the next play when a stop lands while the samples load', async () => {
    vi.mocked(playClickSampleAt).mockClear();
    const ctx = { currentTime: 10 } as unknown as AudioContext;
    const scheduler = new GridMetronomeScheduler();
    scheduler.configure(120, { numerator: 4, denominator: 4 }, basePrefs, 0);
    vi.mocked(loadClickSample).mockImplementationOnce(async () => {
      scheduler.reset();
      return { buffer: { duration: 0.05 } } as Awaited<ReturnType<typeof loadClickSample>>;
    });
    await scheduler.pollTimeline(ctx, 3, basePrefs, 100, 0, 0.2, { trustFrozen: true });
    expect(playClickSampleAt).not.toHaveBeenCalled();

    await scheduler.pollTimeline(ctx, -0.05, basePrefs, 100, 0, 0.2, { trustFrozen: true });
    expect(vi.mocked(playClickSampleAt).mock.calls[0]?.[2]).toBeCloseTo(10.05, 6);
  });

  /**
   * Beat 1 sits exactly where playback starts. If the first poll has to load the click sample,
   * the playhead is past beat 1 by the time it can schedule it, and the late gate drops it. Stanza
   * warms the sample before Play, as its drum layer does.
   */
  describe('beat 1 at playback start', () => {
    const slowLoad = (clock: { currentTime: number }) =>
      vi.mocked(loadClickSample).mockImplementationOnce(async () => {
        clock.currentTime += 0.2;
        return { buffer: { duration: 0.05 } } as Awaited<
          ReturnType<typeof loadClickSample>
        >;
      });

    it('is scheduled by the first poll when the samples were warmed first', async () => {
      vi.mocked(playClickSampleAt).mockClear();
      const clock = { currentTime: 10 };
      const ctx = clock as unknown as AudioContext;
      slowLoad(clock);
      const scheduler = new GridMetronomeScheduler();
      scheduler.configure(120, { numerator: 4, denominator: 4 }, basePrefs, 0);

      await scheduler.warm(ctx, basePrefs);
      await scheduler.pollTimeline(ctx, 0, basePrefs, 100, 0, 0.25);

      const times = vi
        .mocked(playClickSampleAt)
        .mock.calls.map((c) => c[2] as number);
      expect(times[0]).toBeCloseTo(clock.currentTime, 6);
    });

    it('is lost when the first poll has to load them', async () => {
      vi.mocked(playClickSampleAt).mockClear();
      const clock = { currentTime: 10 };
      const ctx = clock as unknown as AudioContext;
      slowLoad(clock);
      const scheduler = new GridMetronomeScheduler();
      scheduler.configure(120, { numerator: 4, denominator: 4 }, basePrefs, 0);

      await scheduler.pollTimeline(ctx, 0, basePrefs, 100, 0, 0.25);

      expect(playClickSampleAt).not.toHaveBeenCalled();
    });
  });

  it('reports warm only after the samples it needs are decoded', async () => {
    const ctx = { currentTime: 10 } as unknown as AudioContext;
    const scheduler = new GridMetronomeScheduler();
    expect(scheduler.isWarm(basePrefs)).toBe(false);
    await scheduler.warm(ctx, basePrefs);
    expect(scheduler.isWarm(basePrefs)).toBe(true);
  });
});

describe('bright clicks', () => {
  const fourFour = { numerator: 4, denominator: 4 };
  const makeCtx = () =>
    ({
      currentTime: 10,
      sampleRate: 8000,
      createBuffer: (_channels: number, length: number) => ({
        length,
        getChannelData: () => new Float32Array(length),
      }),
    }) as unknown as AudioContext;
  /** One bar from beat 1, as [seconds after it, buffer length, volume]. */
  async function bar(accentBeatOne: boolean, prefs = basePrefs, volume = 100) {
    vi.mocked(playClickSampleAt).mockClear();
    vi.mocked(loadClickSample).mockClear();
    const scheduler = new GridMetronomeScheduler();
    scheduler.setClickStyle({ bright: true, accentBeatOne });
    scheduler.configure(120, fourFour, prefs, 0);
    const ctx = makeCtx();
    expect(scheduler.isWarm(prefs)).toBe(false);
    await scheduler.warm(ctx, prefs);
    expect(scheduler.isWarm(prefs)).toBe(true);
    await scheduler.pollTimeline(ctx, 0, prefs, volume, 0, 1.6);
    expect(loadClickSample).not.toHaveBeenCalled();
    return vi
      .mocked(playClickSampleAt)
      .mock.calls.map(([, sample, at, level]) => ({
        at: (at as number) - 10,
        length: (sample as { buffer: AudioBuffer }).buffer.length,
        level: level as number,
      }));
  }

  it('land on the beat, with a longer, louder beat 1', async () => {
    const [one, ...rest] = await bar(true);
    expect([one!.at, ...rest.map((c) => c.at)]).toEqual([0, 0.5, 1, 1.5]);
    for (const c of rest) {
      expect(c.length).toBeLessThan(one!.length);
      expect(c.level).toBeLessThanOrEqual(one!.level);
    }
  });

  it('all sound alike while beat 1 is unknown', async () => {
    const clicks = await bar(false);
    expect(new Set(clicks.map((c) => `${c.length} ${c.level}`)).size).toBe(1);
  });

  it('play at half when the slider is at half, and not at all at zero', async () => {
    const full = await bar(true);
    const half = await bar(true, { ...basePrefs, masterVolume: 50 }, 50);
    expect(half[0]!.level).toBeCloseTo(full[0]!.level / 2, 5);
    const none = await bar(true, { ...basePrefs, masterVolume: 0 }, 0);
    expect(none.every((c) => c.level === 0)).toBe(true);
  });
});

/*
 * Media-slaved clicks (Stanza) are queued half a second ahead, so a main-thread stall cannot drop
 * one. Everything queued has to be called off when the moment it was timed for stops existing: a
 * pause, a seek or loop wrap, a Beat 1 drag, a speed change. Twin of
 * `platform/hooks/mediaTimelineDrumTiming.test.ts` for the drum layer.
 */
describe('media-slaved clicks queued ahead', () => {
  type FakeSource = {
    context: { currentTime: number };
    startAt: number;
    stoppedAt: number | null;
  };
  const timeSignature = { numerator: 4, denominator: 4 };
  const FRAME_SEC = 1 / 60;
  let sources: FakeSource[] = [];

  beforeEach(() => {
    sources = [];
    vi.mocked(playClickSampleAt).mockImplementation((ctx, _sample, when) => {
      const source: FakeSource = {
        context: ctx as unknown as { currentTime: number },
        startAt: when,
        stoppedAt: null,
      };
      sources.push(source);
      return Object.assign(source, {
        stop: (at?: number) => {
          source.stoppedAt = at ?? source.context.currentTime;
        },
      }) as unknown as AudioBufferSourceNode;
    });
  });

  afterEach(() => {
    vi.mocked(playClickSampleAt).mockImplementation(() => undefined as never);
  });

  /** Audio times of clicks that sound: not stopped before they began. */
  const sounding = () =>
    sources
      .filter((s) => s.stoppedAt === null || s.stoppedAt > s.startAt)
      .map((s) => Math.round(s.startAt * 1000) / 1000)
      .sort((a, b) => a - b);

  function setup(opts: { lookAheadSec?: number; hidden?: boolean } = {}) {
    const scheduler = new GridMetronomeScheduler();
    const ctx = { currentTime: 0 } as { currentTime: number };
    // A hidden tab trusts a frozen reading after a wrap, as Stanza's hook passes it.
    const media = { rate: 1, trustFrozen: opts.hidden ?? false };
    scheduler.configure(120, timeSignature, basePrefs, 0);
    const poll = (audioTime: number, mediaTime: number) => {
      ctx.currentTime = audioTime;
      return scheduler.pollTimeline(
        ctx as unknown as AudioContext,
        mediaTime,
        basePrefs,
        100,
        0,
        // The horizon Stanza's metronome hook passes.
        opts.lookAheadSec ?? MEDIA_SLAVED_LOOK_AHEAD_SEC,
        media
      );
    };
    /** Steady playback at 60 Hz from `fromAudio` to `toAudio`. */
    const play = async (
      fromAudio: number,
      toAudio: number,
      mediaAtFrom: number
    ) => {
      for (let t = fromAudio; t <= toAudio + 1e-9; t += FRAME_SEC) {
        await poll(t, mediaAtFrom + (t - fromAudio) * media.rate);
      }
    };
    return { scheduler, ctx, media, poll, play };
  }

  it('a main-thread stall does not drop the beat behind it', async () => {
    const { play, poll } = setup();
    await play(0, 0.2, 0);
    expect(sounding()).toContain(0.5);
    await poll(0.55, 0.55);
    await play(0.55 + FRAME_SEC, 1.2, 0.55 + FRAME_SEC);
    expect(sounding().filter((t) => t <= 1.2)).toEqual([0, 0.5, 1]);
  });

  it('a stale clock that leaps at the start still queues the next beat before a stall', async () => {
    const { poll, play } = setup();
    await poll(0, 0);
    await poll(0.044, 0.39);
    await play(0.305, 0.8, 0.651);
    expect(sounding().filter((t) => t <= 0.8)).toEqual([0, 0.154, 0.654]);
  });

  it('a clock that catches up between two polls does not play beat 1 twice', async () => {
    const { poll, play } = setup();
    await poll(0.747, 0);
    await poll(0.747, 0.022);
    await play(0.757, 1.3, 0.03);
    expect(sounding().filter((t) => t <= 1.3)).toEqual([0.747, 1.225]);
  });

  it("does not play the click on the loop end: it is the next pass's beat 1", async () => {
    const { play, media } = setup();
    Object.assign(media, { loop: { start: 0, end: 2 } });
    await play(0, 1.95, 0);
    expect(sounding()).toEqual([0, 0.5, 1, 1.5]);
  });

  it('pausing (reset) calls off the clicks queued ahead', async () => {
    const { play, scheduler } = setup();
    await play(0, 0.3, 0);
    expect(sounding()).toContain(0.5);
    scheduler.reset();
    expect(sounding()).toEqual([0]);
  });

  it('a loop wrap calls off the old pass and lands on the new one', async () => {
    const { play } = setup();
    await play(0, 2.3, 0);
    expect(sounding()).toContain(2.5);
    await play(2.32, 3.4, 0);
    expect(sounding().filter((t) => t >= 2.3 && t <= 3.4)).toEqual([
      2.32, 2.82, 3.32,
    ]);
  });

  it('dragging Beat 1 calls off clicks timed for the old grid', async () => {
    const { play, scheduler } = setup();
    await play(0, 0.3, 0);
    expect(sounding()).toContain(0.5);
    scheduler.configure(120, timeSignature, basePrefs, 0.1);
    await play(0.3 + FRAME_SEC, 1.2, 0.3 + FRAME_SEC);
    expect(sounding().filter((t) => t <= 1.2)).toEqual([0, 0.6, 1.1]);
  });

  it('at half speed the clicks land a full second apart on the audio clock', async () => {
    const { play, media } = setup();
    media.rate = 0.5;
    await play(0, 2.2, 0);
    expect(sounding().filter((t) => t <= 2.2)).toEqual([0, 1, 2]);
  });

  it('changing speed mid-song retimes the clicks already queued', async () => {
    const { play, media } = setup();
    await play(0, 0.3, 0);
    expect(sounding()).toContain(0.5);
    media.rate = 0.5;
    await play(0.3 + FRAME_SEC, 1.0, 0.3 + FRAME_SEC * 0.5);
    expect(sounding().filter((t) => t <= 1.0)).toEqual([0, 0.7]);
  });

  it('re-times queued clicks when the media clock holds after a seek', async () => {
    const { play, poll } = setup();
    await play(0, 2.3, 0);
    // Measured after a wrap: a reading 40 ms ahead of what you hear, then a hold.
    await poll(2.4, 0);
    await poll(2.426, 0.02);
    await poll(2.447, 0.026);
    await poll(2.47, 0.026);
    await play(2.474, 3.1, 0.03);
    const after = sounding().filter((t) => t > 2.45 && t < 3.2);
    expect(after).toHaveLength(1);
    expect(after[0]).toBeCloseTo(2.944, 2);
  });

  // CI run 49910633986; the drum twin explains the trace. This landing is already past the slot.
  it('after a loop wrap, holds beat 1 through the creep and plays it once', async () => {
    const { play, poll } = setup();
    await play(0, 3.85, 0);
    const trace = [
      [-96, 2.0086],
      [-59, 2.0142],
      [-37, 2.0145],
      [-24, 2.016],
      [-1, 2.0161],
      [26, 2.034],
      [49, 2.0574],
    ];
    for (const [ms, media] of trace) await poll(4 + ms / 1000, media);
    expect(sounding().filter((t) => t > 3.6)).toEqual([]);
    // Playing. The click is asked for at the beat's own time, now just past, so it sounds at once.
    await poll(4.072, 2.0812);
    await play(4.072 + FRAME_SEC, 4.3, 2.0812 + FRAME_SEC);
    const after = sounding().filter((t) => t > 3.6);
    expect(after).toHaveLength(2);
    expect(after[0]).toBeCloseTo(3.991, 3);
    expect(after[1]).toBeCloseTo(4.491, 3);
  });

  // CI run 50382786943, as the drum twin: no frame for the first 467 ms of the pass.
  it('still plays beat 1 when the first poll after a wrap is 467 ms in', async () => {
    const { play, poll, media } = setup();
    Object.assign(media, { loop: { start: 0, end: 3.4 } });
    await play(0, 3.391, 0);
    await poll(4.467, 0.4674);
    await poll(4.49, 0.4896);
    const after = sounding().filter((t) => t > 3.95 && t < 4.6);
    expect(after).toHaveLength(2);
    // Asked for at the beat's own time, long past, so it sounds at once.
    expect(after[0]).toBeCloseTo(4, 2);
    expect(after[1]).toBeCloseTo(4.5, 2);
  });

  it('polling once a second (hidden tab), a loop wrap schedules the next second at once', async () => {
    const { poll } = setup({ lookAheadSec: 4, hidden: true });
    await poll(0, 0);
    await poll(1, 1);
    await poll(2, 2);
    await poll(2.3, 0);
    expect(sounding().filter((t) => t >= 2.3 && t < 3.4)).toEqual([
      2.3, 2.8, 3.3,
    ]);
  });

  it('without a look-ahead (Chords) a wrap stops nothing', async () => {
    const scheduler = new GridMetronomeScheduler();
    const ctx = { currentTime: 10 } as { currentTime: number };
    scheduler.configure(120, timeSignature, basePrefs, 0);
    await scheduler.pollTimeline(
      ctx as unknown as AudioContext,
      1.5,
      basePrefs,
      100,
      0.05
    );
    await scheduler.pollTimeline(
      ctx as unknown as AudioContext,
      0,
      basePrefs,
      100,
      0.05
    );
    expect(sources).toHaveLength(2);
    expect(sources.every((s) => s.stoppedAt === null)).toBe(true);
  });
});
