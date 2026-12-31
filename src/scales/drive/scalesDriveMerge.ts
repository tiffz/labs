import {
  labsPortfolioConflictKey,
  type LabsPortfolioConflictChoices,
} from '../../shared/drive/labsPortfolioConflictAnalysis';
import { TIERS, findExercise } from '../curriculum/tiers';
import type {
  ExerciseProgress,
  IntroducedConcepts,
  IntroducedHands,
  PracticeRecord,
  ScalesProgressData,
} from '../progress/types';
import { normalizeScalesProgressPayload, REVIEW_ACCURACY_THRESHOLD } from '../progress/store';

const MAX_HISTORY_PER_EXERCISE = 20;

export type ScalesDriveMergeReport = {
  exercisesMerged: number;
  exercisesFromLocalOnly: number;
  exercisesFromRemoteOnly: number;
  historyRowsMerged: number;
};

function stageIndex(exerciseId: string, stageId: string | null): number {
  if (!stageId) return -1;
  const found = findExercise(exerciseId);
  if (!found) return -1;
  return found.exercise.stages.findIndex((s) => s.id === stageId);
}

function furtherStageId(exerciseId: string, a: string | null, b: string | null): string | null {
  const ia = stageIndex(exerciseId, a);
  const ib = stageIndex(exerciseId, b);
  if (ia < 0) return b;
  if (ib < 0) return a;
  return ia >= ib ? a : b;
}

function tierIndex(tierId: string): number {
  const i = TIERS.findIndex((t) => t.id === tierId);
  return i < 0 ? 0 : i;
}

function mergeHistory(local: PracticeRecord[], remote: PracticeRecord[]): PracticeRecord[] {
  const byTs = new Map<number, PracticeRecord>();
  for (const r of [...local, ...remote]) {
    const existing = byTs.get(r.timestamp);
    if (!existing || r.accuracy >= existing.accuracy) {
      byTs.set(r.timestamp, r);
    }
  }
  return [...byTs.values()].sort((a, b) => b.timestamp - a.timestamp).slice(0, MAX_HISTORY_PER_EXERCISE);
}

function mergeIntroducedConcepts(a: IntroducedConcepts, b: IntroducedConcepts): IntroducedConcepts {
  const out: IntroducedConcepts = { ...a };
  for (const [k, v] of Object.entries(b)) {
    if (v === true) {
      out[k as keyof IntroducedConcepts] = true;
    }
  }
  return out;
}

function mergeIntroducedHands(
  a: Record<string, IntroducedHands>,
  b: Record<string, IntroducedHands>,
): Record<string, IntroducedHands> {
  const out: Record<string, IntroducedHands> = { ...a };
  for (const [exerciseId, hands] of Object.entries(b)) {
    const prev = out[exerciseId] ?? {};
    out[exerciseId] = {
      right: prev.right || hands.right,
      left: prev.left || hands.left,
      both: prev.both || hands.both,
    };
  }
  return out;
}

/** True when the last run that counts on the flagged stage passed. History is newest first. */
function reviewPassed(stageId: string | null, history: readonly PracticeRecord[]): boolean {
  const last = history.find((run) => run.stageId === stageId && run.purpose !== 'drill');
  return last !== undefined && last.accuracy >= REVIEW_ACCURACY_THRESHOLD;
}

/** Tries per stage: the side with more tries knows more, and a tie goes to the later practice. */
function mergeStageMastery(
  latest: ExerciseProgress['stageMastery'],
  older: ExerciseProgress['stageMastery'],
): ExerciseProgress['stageMastery'] {
  const merged = { ...latest };
  for (const [stageId, state] of Object.entries(older ?? {})) {
    if (state.attemptCount > (merged[stageId]?.attemptCount ?? 0)) merged[stageId] = state;
  }
  return merged;
}

