import { describe, expect, it } from 'vitest';
import { placeTune, syllable } from '../placement';
import type { Tune } from '../types';
import { LESSONS } from './lessons';
import { parseTune } from './notation';

const pitches = (tune: Tune) => tune.notes.flatMap((n) => (n.fromDo === null ? [] : [n.fromDo]));
const SCALE = [0, 2, 4, 5, 7, 9, 11];
const HOME_NOTES = [0, 4, 7];
/** Leaps, counted in scale steps: 0 repeats, 1 is a step. */
const moves = (tune: Tune) =>
  pitches(tune).slice(1).map((p, i) => [pitches(tune)[i]!, p] as const)
    .map(([a, b]) => ({ a, b, steps: Math.abs(SCALE.indexOf(a) - SCALE.indexOf(b)) }));
const tunesOf = (id: string) => LESSONS.find((l) => l.id === id)!.tunes;

describe('parseTune', () => {
  it('reads syllables, octaves, dots and rests', () => {
    const tune = parseTune('t', "d4. r8 z4 t,4 | d'1");
    expect(tune.notes.map((n) => n.fromDo)).toEqual([0, 2, null, -1, 12]);
    expect(tune.notes.map((n) => n.startBeat)).toEqual([0, 1.5, 2, 3, 4]);
    expect(tune.totalBeats).toBe(8);
  });

  it('refuses a bar of the wrong length and a word it cannot read', () => {
    expect(() => parseTune('t', 'd4 r4 m4')).toThrow('bar 1 has 3 beats');
    expect(() => parseTune('t', 'd4 x4 m2')).toThrow('cannot read "x4"');
  });
});

describe('the lessons', () => {
  const tunes = LESSONS.flatMap((l) => l.tunes);

  it('has no repeated tune or id', () => {
    expect(new Set(tunes.map((t) => t.id)).size).toBe(tunes.length);
    expect(new Set(tunes.map((t) => JSON.stringify(t.notes))).size).toBe(tunes.length);
  });

  it.each(tunes)('$id ends on do, starts on a home note, and stays in the scale', (tune) => {
    expect(pitches(tune).at(-1)).toBe(0);
    expect(HOME_NOTES).toContain(pitches(tune)[0]);
    expect(pitches(tune).map(syllable)).not.toContain(null);
  });

  // Each lesson adds one thing. A tune that sneaks in another is too hard for its place.
  it('lessons 1 and 2 only repeat or step, and grow from mi to sol', () => {
    for (const tune of [...tunesOf('steps-3'), ...tunesOf('steps-5')]) {
      expect(moves(tune).filter((m) => m.steps > 1), tune.id).toEqual([]);
    }
    expect(Math.max(...tunesOf('steps-3').flatMap(pitches))).toBe(4);
    // Every tune in "Up to sol" goes up to sol.
    expect(tunesOf('steps-5').map((t) => Math.max(...pitches(t)))).toEqual([7, 7, 7, 7]);
  });

  it('lesson 3 uses only do, mi and sol', () => {
    expect([...new Set(tunesOf('home-notes').flatMap(pitches))].sort()).toEqual(HOME_NOTES);
  });

  it('lesson 4 leaps between home notes, or by one skip of a third', () => {
    for (const tune of tunesOf('steps-and-skips')) {
      const hard = moves(tune).filter(
        (m) => m.steps > 2 && !(HOME_NOTES.includes(m.a) && HOME_NOTES.includes(m.b))
      );
      expect(hard, tune.id).toEqual([]);
    }
    expect(new Set(tunesOf('steps-and-skips').map((t) => pitches(t)[0]))).toEqual(new Set([4, 7]));
  });

  it('eighth notes arrive in lesson 5, in every tune, and not before', () => {
    const hasEighths = (t: Tune) => t.notes.some((n) => n.beats === 0.5);
    for (const lesson of LESSONS) {
      expect(lesson.tunes.map(hasEighths), lesson.id).toEqual(lesson.tunes.map(() => lesson.id === 'eighths'));
    }
  });
});

describe('placeTune', () => {
  it('moves a lesson between keys, for every voice', () => {
    for (const range of [{ low: 48, high: 60 }, { low: 55, high: 67 }, { low: 60, high: 72 }]) {
      for (const { id, tunes: four } of LESSONS) {
        const keys = new Set(four.map((tune, turn) => placeTune(tune, range, turn).key));
        expect(keys.size, `${id} from ${range.low}`).toBeGreaterThan(1);
      }
    }
  });

  const DO_PITCH: Record<string, number> = { C: 0, G: 7, F: 5, D: 2, Bb: 10, A: 9, Eb: 3 };
  const tunes = LESSONS.flatMap((l) => l.tunes);

  it.each([36, 43, 48, 52, 55, 60, 64, 67])('fits every tune into the octave above %s', (low) => {
    for (const [turn, tune] of tunes.entries()) {
      const { key, doMidi, writtenDoMidi } = placeTune(tune, { low, high: low + 12 }, turn);
      const sung = pitches(tune).map((p) => p + doMidi);
      expect(Math.min(...sung), tune.id).toBeGreaterThanOrEqual(low);
      expect(Math.max(...sung), tune.id).toBeLessThanOrEqual(low + 12);
      // The key on the page is the key you hear: do really is the note the key is named for.
      expect(doMidi % 12).toBe(DO_PITCH[key]);
      expect(Math.abs(writtenDoMidi - doMidi) % 12).toBe(0);
      // Drawn from middle C up, and never above the staff's first ledger line.
      expect(writtenDoMidi + Math.min(...pitches(tune))).toBeGreaterThanOrEqual(60);
      expect(writtenDoMidi + Math.max(...pitches(tune))).toBeLessThanOrEqual(81);
    }
  });
});
