import { keepEveryRow } from '../../shared/drive/labsDriveKeepEveryRow';
import type { DirtySyncRow, RepertoireExtrasRow, SyncMetaRow } from '../db/encoreDb';
import { clockAfter } from '../db/rowClock';
import type { EncorePerformance, EncoreSong, RepertoireWirePayload } from '../types';
import { sameJson } from '../utils/sameJson';
import { mergePerformanceRecords, mergeSongRecords, type RowChoices } from './encoreRepertoireMerge';
import { filterTombstonedRows, isTombstoned } from './encoreRepertoireTombstones';
import { analyzeRepertoireConflict, type ConflictAnalysis } from './repertoireConflictAnalysis';
import { maxRepertoireClock, mergeRepertoireExtras, repertoireExtrasFromWire } from './repertoireWire';

/** Everything one device holds, read at one moment. */
export interface LocalLibrary {
  songs: EncoreSong[];
  performances: EncorePerformance[];
  extras: RepertoireExtrasRow;
  /** What this device changed and has not yet seen on Drive. */
  marks: DirtySyncRow[];
  /** Where this device last was in step with Drive. */
  meta: SyncMetaRow;
}

type UnsentRow = Pick<DirtySyncRow, 'kind' | 'rowId' | 'op'>;

export interface LibraryMerge {
  songs: EncoreSong[];
  performances: EncorePerformance[];
  extras: RepertoireExtrasRow;
  /** The marks to keep: what Drive lacks, holds an older copy of, or holds though it was deleted here. */
  unsent: UnsentRow[];
  /** True when Drive lacks anything, a delete record included. */
  driveIsBehind: boolean;
  /** The newest clock in Drive's copy. */
  driveClock: string;
  /** Rows that this merge lost and the last check put back. */
  putBack: number;
}

/** The marks that still say something. Encore used to keep a mark after it had sent the row. */
function marksSinceLastPush({ marks, meta }: LocalLibrary): DirtySyncRow[] {
  return marks.filter((mark) => mark.markedAt >= (meta.lastSuccessfulPushAt ?? ''));
}

/** True when this device holds something that Drive has not seen. */
export function hasUnsentChanges({ songs, performances, extras, marks, meta }: LocalLibrary): boolean {
  const newest = maxRepertoireClock(songs, performances, extras.updatedAt);
  return marks.length > 0 || newest > (meta.lastSyncedLocalMaxUpdatedAt ?? '');
}

/** Which rows changed here, on Drive, or on both sides since this device was last in step with Drive. */
export function compareWithDrive(local: LocalLibrary, onDrive: RepertoireWirePayload): ConflictAnalysis {
  // Both sides' delete records count, or the app would ask about a row that the merge then drops.
  const deleted = mergeRepertoireExtras(local.extras, repertoireExtrasFromWire(onDrive));
  const changedHere = new Set(marksSinceLastPush(local).map((mark) => mark.id));
  return analyzeRepertoireConflict(local, onDrive, local.meta, deleted, changedHere);
}

/** Compares contents, not marks: another device can write over a row that this one has already sent. */
function rowsDriveLacks(
  kind: 'song' | 'performance',
  merged: { id: string }[],
  onDrive: { id: string }[],
): UnsentRow[] {
  const theirs = new Map(onDrive.map((row) => [row.id, row]));
  const mine = new Set(merged.map((row) => row.id));
  return [
    ...merged
      .filter((row) => !sameJson(row, theirs.get(row.id)))
      .map((row): UnsentRow => ({ kind, rowId: row.id, op: 'upsert' })),
    ...onDrive.filter((row) => !mine.has(row.id)).map((row): UnsentRow => ({ kind, rowId: row.id, op: 'delete' })),
  ];
}

/**
 * Bring this device and Drive's copy together, and say what Drive still lacks. Without an entry in
 * `choices`, the newer copy of a row wins; {@link compareWithDrive} finds the rows to ask about first.
 *
 * The result is what the device saves, and what a push then sends.
 */
export function mergeLibraryWithDrive(
  local: LocalLibrary,
  onDrive: RepertoireWirePayload,
  choices?: RowChoices,
): LibraryMerge {
  const { meta } = local;
  const firstSync = !meta.lastRemoteModified;
  const lastSynced = meta.lastSyncedLocalMaxUpdatedAt ?? '';
  const driveExtras = repertoireExtrasFromWire(onDrive);
  const driveClock = maxRepertoireClock(onDrive.songs, onDrive.performances, driveExtras.updatedAt);

  // On a first sync Drive's settings win: this device may hold nothing but the empty ones it started with.
  const settingsMark = local.marks.find((mark) => mark.kind === 'extras');
  const settingsChangedHere =
    !firstSync &&
    settingsMark !== undefined &&
    (marksSinceLastPush(local).includes(settingsMark) || local.extras.updatedAt > lastSynced);
  const extras = mergeRepertoireExtras(local.extras, driveExtras, settingsChangedHere);
  if (firstSync && extras.milestoneTemplate.length === 0) extras.milestoneTemplate = local.extras.milestoneTemplate;

  const deletedRunIds = new Set(extras.deletedExerciseRunIds ?? []);
  // Content-aware: never let a newer-but-empty song row wipe filled exercise answers (ADR 0019), nor a
  // newer-but-sparser performance drop a video. A row deleted on either device stays deleted unless its
  // clock says that it was restored or edited since.
  const songs = keepEveryRow(
    filterTombstonedRows(mergeSongRecords(local.songs, onDrive.songs, { deletedRunIds, choices }), extras.deletedSongIds),
    [...local.songs, ...onDrive.songs],
    (song) => isTombstoned(song, extras.deletedSongIds),
  );
  const performances = keepEveryRow(
    filterTombstonedRows(
      mergePerformanceRecords(local.performances, onDrive.performances, { choices }),
      extras.deletedPerformanceIds,
    ),
    [...local.performances, ...onDrive.performances],
    (performance) => isTombstoned(performance, extras.deletedPerformanceIds),
  );

  const unsentRows = [
    ...rowsDriveLacks('song', songs.rows, onDrive.songs),
    ...rowsDriveLacks('performance', performances.rows, onDrive.performances),
  ];
  // Settings carry no clock of their own. A difference is this device's to send only if it changed
  // them; otherwise two devices could each keep putting back what the other took away.
  const extrasUnsent =
    (settingsChangedHere || local.extras.updatedAt > lastSynced) &&
    !sameJson({ ...extras, updatedAt: '' }, { ...driveExtras, updatedAt: '' });

  return {
    songs: songs.rows,
    performances: performances.rows,
    extras: { ...extras, updatedAt: extrasUnsent ? clockAfter(driveClock) : driveExtras.updatedAt },
    unsent:
      extrasUnsent && settingsChangedHere
        ? [...unsentRows, { kind: 'extras', rowId: 'default', op: 'upsert' }]
        : unsentRows,
    driveIsBehind: unsentRows.length > 0 || extrasUnsent,
    driveClock,
    putBack: songs.putBack + performances.putBack,
  };
}
