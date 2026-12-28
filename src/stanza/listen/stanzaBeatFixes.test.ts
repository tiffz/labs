import { describe, expect, it } from 'vitest';
import { applyBeatFix, nearestBeat } from './stanzaBeatFixes';

const grid = { bpm: 120, anchorSec: 0.2 };
/** Distance from `t` to the grid's nearest beat. */
const off = (g: typeof grid, t: number) => Math.abs(nearestBeat(g, t) - t);

describe('applyBeatFix', () => {
  it('moves the click later when it is early, and earlier when it is late', () => {
    expect(off(applyBeatFix(grid, 'early', 30), 30.22)).toBeLessThan(1e-6);
    expect(off(applyBeatFix(grid, 'late', 30), 30.18)).toBeLessThan(1e-6);
  });
  it('moves the grid half a beat', () => {
    expect(off(applyBeatFix(grid, 'between', 30), 30.45)).toBeLessThan(1e-6);
  });
  it('halves and doubles, keeping a click where one was', () => {
    expect(applyBeatFix(grid, 'half', 30)).toEqual({ bpm: 60, anchorSec: 0.2 });
    expect(applyBeatFix(grid, 'double', 30).bpm).toBe(240);
  });
  it('will not leave the tempo range Stanza can save', () => {
    const slow = { bpm: 70, anchorSec: 0 };
    expect(applyBeatFix(slow, 'half', 30)).toBe(slow);
  });
  it('fixes drift by turning the tempo about the spot already lined up', () => {
    const fixed = applyBeatFix(grid, 'early', 150.2, 20.2);
    expect(off(fixed, 20.2)).toBeLessThan(1e-6);
    // Within what a hundredth of a BPM can say at this distance.
    expect(off(fixed, 150.22)).toBeLessThan(0.006);
    expect(fixed.bpm).toBeLessThan(120);
  });
});
