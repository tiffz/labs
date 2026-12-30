import { describe, expect, it } from 'vitest';
import { recordPractice } from '../progress/store';
import type { ExerciseProgress, ScalesProgressData } from '../progress/types';
import {
  applyScalesConflictChoices,
  mergeScalesProgress,
  scalesExerciseMergeWouldLoseContent,
} from './scalesDriveMerge';

function baseProgress(overrides: Partial<ScalesProgressData> = {}): ScalesProgressData {
  return {
    version: 4,
    exercises: {},
    currentTierId: 'beginner',
    seenOnboarding: false,
    introducedConcepts: {},
    introducedExerciseHands: {},
    progressUpdatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('mergeScalesProgress', () => {
  const exerciseId = 'C-pentascale-major';
  const stageEarly = `${exerciseId}-p1`;
  const stageLate = `${exerciseId}-p5`;

  it('keeps rich local exercise when remote is sparse', () => {
    const local = baseProgress({
      progressUpdatedAt: '2026-02-01T00:00:00.000Z',
      exercises: {
        [exerciseId]: {
          exerciseId,
          completedStageId: stageEarly,
          currentStageId: stageLate,
          history: [{ exerciseId, stageId: stageEarly, timestamp: 1000, accuracy: 0.95, noteCount: 5, correctCount: 5 }],
          needsReview: false,
          reviewStageId: null,
          lastPracticedAt: '2026-02-01T00:00:00.000Z',
        },
      },
    });
    const remote = baseProgress({
      exercises: {
        [exerciseId]: {
          exerciseId,
          completedStageId: null,
          currentStageId: stageEarly,
          history: [],
          needsReview: false,
          reviewStageId: null,
          lastPracticedAt: null,
        },
      },
    });
    const { progress } = mergeScalesProgress(local, remote);
    expect(progress.exercises[exerciseId]?.currentStageId).toBe(stageLate);
    expect(progress.exercises[exerciseId]?.history).toHaveLength(1);
  });

  it('unions history by timestamp from both devices', () => {
    const local = baseProgress({
      exercises: {
        ex: {
          exerciseId: 'ex',
          completedStageId: null,
          currentStageId: 's1',
          history: [{ exerciseId: 'ex', stageId: 's1', timestamp: 2000, accuracy: 0.9, noteCount: 5, correctCount: 5 }],
          needsReview: false,
          reviewStageId: null,
          lastPracticedAt: null,
        },
      },
    });
    const remote = baseProgress({
      exercises: {
        ex: {
          exerciseId: 'ex',
          completedStageId: null,
          currentStageId: 's1',
          history: [{ exerciseId: 'ex', stageId: 's1', timestamp: 1000, accuracy: 0.8, noteCount: 5, correctCount: 4 }],
          needsReview: false,
          reviewStageId: null,
          lastPracticedAt: null,
        },
      },
    });
    const { progress } = mergeScalesProgress(local, remote);
    expect(progress.exercises.ex?.history.map((r) => r.timestamp)).toEqual([2000, 1000]);
  });

  it('normalizes unknown remote payload through migration pipeline', () => {
    const local = baseProgress();
    const remote = {
      version: 4,
      currentTierId: 'beginner',
      exercises: {},
      seenOnboarding: true,
    };
    const { progress } = mergeScalesProgress(local, remote);
    expect(progress.seenOnboarding).toBe(true);
    expect(progress.progressUpdatedAt).toBeTruthy();
  });
});

function exercise(
  exerciseId: string,
  overrides: Partial<ExerciseProgress> = {},
): ExerciseProgress {
  return {
    exerciseId,
    completedStageId: null,
    currentStageId: `${exerciseId}-p1`,
    history: [],
    needsReview: false,
    reviewStageId: null,
    lastPracticedAt: null,
    ...overrides,
  };
}

describe('scalesExerciseMergeWouldLoseContent (ADR 0020 dry run)', () => {
  const exerciseId = 'C-pentascale-major';
  const stageEarly = `${exerciseId}-p1`;
  const stageLate = `${exerciseId}-p5`;

  it('is safe for normal furthest-stage union', () => {
    expect(
      scalesExerciseMergeWouldLoseContent(
        exercise(exerciseId, { currentStageId: stageEarly }),
        exercise(exerciseId, { currentStageId: stageLate }),
      ),
    ).toBe(false);
  });

  it('flags a stage id that no longer resolves in the curriculum (would be dropped)', () => {
    expect(
      scalesExerciseMergeWouldLoseContent(
        exercise(exerciseId, { completedStageId: `${exerciseId}-removed-stage` }),
        exercise(exerciseId, { completedStageId: stageLate }),
      ),
    ).toBe(true);
  });
});

describe('practice state across syncs', () => {
  const exerciseId = 'C-pentascale-major';
  const stageId = `${exerciseId}-p1`;
  const practice = (from: ScalesProgressData, day: number, accuracy: number) =>
    recordPractice(from, {
      exerciseId,
      stageId,
      timestamp: Date.UTC(2026, 0, day),
      accuracy,
      noteCount: 5,
      correctCount: Math.round(5 * accuracy),
    });

  it('a pull keeps the count of tries on the stage you are working on', () => {
    const here = practice(practice(baseProgress(), 1, 0.8), 2, 0.8);
    const tries = here.exercises[exerciseId].stageMastery?.[stageId]?.attemptCount;
    expect(tries).toBe(2);

    const { progress } = mergeScalesProgress(here, structuredClone(here));

    expect(progress.exercises[exerciseId].stageMastery?.[stageId]?.attemptCount).toBe(tries);
  });

  it('a review passed on one device is not asked for again', () => {
    const flagged = practice(baseProgress(), 1, 0.2);
    expect(flagged.exercises[exerciseId].needsReview).toBe(true);
    const passed = practice(flagged, 2, 1);
    expect(passed.exercises[exerciseId].needsReview).toBe(false);

    for (const { progress } of [mergeScalesProgress(passed, flagged), mergeScalesProgress(flagged, passed)]) {
      expect(progress.exercises[exerciseId].needsReview).toBe(false);
      expect(progress.exercises[exerciseId].reviewStageId).toBeNull();
    }
  });
});

describe('applyScalesConflictChoices', () => {
  const exerciseId = 'C-pentascale-major';
  const stageEarly = `${exerciseId}-p1`;
  const stageLate = `${exerciseId}-p5`;
  const local = baseProgress({
    exercises: { [exerciseId]: exercise(exerciseId, { currentStageId: stageEarly }) },
  });
  const remote = baseProgress({
    exercises: { [exerciseId]: exercise(exerciseId, { currentStageId: stageLate }) },
  });

  it('keeps this device’s progress for choice=local', () => {
    const { progress } = applyScalesConflictChoices(local, remote, new Map([[exerciseId, 'local']]));
    expect(progress.exercises[exerciseId]?.currentStageId).toBe(stageEarly);
  });

  it('takes Drive’s progress for choice=remote', () => {
    const { progress } = applyScalesConflictChoices(local, remote, new Map([[exerciseId, 'remote']]));
    expect(progress.exercises[exerciseId]?.currentStageId).toBe(stageLate);
  });
});
