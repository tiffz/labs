import {
  listLabsDriveUndoRingSnapshots,
  migrateLegacyLocalStorageUndoRing,
  pushLabsDriveUndoRingSnapshot,
} from '../../shared/drive/labsDriveUndoRingDb';
import type { RepertoireWirePayload } from '../types';
import { serializeRepertoireWire } from './repertoireWire';

const LEGACY_KEY = 'encore_drive_undo_snapshots_v1';
const MAX = 10;
const ONE_DAY_MS = 24 * 60 * 60_000;

export type EncoreDriveUndoSnapshotTrigger = 'pre-pull' | 'pre-merge' | 'manual-backup';

export type EncoreDriveUndoSnapshot = {
  createdAt: number;
  label: string;
  trigger: EncoreDriveUndoSnapshotTrigger;
  wireJson: string;
};

let legacyMigrated = false;

async function ensureMigrated(): Promise<void> {
  if (legacyMigrated) return;
  legacyMigrated = true;
  await migrateLegacyLocalStorageUndoRing({
    appId: 'encore',
    legacyStorageKey: LEGACY_KEY,
    payloadFromLegacy: (row) => (typeof row.wireJson === 'string' ? row.wireJson : null),
  });
}

/**
 * All locally-retained pre-sync snapshots (newest first), used as an additional data-loss recovery
 * source alongside Drive revision history — a snapshot taken before a destructive merge on *this*
 * device can hold content that Drive has since pruned (Drive auto-expires unpinned JSON revisions).
 */
export async function readEncoreDriveUndoSnapshots(): Promise<EncoreDriveUndoSnapshot[]> {
  await ensureMigrated();
  const rows = await listLabsDriveUndoRingSnapshots('encore', MAX);
  return rows.map((r) => ({
    createdAt: r.createdAt,
    label: r.label,
    trigger: r.trigger as EncoreDriveUndoSnapshotTrigger,
    wireJson: r.payloadJson,
  }));
}

/**
 * Keep this device's library as it was before a merge changed it. A small save merges too, many times in
 * an evening, so it only adds a copy when there is none from the last 24 hours.
 */
export async function keepSafetyCopy(library: RepertoireWirePayload, isSmallSave: boolean): Promise<void> {
  try {
    await ensureMigrated();
    const [newest] = isSmallSave ? await listLabsDriveUndoRingSnapshots('encore', 1) : [];
    if (newest && Date.now() - newest.createdAt < ONE_DAY_MS) return;
    await pushLabsDriveUndoRingSnapshot(
      'encore',
      serializeRepertoireWire(library),
      'pre-pull',
      new Date().toLocaleString(),
      MAX,
    );
  } catch {
    /* quota */
  }
}
