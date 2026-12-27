import { describe, expect, it } from 'vitest';
import {
  isMediaClockJump,
  MediaClockTiming,
  type MediaClockReading,
} from './mediaClockStep';

const at = (
  audioTime: number,
  mediaTime: number,
  rate = 1
): MediaClockReading => ({
  audioTime,
  mediaTime,
  rate,
});

describe('isMediaClockJump', () => {
  it('calls a loop wrap or a seek a jump, either way', () => {
    expect(isMediaClockJump(at(2.3, 2.3), at(2.32, 0))).toBe(true);
    expect(isMediaClockJump(at(1, 1), at(1.016, 30))).toBe(true);
  });

  it('does not call a stall, a hold or a coarse clock catching up a jump', () => {
    expect(isMediaClockJump(at(0, 0.2), at(0.35, 0.55))).toBe(false);
    expect(isMediaClockJump(at(0, 0.02), at(0.04, 0.02))).toBe(false);
    expect(isMediaClockJump(at(0, 1), at(0.016, 1.25))).toBe(false);
  });
});

describe('MediaClockTiming', () => {
  it('takes the first reading as the reference', () => {
    const timing = new MediaClockTiming();
    expect(timing.observe(at(10, 2))).toEqual({ kind: 'fresh' });
    expect(timing.audioTimeAt(2.5)).toBeCloseTo(10.5, 9);
  });

  it('keeps the reference through steady playback and a stall', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 0));
    for (let t = 0.016; t <= 0.2; t += 0.016)
      expect(timing.observe(at(t, t)).kind).toBe('steady');
    expect(timing.observe(at(0.55, 0.55)).kind).toBe('steady');
  });

  it('holds a first reading the caller says is not playing yet, until the clock runs', () => {
    const timing = new MediaClockTiming();
    expect(timing.observe(at(0, 2), { landed: true }).kind).toBe('held');
    expect(timing.audioTimeAt(2)).toBeNaN();
    // Frozen while it seeks: still no answer, where an unflagged start would be `fresh`.
    expect(timing.observe(at(0.1, 2)).kind).toBe('held');
    expect(timing.observe(at(0.2, 2.07)).kind).toBe('resumed');
    expect(timing.audioTimeAt(2.17)).toBeCloseTo(0.3, 9);
  });

  it('at a start, holds while the clock is frozen, then owes the beat it began on', () => {
    const timing = new MediaClockTiming();
    const starting = { starting: true };
    expect(timing.observe(at(1, 2), starting).kind).toBe('held');
    expect(timing.observe(at(1.05, 2), starting).kind).toBe('held');
    // The first motion is enough: a plain start does not wait out the creep.
    expect(timing.observe(at(1.07, 2.013), starting)).toEqual({
      kind: 'resumed',
      owedFrom: 1.95,
    });
    expect(timing.audioTimeAt(2)).toBeCloseTo(1.057, 9);
  });

  it('at a start, a frozen clock that leaps is playback, not a seek', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 2), { starting: true });
    expect(timing.observe(at(0.044, 2.39), { starting: true })).toEqual({
      kind: 'resumed',
      owedFrom: 1.95,
    });
  });

  it('ignores `starting` once the clock has a reference', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 0));
    expect(timing.observe(at(0.02, 0.02), { starting: true }).kind).toBe(
      'steady'
    );
  });

  /** Feed a wrap's readings ([ms, media time]) and return the kind and time of each update. */
  const land = (trace: [number, number][], rate = 1) => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 3.9, rate));
    const kinds = trace.map(
      ([ms, media]) => timing.observe(at(1 + ms / 1000, media, rate)).kind
    );
    return { timing, kinds };
  };

  /*
   * Two loop wraps on CI (run 49910633986), in ms from the moment the music really came back. The
   * clock creeps, stalls, then runs.
   */
  it('holds through a creep that keeps step for one frame, until the clock runs', () => {
    const { timing, kinds } = land([
      [-102, 2.0],
      [-55, 2.01],
      [-36, 2.0295],
      [-21, 2.0311],
      [6, 2.0311],
      [27, 2.0311],
      [33, 2.0344],
      [51, 2.0521],
      [69, 2.0701],
    ]);
    expect(kinds.slice(0, -1)).toEqual(Array(8).fill('held'));
    expect(kinds.at(-1)).toBe('resumed');
    // 2.0 was at the restart, by the running clock.
    expect(timing.audioTimeAt(2)).toBeCloseTo(0.999, 3);
  });

  it('holds through a creep whose landing is already past the loop start', () => {
    const { timing, kinds } = land([
      [-96, 2.0086],
      [-59, 2.0142],
      [-37, 2.0145],
      [-24, 2.016],
      [-1, 2.0161],
      [26, 2.034],
      [49, 2.0574],
      [72, 2.0812],
    ]);
    expect(kinds.slice(0, -1)).toEqual(Array(7).fill('held'));
    expect(kinds.at(-1)).toBe('resumed');
    expect(timing.audioTimeAt(2)).toBeCloseTo(0.991, 3);
  });

  /*
   * CI runs 50423363550 and 50423917648: the clock creeps, stalls, creeps AGAIN and stalls again.
   * The second creep can keep step for a whole frame (21 ms in 22 ms), so motion after a stall
   * proves nothing. Beat 1 sounded 32-40 ms early.
   */
  it.each([
    [
      'song wrap, dev server',
      [
        [-84, 2.012],
        [-60, 2.012],
        [-40, 2.024],
        [-19, 2.024],
        [-1, 2.031],
        [18, 2.031],
        [36, 2.036],
        [56, 2.056],
        [74, 2.074],
      ],
    ],
    [
      'song wrap, production build',
      [
        [-86, 2.011],
        [-54, 2.011],
        [-32, 2.032],
        [-4, 2.033],
        [27, 2.033],
        [52, 2.053],
        [81, 2.08],
      ],
    ],
    [
      'section wrap, production build',
      [
        [-81, 2.015],
        [-61, 2.023],
        [-48, 2.023],
        [-33, 2.031],
        [-16, 2.032],
        [4, 2.032],
        [20, 2.032],
        [41, 2.041],
        [69, 2.069],
      ],
    ],
  ] as [string, [number, number][]][])(
    'holds through a second creep: %s',
    (_label, trace) => {
      const timing = new MediaClockTiming();
      const look = { loop: { start: 2, end: 4 } };
      timing.observe(at(0.83, 3.99), look);
      const kinds = trace.map(
        ([ms, media]) => timing.observe(at(1 + ms / 1000, media), look).kind
      );
      expect(kinds.slice(0, -1)).toEqual(Array(trace.length - 1).fill('held'));
      expect(kinds.at(-1)).toBe('resumed');
      expect(Math.abs(timing.audioTimeAt(2) - 1)).toBeLessThan(0.002);
    }
  );

  it('has no time for a hit while held', () => {
    const { timing } = land([
      [0, 2],
      [100, 2],
      [200, 2],
    ]);
    expect(timing.audioTimeAt(2)).toBeNaN();
  });

  // The same wrap at 60 Hz on an idle Mac, where the creep keeps step with the audio clock throughout.
  it('waits out a long creep at full speed', () => {
    const { timing, kinds } = land([
      [-60, 2],
      [-43, 2],
      [-26, 2.017],
      [-8, 2.035],
      [9, 2.035],
      [25, 2.035],
      [42, 2.043],
      [58, 2.059],
      [76, 2.077],
    ]);
    expect(kinds.slice(0, -1)).toEqual(Array(8).fill('held'));
    expect(kinds.at(-1)).toBe('resumed');
    expect(timing.audioTimeAt(2)).toBeCloseTo(0.999, 3);
  });

  it('owes the beat it landed on', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 3.9));
    timing.observe(at(0.1, 2));
    expect(timing.observe(at(0.5, 2.37))).toEqual({
      kind: 'resumed',
      owedFrom: expect.closeTo(1.95, 9) as number,
    });
  });

  it('resumes on a clock that only moves in coarse steps', () => {
    const { kinds } = land([
      [0, 2],
      [100, 2],
      [200, 2],
      [250, 2.25],
    ]);
    expect(kinds).toEqual(['held', 'held', 'held', 'resumed']);
  });

  it('judges the clock by the playback rate', () => {
    // At 0.5x, 35 ms of song is 70 ms of playback.
    const { timing, kinds } = land(
      [
        [0, 2],
        [100, 2],
        [180, 2.035],
      ],
      0.5
    );
    expect(kinds).toEqual(['held', 'held', 'resumed']);
    expect(timing.audioTimeAt(2)).toBeCloseTo(1.11, 6);
  });

  it('takes a frozen reading after a wrap at its word in a hidden tab', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 2.3), { trustFrozen: true });
    expect(timing.observe(at(1, 0), { trustFrozen: true }).kind).toBe('jumped');
    expect(timing.audioTimeAt(0.5)).toBeCloseTo(1.5, 9);
  });

  it('trusts a forward leap: a stale clock catching up is already moving', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 0));
    expect(timing.observe(at(0.044, 0.39)).kind).toBe('jumped');
    expect(timing.audioTimeAt(0.5)).toBeCloseTo(0.154, 9);
  });

  it('re-anchors on a speed change', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 0));
    const update = timing.observe(at(0.016, 0.016, 0.5));
    expect(update.kind).toBe('drifted');
    expect(timing.audioTimeAt(0.516)).toBeCloseTo(1.016, 6);
  });

  /*
   * A whole-song wrap on a production build in CI (run 50371133017). The element fires `ended`, so
   * the app counts as stopped for a moment and both layers reset before the next pass.
   */
  it('holds after a stop too, when playback comes back further down the song', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0.734, 8));
    timing.reset();
    const kinds = [
      [-70, 0.0262],
      [-6, 0.0296],
      [-1, 0.0296],
      [30, 0.0299],
      [59, 0.0586],
      [89, 0.0893],
    ].map(([ms, media]) => timing.observe(at(1 + ms / 1000, media)).kind);
    // The first reading is already past the creep, which looks like a frozen seek: only the distance
    // from it can tell.
    expect(kinds).toEqual([...Array<string>(5).fill('held'), 'resumed']);
    expect(timing.audioTimeAt(0)).toBeCloseTo(1, 3);
  });

  describe('a jump back whose first reading is well into the pass (loop 2-4 s)', () => {
    const first = (gapSec: number, media: number, loop = true) => {
      const timing = new MediaClockTiming();
      timing.observe(at(0, 3.99));
      return timing.observe(
        at(gapSec, media),
        loop ? { loop: { start: 2, end: 4 } } : {}
      );
    };

    it('is the wrap when there was time to play that far: beat 1 is owed at once', () => {
      const update = first(0.7, 2.467);
      expect(update.kind).toBe('resumed');
      if (update.kind === 'resumed')
        expect(update.owedFrom).toBeCloseTo(1.95, 6);
    });
    it('is held when the reading may still be the creep', () => {
      expect(first(0.1, 2.03).kind).toBe('held');
    });
    it('is a seek when there was no time to play that far', () => {
      expect(first(0.1, 2.467).kind).toBe('held');
    });
    it('is a seek when nothing loops', () => {
      expect(first(0.7, 2.467, false).kind).toBe('held');
    });
  });

  it('keeps holding when a layer resets before the clock is playing', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 3.9));
    expect(timing.observe(at(0.1, 2)).kind).toBe('held');
    timing.reset();
    expect(timing.observe(at(0.116, 2)).kind).toBe('held');
  });

  it('a pause and resume in place is a plain start', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 2));
    timing.reset();
    expect(timing.observe(at(5, 2)).kind).toBe('fresh');
  });

  it('starts over after reset', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 0));
    timing.reset();
    expect(timing.observe(at(5, 0)).kind).toBe('fresh');
  });

  it('holds a jump ahead while the player loads, then owes the beat it landed on', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 1));
    const loading = { loading: true };
    expect(timing.observe(at(0.016, 4), loading).kind).toBe('held');
    expect(timing.observe(at(0.3, 4), loading).kind).toBe('held');
    // The first reading after loading is music already: no creep to wait out.
    expect(timing.observe(at(0.316, 4.03))).toEqual({
      kind: 'resumed',
      owedFrom: 3.95,
    });
  });

  it('after a stall in place, owes only what had not sounded', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 3.9));
    timing.observe(at(0.12, 4.02));
    const loading = { loading: true };
    expect(timing.observe(at(0.136, 4.02), loading).kind).toBe('held');
    expect(timing.observe(at(0.4, 4.02), loading).kind).toBe('held');
    const update = timing.observe(at(0.416, 4.04));
    expect(update.kind).toBe('resumed');
    // The old timing had reached 4.036 when the stall began, so the beat at 4.0 has sounded.
    expect(update.kind === 'resumed' && update.owedFrom).toBeCloseTo(4.037, 6);
  });

  it('owes the landed beat when a stall turns out to be a jump', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 1));
    const loading = { loading: true };
    // The seek is sent a frame before the player reports the new position.
    timing.observe(at(0.016, 1.016), loading);
    timing.observe(at(0.032, 4), loading);
    expect(timing.observe(at(0.3, 4.03))).toEqual({
      kind: 'resumed',
      owedFrom: 3.95,
    });
  });

  it('owes the landed beat when the time moves on before loading ends', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 3.98));
    const loading = { loading: true };
    // Read off YouTube at a loop wrap on the live site: 2.187 came a frame ahead of "playing".
    timing.observe(at(0.016, 2), loading);
    timing.observe(at(0.3, 2), loading);
    expect(timing.observe(at(0.316, 2.187), loading).kind).toBe('held');
    expect(timing.observe(at(0.333, 2.208))).toEqual({
      kind: 'resumed',
      owedFrom: 1.95,
    });
  });

  it('after a long frame gap, does not count a beat that was never queued as sounded', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 3.9));
    // No frame for 0.7 s. Hits were queued up to 4.4 only, so the beat at 4.5 never sounded.
    timing.observe(at(0.7, 4.02), { loading: true });
    const update = timing.observe(at(0.716, 4.04));
    expect(update.kind === 'resumed' && update.owedFrom).toBeCloseTo(4.401, 6);
  });

  it('does not hold in a hidden tab, which ticks once a second', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 1));
    const hidden = { loading: true, trustFrozen: true };
    expect(timing.observe(at(1, 4), hidden).kind).toBe('jumped');
  });
});
