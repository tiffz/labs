import { appendLabsCrashLogEntry } from '../utils/labsCrashLog';

/**
 * The last check on a merge result before it is saved, on this device or on Drive: every row that was
 * there before is still there, or somebody deleted it. A row that is gone without a delete record means
 * the merge has a fault. It goes back in, and it is counted.
 *
 * `before` holds the rows of both sides as they were. `wasDeleted` says whether a delete record covers
 * this copy of a row. When both sides had a lost row, the newer copy goes back.
 */
export function keepEveryRow<T extends { id: string; updatedAt: string }>(
  merged: readonly T[],
  before: readonly T[],
  wasDeleted: (row: T) => boolean,
): { rows: T[]; putBack: number } {
  const kept = new Set(merged.map((row) => row.id));
  const lost = new Map<string, T>();
  for (const row of before) {
    if (kept.has(row.id) || wasDeleted(row)) continue;
    const copy = lost.get(row.id);
    if (!copy || row.updatedAt > copy.updatedAt) lost.set(row.id, row);
  }
  return { rows: [...merged, ...lost.values()], putBack: lost.size };
}

/** Tell the crash alarm that a merge dropped rows: how many, with no titles and no ids. */
export function reportRowsPutBack(appId: string, putBack: number): void {
  if (putBack === 0) return;
  void appendLabsCrashLogEntry({
    appId,
    // Not the page's own address, which can hold the id of a row.
    route: `/${appId}/`,
    message: `A Drive merge dropped ${putBack} rows that nobody deleted. They were kept.`,
    source: 'window-error',
  });
}
