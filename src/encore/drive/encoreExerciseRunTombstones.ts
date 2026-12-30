import { encoreDb } from '../db/encoreDb';
import { clockAfter } from '../db/rowClock';
import { defaultRepertoireExtrasRow } from './repertoireWire';

const MAX_DELETED_EXERCISE_RUN_TOMBSTONES = 500;

/** Record run ids the user cleared so union merge cannot resurrect them from another device. */
export async function recordDeletedExerciseRunIds(ids: readonly string[]): Promise<void> {
  const trimmed = ids.map((id) => id.trim()).filter(Boolean);
  if (!trimmed.length) return;
  // Read and write in one step, or a sync in another tab could be overwritten in between.
  await encoreDb.transaction('rw', encoreDb.repertoireExtras, async () => {
    const extras = (await encoreDb.repertoireExtras.get('default')) ?? defaultRepertoireExtrasRow('');
    const merged = [...new Set([...(extras.deletedExerciseRunIds ?? []), ...trimmed])];
    await encoreDb.repertoireExtras.put({
      ...extras,
      deletedExerciseRunIds: merged.slice(-MAX_DELETED_EXERCISE_RUN_TOMBSTONES),
      updatedAt: clockAfter(extras.updatedAt),
    });
  });
}

export function unionDeletedExerciseRunIds(
  local: string[] | undefined,
  remote: string[] | undefined,
): string[] | undefined {
  const merged = [...new Set([...(local ?? []), ...(remote ?? [])])];
  if (!merged.length) return undefined;
  return merged.slice(-MAX_DELETED_EXERCISE_RUN_TOMBSTONES);
}