function mergeExerciseProgress(local: ExerciseProgress, remote: ExerciseProgress): ExerciseProgress {
  const exerciseId = local.exerciseId || remote.exerciseId;
  const history = mergeHistory(local.history ?? [], remote.history ?? []);
  const completedStageId = furtherStageId(
    exerciseId,
    local.completedStageId,
    remote.completedStageId,
  );
  const currentStageId =
    furtherStageId(exerciseId, local.currentStageId, remote.currentStageId) ??
    local.currentStageId ??
    remote.currentStageId;
  const latest = (local.lastPracticedAt ?? '') >= (remote.lastPracticedAt ?? '') ? local : remote;
  const older = latest === local ? remote : local;
  // A flag stays until that stage is played well again, on either device. Practice on another stage,
  // or a drill, says nothing about it.
  const flagged = [latest, older].find((side) => side.needsReview && !reviewPassed(side.reviewStageId, history));
  const notice = latest.pendingRegressNotice;
  return {
    exerciseId,
    completedStageId,
    currentStageId,
    history,
    needsReview: flagged !== undefined,
    reviewStageId: flagged?.reviewStageId ?? null,
    lastPracticedAt: latest.lastPracticedAt,
    stageMastery: mergeStageMastery(latest.stageMastery, older.stageMastery),
    // "Moved back to stage X" is only true if the furthest stage of the two is still X.
    ...(notice?.toStageId === currentStageId ? { pendingRegressNotice: notice } : {}),
  };
}

function maxIso(a: string | undefined, b: string | undefined): string | undefined {
  const ta = (a ?? '').trim();
  const tb = (b ?? '').trim();
  if (!ta) return tb || undefined;
  if (!tb) return ta;
  return ta >= tb ? ta : tb;
}

/**
 * ADR 0020 dry-run content-loss gate: true when auto-merging this exercise
 * would drop stage progress one side earned. The union merge keeps the
 * furthest stage, so this only fires when a stage id is no longer resolvable
 * in the current curriculum (renamed/removed stage) and would be dropped.
 */
export function scalesExerciseMergeWouldLoseContent(
  local: ExerciseProgress,
  remote: ExerciseProgress,
): boolean {
  const merged = mergeExerciseProgress(local, remote);
  const exerciseId = merged.exerciseId;
  const stageLost = (side: string | null, mergedStage: string | null): boolean => {
    if (!side || side === mergedStage) return false;
    const sideIdx = stageIndex(exerciseId, side);
    const mergedIdx = stageIndex(exerciseId, mergedStage);
    // Unknown stage id dropped, or merged landed behind a stage a side had reached.
    return sideIdx < 0 || mergedIdx < sideIdx;
  };
  return (
    stageLost(local.completedStageId, merged.completedStageId) ||
    stageLost(remote.completedStageId, merged.completedStageId) ||
    stageLost(local.currentStageId, merged.currentStageId) ||
    stageLost(remote.currentStageId, merged.currentStageId)
  );
}

/**
 * The picked copy's stages on top of the merged row, so runs from both devices stay. A stage this
 * build does not know keeps the merged value: taking it would send the learner back to stage one.
 */
function withPickedStages(picked: ExerciseProgress, merged: ExerciseProgress): ExerciseProgress {
  const { completedStageId, currentStageId } = picked;
  const known = (id: string | null) => !findExercise(merged.exerciseId) || stageIndex(merged.exerciseId, id) >= 0;
  const out = { ...picked, ...merged };
  if (!known(currentStageId) && !known(completedStageId)) return out;
  return {
    ...out,
    completedStageId: completedStageId == null || known(completedStageId) ? completedStageId : merged.completedStageId,
    // Normalizing moves `current === completed` on to the next stage.
    currentStageId: known(currentStageId) ? currentStageId : (completedStageId ?? merged.currentStageId),
  };
}

/** False when both picks would leave the same stages, so there is nothing to ask. */
export function scalesPicksDiffer(local: ExerciseProgress, remote: ExerciseProgress): boolean {
  const merged = mergeExerciseProgress(local, remote);
  const [a, b] = [withPickedStages(local, merged), withPickedStages(remote, merged)];
  return a.completedStageId !== b.completedStageId || a.currentStageId !== b.currentStageId;
}

