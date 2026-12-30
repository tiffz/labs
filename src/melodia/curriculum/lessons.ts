import type { Lesson } from '../types';
import { parseTune } from './notation';

interface WrittenLesson {
  id: string;
  title: string;
  goal: string;
  bpm?: number;
  tunes: string[];
}

const WRITTEN: WrittenLesson[] = [
  {
    id: 'steps-3',
    title: 'Do, re, mi',
    goal: 'Move by step between 3 notes.',
    tunes: [
      'd4 r4 m2 | r2 d2',
      'd2 r2 | m4 r4 d2',
      'd4 d4 r4 r4 | m4 r4 d2',
      'd4 r4 m4 r4 | m4 r4 d2',
    ],
  },
  {
    id: 'steps-5',
    title: 'Up to sol',
    goal: 'Keep moving by step, now as far as sol.',
    tunes: [
      'd4 r4 m4 f4 | s2 s2 | s4 f4 m4 r4 | d1',
      'd4 r4 m2 | m4 f4 s2 | s4 f4 m4 r4 | d1',
      'd2 r2 | m4 f4 s2 | f4 m4 f4 m4 | r2 d2',
      'd4 r4 m4 f4 | s4 f4 m2 | f4 m4 r4 m4 | r2 d2',
    ],
  },
  {
    id: 'home-notes',
    title: 'Do, mi, sol',
    goal: 'Skip between the 3 home notes.',
    tunes: [
      'd4 m4 s2 | s4 m4 d2',
      'd2 m2 | s2 m2 | s4 m4 s4 m4 | d1',
      'd4 m4 d4 m4 | s2 m2 | s4 s4 m4 m4 | d1',
      'd4 s4 m2 | d4 m4 s2 | m4 s4 m2 | d1',
    ],
  },
  {
    id: 'steps-and-skips',
    title: 'Steps and skips',
    goal: 'Mix both, and start on mi or sol.',
    tunes: [
      'm4 r4 d2 | m4 s4 s2 | s4 f4 m4 r4 | d1',
      's4 m4 d2 | r4 m4 f2 | s4 m4 r4 r4 | d1',
      'm4 f4 s2 | s4 m4 d2 | d4 r4 m4 r4 | d1',
      's4 f4 m4 r4 | d4 m4 s2 | s4 f4 m4 r4 | d1',
    ],
  },
  {
    id: 'eighths',
    title: 'Eighth notes',
    goal: 'Sing 2 even notes to a beat.',
    bpm: 60,
    tunes: [
      'd4 r4 m8 m8 r4 | d4 r4 d2',
      'd8 r8 m4 m8 r8 d4 | r4 r4 d2',
      'd4 m4 s8 s8 s4 | s8 f8 m8 r8 d2',
      'm8 m8 r4 d2 | m4 s4 s2 | s8 f8 m4 r2 | d1',
    ],
  },
];

/**
 * Written for Melodia, so there is no licence to clear. Each lesson adds one thing, and
 * `lessons.test.ts` checks that it adds only that. Each has four tunes because singing the same one
 * again trains memory, not reading.
 */
export const LESSONS: Lesson[] = WRITTEN.map(({ id, title, goal, bpm, tunes }) => ({
  id,
  title,
  goal,
  tunes: tunes.map((text, i) => parseTune(`${id}-${i + 1}`, text, { bpm })),
}));
