import { describe, expect, it } from 'vitest';
import { stretchInputAt, TransposeFollow } from './transposeFollow';

const TICK = 0.02;

/** An element beside an AudioContext: ticks both, feeds the follower, keeps the errors. */
function rig(rate: number, { ppm = 0, jitterSec = 0 } = {}) {
  const follow = new TransposeFollow();
  let seed = 7;
  const noise = () => {
    seed = (seed * 16807) % 2147483647;
    return ((seed / 2147483647) * 2 - 1) * jitterSec;
  };
  const state = { ctxTime: 5, elementTime: 12, rate };
  /** Advance; `moving: false` freezes the element. Returns each error, `null` while silent. */
  const run = (
    seconds: number,
    { moving = true, seeking = false } = {}
  ): Array<number | null> => {
    const errors: Array<number | null> = [];
    for (let i = 0; i < Math.round(seconds / TICK); i++) {
      state.ctxTime += TICK;
      if (moving) state.elementTime += TICK * state.rate * (1 + ppm / 1e6);
      const anchor = follow.observe({
        ctxTime: state.ctxTime,
        elementTime: state.elementTime + noise(),
        elementRate: state.rate,
        seeking,
      });
      errors.push(
        anchor
          ? stretchInputAt(anchor, state.ctxTime) - state.elementTime
          : null
      );
    }
    return errors;
  };
  return { follow, state, run };
}

const worst = (errors: Array<number | null>) =>
  Math.max(...errors.map((e) => (e == null ? Infinity : Math.abs(e))));

describe('TransposeFollow', () => {
  for (const rate of [1, 0.75, 0.5]) {
    it(`holds within 10 ms for a minute at ${rate}x, with clock drift and jitter`, () => {
      // 200 ppm is 12 ms a minute: far worse than two clocks on one sound card.
      const { run } = rig(rate, { ppm: 200, jitterSec: 0.004 });
      run(1);
      expect(worst(run(59))).toBeLessThan(0.01);
    });
  }

  it('waits for a started element to prove it is playing', () => {
    const { run } = rig(1);
    expect(run(0.2, { moving: false }).every((e) => e === null)).toBe(true);
    expect(worst(run(1).slice(10))).toBeLessThan(0.005);
  });

  it('is silent for a whole forward seek, not playing ahead of the element', () => {
    const { run, state } = rig(1);
    run(1);
    state.elementTime = 60;
    const during = run(0.3, { moving: false, seeking: true });
    expect(during.every((e) => e === null)).toBe(true);
    expect(worst(run(1).slice(10))).toBeLessThan(0.005);
  });

  it('goes silent when the element stalls, and picks it up again', () => {
    const { run } = rig(1);
    run(1);
    expect(run(0.5, { moving: false }).at(-1)).toBeNull();
    expect(worst(run(1).slice(10))).toBeLessThan(0.005);
  });

  it('closes a small error by nudging the rate, without moving the line', () => {
    const { run, state, follow } = rig(1);
    run(1);
    state.elementTime += 0.02;
    const errors = run(5) as number[];
    expect(Math.abs(errors.at(-1)!)).toBeLessThan(0.002);
    const steps = errors.slice(1).map((e, i) => Math.abs(e - errors[i]!));
    expect(Math.max(...steps)).toBeLessThan(0.001);
    expect(follow.anchor).not.toBeNull();
  });

  it('takes a new element rate at once', () => {
    const { run, state } = rig(1);
    run(1);
    state.rate = 0.5;
    expect(worst(run(1))).toBeLessThan(0.005);
  });

  it('is silent when the element has no usable rate', () => {
    const { run, state } = rig(1);
    run(1);
    state.rate = 0;
    expect(run(0.1).every((e) => e === null)).toBe(true);
  });
});
