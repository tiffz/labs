import type { Lesson } from '../types';
import { parseTune } from './notation';

function fourTunes(
  id: string,
  title: string,
  goal: string,
  tunes: string[],
  options: { beatsPerBar?: number; bpm?: number } = {}
): Lesson {
  return { id, title, goal, tunes: tunes.map((text, i) => parseTune(`${id}-${i + 1}`, text, options)) };
}

/**
 * Written for Melodia, so there is no licence to clear. Each lesson adds one thing, and
 * `lessons.test.ts` checks that it adds only that. Each has four tunes because singing the same one
 * again trains memory, not reading.
 */
export const LESSONS: Lesson[] = [
  fourTunes('steps-3', 'Do, re, mi', 'Move by step between 3 notes.', [
    'd4 r4 m2 | r2 d2',
    'd2 r2 | m4 r4 d2',
    'd4 d4 r4 r4 | m4 r4 d2',
    'd4 r4 m4 r4 | m4 r4 d2',
  ]),
  fourTunes('steps-5', 'Up to sol', 'Keep moving by step, now as far as sol.', [
    'd4 r4 m4 f4 | s2 s2 | s4 f4 m4 r4 | d1',
    'd4 r4 m2 | m4 f4 s2 | s4 f4 m4 r4 | d1',
    'd2 r2 | m4 f4 s2 | f4 m4 f4 m4 | r2 d2',
    'd4 r4 m4 f4 | s4 f4 m2 | f4 m4 r4 m4 | r2 d2',
  ]),
  fourTunes('home-notes', 'Do, mi, sol', 'Skip between the 3 home notes.', [
    'd4 m4 s2 | s4 m4 d2',
    'd2 m2 | s2 m2 | s4 m4 s4 m4 | d1',
    'd4 m4 d4 m4 | s2 m2 | s4 s4 m4 m4 | d1',
    'd4 s4 m2 | d4 m4 s2 | m4 s4 m2 | d1',
  ]),
  fourTunes('steps-and-skips', 'Steps and skips', 'Mix both, and start on mi or sol.', [
    'm4 r4 d2 | m4 s4 s2 | s4 f4 m4 r4 | d1',
    's4 m4 d2 | r4 m4 f2 | s4 m4 r4 r4 | d1',
    'm4 f4 s2 | s4 m4 d2 | d4 r4 m4 r4 | d1',
    's4 f4 m4 r4 | d4 m4 s2 | s4 f4 m4 r4 | d1',
  ]),
  fourTunes(
    'eighths',
    'Eighth notes',
    'Sing 2 even notes to a beat.',
    [
      'd4 r4 m8 m8 r4 | d4 r4 d2',
      'd8 r8 m4 m8 r8 d4 | r4 r4 d2',
      'd4 m4 s8 s8 s4 | s8 f8 m8 r8 d2',
      'm8 m8 r4 d2 | m4 s4 s2 | s8 f8 m4 r2 | d1',
    ],
    { bpm: 60 }
  ),
];
