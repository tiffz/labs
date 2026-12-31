// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { labsPortfolioConflictKey } from '../../shared/drive/labsPortfolioConflictAnalysis';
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

const pick = (id: string, choice: 'local' | 'remote') =>
  new Map([[labsPortfolioConflictKey('exercise', id), choice]]);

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
    const { progress } = applyScalesConflictChoices(local, remote, pick(exerciseId, 'local'));
    expect(progress.exercises[exerciseId]?.currentStageId).toBe(stageEarly);
  });

  it('takes Drive’s progress for choice=remote', () => {
    const { progress } = applyScalesConflictChoices(local, remote, pick(exerciseId, 'remote'));
    expect(progress.exercises[exerciseId]?.currentStageId).toBe(stageLate);
  });

  const run = (timestamp: number) => ({
    exerciseId,
    stageId: stageEarly,
    timestamp,
    accuracy: 1,
    noteCount: 5,
    correctCount: 5,
  });

  it.each(['local', 'remote'] as const)('keeps the practice runs of both devices for choice=%s', (choice) => {
    const { progress } = applyScalesConflictChoices(
      baseProgress({ exercises: { [exerciseId]: exercise(exerciseId, { history: [run(1)] }) } }),
      baseProgress({ exercises: { [exerciseId]: exercise(exerciseId, { history: [run(2)] }) } }),
      pick(exerciseId, choice),
    );
    expect(progress.exercises[exerciseId]?.history.map((r) => r.timestamp)).toEqual([2, 1]);
  });

  it('does not reset the learner when Drive’s stages come from another build', () => {
    const { progress } = applyScalesConflictChoices(
      baseProgress({
        exercises: { [exerciseId]: exercise(exerciseId, { completedStageId: stageEarly, currentStageId: stageLate }) },
      }),
      baseProgress({
        exercises: {
          [exerciseId]: exercise(exerciseId, { completedStageId: 'gone-1', currentStageId: 'gone-2' }),
        },
      }),
      pick(exerciseId, 'remote'),
    );
    expect(progress.exercises[exerciseId]).toMatchObject({ completedStageId: stageEarly, currentStageId: stageLate });
  });

  it('takes the stage it knows when only one of Drive’s two stages is from another build', () => {
    const { progress } = applyScalesConflictChoices(
      baseProgress({
        exercises: {
          [exerciseId]: exercise(exerciseId, { completedStageId: `${exerciseId}-p4`, currentStageId: stageLate }),
        },
      }),
      baseProgress({
        exercises: { [exerciseId]: exercise(exerciseId, { completedStageId: stageEarly, currentStageId: 'gone' }) },
      }),
      pick(exerciseId, 'remote'),
    );
    expect(progress.exercises[exerciseId]).toMatchObject({
      completedStageId: stageEarly,
      currentStageId: `${exerciseId}-p2`,
    });
  });
});
