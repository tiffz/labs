/**
 * Generic tombstone list helpers for portfolio Drive apps (union by id, cap, newest wins).
 */

export type LabsPortfolioTombstone = {
  id: string;
  removedAt: string;
  /** Last time someone brought it back. It is gone only while `removedAt` is later. */
  restoredAt?: string;
};

function later(a: string | undefined, b: string | undefined): string | undefined {
  return a !== undefined && (b === undefined || a >= b) ? a : b;
}

export function normalizePortfolioTombstones(
  tombstones: readonly LabsPortfolioTombstone[],
  max: number,
): LabsPortfolioTombstone[] {
  const byId = new Map<string, LabsPortfolioTombstone>();
  for (const t of tombstones) {
    if (!t?.id?.trim() || typeof t.removedAt !== 'string') continue;
    const existing = byId.get(t.id);
    const removedAt = later(existing?.removedAt, t.removedAt)!;
    const restoredAt = later(existing?.restoredAt, t.restoredAt);
    byId.set(t.id, { id: t.id, removedAt, ...(restoredAt ? { restoredAt } : {}) });
  }
  const list = Array.from(byId.values());
  list.sort((a, b) => (a.removedAt > b.removedAt ? -1 : a.removedAt < b.removedAt ? 1 : 0));
  if (list.length > max) list.length = max;
  return list;
}

export function mergePortfolioTombstoneLists(
  local: readonly LabsPortfolioTombstone[],
  remote: readonly LabsPortfolioTombstone[],
  max: number,
): LabsPortfolioTombstone[] {
  return normalizePortfolioTombstones([...local, ...remote], max);
}

/** The ids that are gone now: removed, and not brought back since. */
export function portfolioTombstoneIdSet(tombstones: readonly LabsPortfolioTombstone[]): Set<string> {
  return new Set(tombstones.filter((t) => !t.restoredAt || t.removedAt > t.restoredAt).map((t) => t.id));
}

/** Mark `ids` as brought back, even when the device that removed them has a fast clock. */
export function restorePortfolioTombstones(
  tombstones: readonly LabsPortfolioTombstone[],
  ids: ReadonlySet<string>,
  restoredAt = new Date().toISOString(),
): LabsPortfolioTombstone[] {
  return tombstones.map((t) => (ids.has(t.id) ? { ...t, restoredAt: later(t.removedAt, restoredAt) } : t));
}