/** Apply per-exercise picks (ADR 0020): the picked copy's stages stand, everything else merges. */
export function applyScalesConflictChoices(
  localRaw: ScalesProgressData,
  remoteRaw: ScalesProgressData,
  choices: LabsPortfolioConflictChoices,
): { progress: ScalesProgressData; report: ScalesDriveMergeReport } {
  const { progress, report } = mergeScalesProgress(localRaw, remoteRaw);
  const exercises = { ...progress.exercises };
  for (const [id, merged] of Object.entries(exercises)) {
    const choice = choices.get(labsPortfolioConflictKey('exercise', id));
    // The raw copies: normalizing has already replaced a stage id this build does not know.
    const picked = choice && (choice === 'local' ? localRaw : remoteRaw).exercises?.[id];
    if (picked) exercises[id] = withPickedStages(picked, merged);
  }
  return { progress: normalizeScalesProgressPayload({ ...progress, exercises }), report };
}

/**
 * Non-destructive merge of local and remote progress. Output is normalized
 * (migrate + reconcile) before return.
 */
export function mergeScalesProgress(
  localRaw: ScalesProgressData,
  remoteRaw: unknown,
): { progress: ScalesProgressData; report: ScalesDriveMergeReport } {
  const local = normalizeScalesProgressPayload(localRaw);
  const remote = normalizeScalesProgressPayload(remoteRaw);
  if (!remote) {
    return {
      progress: local,
      report: {
        exercisesMerged: 0,
        exercisesFromLocalOnly: Object.keys(local.exercises).length,
        exercisesFromRemoteOnly: 0,
        historyRowsMerged: 0,
      },
    };
  }

  const ids = new Set([...Object.keys(local.exercises), ...Object.keys(remote.exercises)]);
  const exercises: Record<string, ExerciseProgress> = {};
  let exercisesMerged = 0;
  let exercisesFromLocalOnly = 0;
  let exercisesFromRemoteOnly = 0;
  let historyRowsMerged = 0;

  for (const id of ids) {
    const l = local.exercises[id];
    const r = remote.exercises[id];
    if (l && r) {
      const merged = mergeExerciseProgress(l, r);
      exercises[id] = merged;
      exercisesMerged += 1;
      historyRowsMerged += merged.history.length;
    } else if (l) {
      exercises[id] = l;
      exercisesFromLocalOnly += 1;
    } else if (r) {
      exercises[id] = r;
      exercisesFromRemoteOnly += 1;
    }
  }

  const localTierIdx = tierIndex(local.currentTierId);
  const remoteTierIdx = tierIndex(remote.currentTierId);
  const currentTierId = remoteTierIdx > localTierIdx ? remote.currentTierId : local.currentTierId;

  const progress = normalizeScalesProgressPayload({
    version: 4,
    exercises,
    currentTierId,
    seenOnboarding: local.seenOnboarding || remote.seenOnboarding,
    introducedConcepts: mergeIntroducedConcepts(local.introducedConcepts, remote.introducedConcepts),
    introducedExerciseHands: mergeIntroducedHands(
      local.introducedExerciseHands,
      remote.introducedExerciseHands,
    ),
    progressUpdatedAt: maxIso(local.progressUpdatedAt, remote.progressUpdatedAt),
  })!;

  return {
    progress,
    report: {
      exercisesMerged,
      exercisesFromLocalOnly,
      exercisesFromRemoteOnly,
      historyRowsMerged,
    },
  };
}

export function formatScalesDriveMergeReport(report: ScalesDriveMergeReport): string {
  const parts: string[] = [];
  if (report.exercisesMerged > 0) parts.push(`merged ${report.exercisesMerged} exercise${report.exercisesMerged === 1 ? '' : 's'}`);
  if (report.exercisesFromRemoteOnly > 0) {
    parts.push(`added ${report.exercisesFromRemoteOnly} from Drive`);
  }
  if (report.exercisesFromLocalOnly > 0) {
    parts.push(`kept ${report.exercisesFromLocalOnly} local-only`);
  }
  return parts.length > 0 ? parts.join(', ') : 'already in sync';
}
