import { describe, expect, it } from 'vitest';
import { LESSONS } from '../curriculum/lessons';
import { parseTune } from '../curriculum/notation';
import { placeTune } from '../placement';
import type { PitchSample, Placement, Tune } from '../types';
import { scoreTake } from './scoreTake';

const TUNE = parseTune('t', 'd4 r4 m4 r4 | m4 r4 d2');
const HOME: Placement = { key: 'C', doMidi: 60, writtenDoMidi: 60 };

/** Sings a tune: one sample every 20 ms, `lag` seconds behind the click, changed by `sing`. */
function take(
  tune: Tune,
  placement: Placement,
  sing: (midi: number, index: number, t: number) => number | null = (midi) => midi,
  lag = 0.18
): PitchSample[] {
  const beatSec = 60 / tune.bpm;
  const out: PitchSample[] = [];
  for (let t = 0; t < tune.totalBeats * beatSec + lag; t += 0.02) {
    const beat = (t - lag) / beatSec;
    const index = tune.notes.findIndex((n) => beat >= n.startBeat && beat < n.startBeat + n.beats);
    const note = tune.notes[index];
    out.push({ t, midi: note && note.fromDo !== null ? sing(placement.doMidi + note.fromDo, index, t) : null });
  }
  return out;
}

const right = (samples: PitchSample[], tune = TUNE, placement = HOME) => {
  const { right: count, total } = scoreTake(samples, tune, placement);
  return `${count}/${total}`;
};

describe('scoreTake', () => {
  // These four takes all scored gold before the rebuild, or bronze for the last.
  it('gives full marks to the right tune, and to nothing else that used to get them', () => {
    expect(right(take(TUNE, HOME))).toBe('7/7');
    // One held note, a semitone flat throughout, and the notes in reverse.
    expect(scoreTake(take(TUNE, HOME, () => 62), TUNE, HOME).right).toBeLessThan(4);
    expect(right(take(TUNE, HOME, (midi) => midi - 1))).toBe('0/7');
    const rising = parseTune('up', 'd4 r4 m4 f4 | s1');
    const reversed = [67, 65, 64, 62, 60];
    expect(scoreTake(take(rising, HOME, (_m, i) => reversed[i]!), rising, HOME).right).toBeLessThan(2);
  });

  it('accepts the right tune in another octave', () => {
    expect(right(take(TUNE, HOME, (midi) => midi - 12))).toBe('7/7');
    expect(right(take(TUNE, HOME, (midi) => midi + 12))).toBe('7/7');
  });

  it('names the note that was off, and which way', () => {
    const score = scoreTake(take(TUNE, HOME, (midi, i) => (i === 2 ? midi - 1 : midi)), TUNE, HOME);
    expect(score.notes.map((n) => n.verdict)).toEqual(['right', 'right', 'low', 'right', 'right', 'right', 'right']);
    expect(score.notes[2]!.offBy).toBeCloseTo(-1);
    expect(score.shiftedBy).toBeNull();
  });

  it('says when the shape was right but it all sat low', () => {
    expect(scoreTake(take(TUNE, HOME, (midi) => midi - 1), TUNE, HOME).shiftedBy).toBeCloseTo(-1);
    expect(scoreTake(take(TUNE, HOME), TUNE, HOME).shiftedBy).toBeNull();
  });

  it.each([0, 0.1, 0.25, 0.4])('lines up a take that reaches us %s seconds late', (lag) => {
    expect(right(take(TUNE, HOME, (midi) => midi, lag))).toBe('7/7');
  });

  it('forgives vibrato and small wobble, and not a quarter tone and more', () => {
    expect(right(take(TUNE, HOME, (midi, _i, t) => midi + 0.4 * Math.sin(t * 35)))).toBe('7/7');
    expect(right(take(TUNE, HOME, (midi, i) => midi + (i === 0 ? 0.7 : 0)))).toBe('6/7');
  });

  it('calls a silent note unheard, never wrong', () => {
    const score = scoreTake(take(TUNE, HOME, (midi, i) => (i === 3 ? null : midi)), TUNE, HOME);
    expect(score.notes[3]!.verdict).toBe('unheard');
    expect(score.right).toBe(6);
    const silent = scoreTake(take(TUNE, HOME, () => null), TUNE, HOME);
    expect(silent.notes.every((n) => n.verdict === 'unheard')).toBe(true);
    expect(scoreTake([], TUNE, HOME).right).toBe(0);
  });

  it('hears a late entry, and does not call the singer late for a slow device', () => {
    const beatSec = 60 / TUNE.bpm;
    const late = take(TUNE, HOME, (midi, i, t) => {
      const since = t - 0.18 - TUNE.notes[i]!.startBeat * beatSec;
      return i === 2 && since < 0.35 * beatSec ? null : midi;
    });
    expect(scoreTake(late, TUNE, HOME).notes[2]!.timing).toBe('late');
    const steady = scoreTake(take(TUNE, HOME, (midi) => midi, 0.3), TUNE, HOME);
    expect(steady.notes.filter((n) => n.timing !== 'on')).toEqual([]);
  });

  it('gives full marks to every shipped tune sung right, in a low and a high voice', () => {
    for (const tune of LESSONS.flatMap((l) => l.tunes)) {
      for (const range of [{ low: 48, high: 60 }, { low: 64, high: 76 }]) {
        const placement = placeTune(tune, range);
        const score = scoreTake(take(tune, placement), tune, placement);
        expect(`${tune.id} ${score.right}/${score.total}`).toBe(`${tune.id} ${score.total}/${score.total}`);
      }
    }
  });
});
