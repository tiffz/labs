import { mergeScalesProgress } from '../scales/drive/scalesDriveMerge';
import type { ExerciseProgress, ScalesProgressData } from '../scales/progress/types';
import {
  FIXED,
  type Reasons,
  f,
  req,
  type Table,
  table,
  iso,
  T0,
  ONE_CLOCK,
} from './mergeLawKit';

const scaleId = 'C-pentascale-major';
const exercise: ExerciseProgress = {
  exerciseId: scaleId,
  completedStageId: null,
  currentStageId: `${scaleId}-p1`,
  history: [],
  needsReview: false,
  reviewStageId: null,
  lastPracticedAt: T0,
};
const scales = (exercises: Record<string, ExerciseProgress>): ScalesProgressData => ({
  version: 4,
  exercises,
  currentTierId: 'tier-0',
  seenOnboarding: false,
  introducedConcepts: {},
  introducedExerciseHands: {},
  progressUpdatedAt: T0,
});
const mastery = (attemptCount: number) => ({
  [`${scaleId}-p1`]: { attemptCount, firstPerfectAtAttempt: null, requiredPerfectStreak: null, currentPerfectStreak: 0 },
});
const run = (accuracy: number) => [
  { exerciseId: scaleId, stageId: `${scaleId}-p1`, timestamp: 1, accuracy, noteCount: 5, correctCount: 5 },
];

const SEEN: Reasons = { newer: 'Shown once on any device counts as shown.' };
const SEEN_ONCE: Reasons = { ...SEEN, other: SEEN.newer, delete: SEEN.newer };
const REVIEW: Reasons = {
  newer: 'Only a pass on the flagged stage clears a review. Later practice alone does not, checked by the Scales tests.',
};
const TRIES: Reasons = {
  newer: 'The side with more tries on a stage wins, so practice on another stage cannot lose them.',
  delete: 'Counters of a finished stage may return. Nothing reads them once the stage is done.',
};

export const SCALES: Table[] = [
  table<ExerciseProgress>({
    name: 'Scales exercise',
    covers: ['scales/drive/scalesDriveMerge.ts'],
    base: exercise,
    at: (row, clock) => ({ ...row, lastPracticedAt: iso(clock) }),
    merge: (a, b) => mergeScalesProgress(scales({ [scaleId]: a }), scales({ [scaleId]: b })).progress.exercises[scaleId],
    oneClock: ONE_CLOCK,
    fields: {
      exerciseId: 'row key',
      lastPracticedAt: 'the clock',
      completedStageId: 'moves with currentStageId, checked by the Scales tests',
      currentStageId: req(`${scaleId}-p1`, `${scaleId}-p5`, { newer: 'The furthest stage wins: progress earned on either device counts.' }),
      history: f(run(0.5), run(0.9), { newer: 'Runs union; two readings of one run keep the better.', delete: 'Runs only grow.' }, { empty: { value: [] } }),
      needsReview: req(true, false, REVIEW),
      reviewStageId: 'moves with needsReview',
      stageMastery: f(mastery(1), mastery(2), TRIES),
      pendingRegressNotice: 'moves with currentStageId',
    },
  }),
  table<ScalesProgressData>({
    name: 'Scales progress',
    covers: ['scales/drive/scalesDriveMerge.ts'],
    base: scales({}),
    at: (row, clock) => ({ ...row, progressUpdatedAt: iso(clock) }),
    merge: (a, b) => mergeScalesProgress(a, b).progress,
    fields: {
      version: FIXED,
      progressUpdatedAt: 'the clock',
      exercises: 'the "Scales exercise" table',
      currentTierId: req('tier-1', 'tier-2', { newer: 'The furthest tier wins.', other: 'The furthest tier wins.' }),
      seenOnboarding: req(true, false, SEEN),
      introducedConcepts: f({ metronome: true }, { freeTempo: true }, SEEN_ONCE, { empty: { value: {} } }),
      introducedExerciseHands: f({ x: { left: true } }, { x: { right: true } }, SEEN_ONCE, { empty: { value: {} } }),
    },
  }),
];
