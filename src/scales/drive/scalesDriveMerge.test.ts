// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { labsPortfolioConflictKey } from '../../shared/drive/labsPortfolioConflictAnalysis';
import { recordPractice } from '../progress/store';
import type { ExerciseProgress, PracticeRecord, ScalesProgressData } from '../progress/types';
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
  const practice = (
    from: ScalesProgressData,
    day: number,
    accuracy: number,
    run: Partial<PracticeRecord> = {},
  ) =>
    recordPractice(from, {
      exerciseId,
      stageId,
      timestamp: Date.UTC(2026, 0, day),
      accuracy,
      noteCount: 5,
      correctCount: Math.round(5 * accuracy),
      ...run,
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

describe('a review flag', () => {
  const exerciseId = 'C-pentascale-major';
  const run = (day: number, stage: string, accuracy: number, purpose?: PracticeRecord['purpose']) => ({
    exerciseId,
    stageId: `${exerciseId}-${stage}`,
    timestamp: Date.UTC(2026, 0, day),
    accuracy,
    noteCount: 5,
    correctCount: 5,
    ...(purpose ? { purpose } : {}),
  });
  const flagged = recordPractice(baseProgress(), run(2, 'p1', 0.2));

  it.each([
    ['a clean run on another stage', run(3, 'p2', 1)],
    ['a clean drill on the same stage', run(3, 'p1', 1, 'drill')],
  ])('outlives %s on the other device', (_name, later) => {
    const other = recordPractice(baseProgress(), later);
    for (const { progress } of [mergeScalesProgress(flagged, other), mergeScalesProgress(other, flagged)]) {
      expect(progress.exercises[exerciseId]).toMatchObject({ needsReview: true, reviewStageId: `${exerciseId}-p1` });
    }
  });

  it('keeps the tries of each stage two devices worked on', () => {
    let here = baseProgress();
    for (let day = 1; day < 6; day += 1) here = recordPractice(here, run(day, 'p1', 0.8));
    const there = recordPractice(baseProgress(), run(9, 'p2', 0.8));
    const { progress } = mergeScalesProgress(here, there);
    const tries = progress.exercises[exerciseId].stageMastery;
    expect(tries?.[`${exerciseId}-p1`]?.attemptCount).toBe(5);
    expect(tries?.[`${exerciseId}-p2`]?.attemptCount).toBe(1);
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
