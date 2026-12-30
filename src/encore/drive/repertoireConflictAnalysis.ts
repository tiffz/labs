import type { SyncMetaRow } from '../db/encoreDb';
import type { EncorePerformance, EncoreSong } from '../types';
import { songExerciseAnswerCount } from './encoreRepertoireMerge';
import { filterTombstonedRows, type RepertoireTombstones } from './encoreRepertoireTombstones';

export type SyncConflictReason = 'local_and_remote_changed';

export interface SyncCheckResult {
  conflict: boolean;
  reason?: SyncConflictReason;
  /** Drive `repertoire_data.json` modifiedTime when the conflict was detected (RFC 3339 from Google). */
  remoteModified?: string;
  remoteEtag?: string;
  /**
   * Max `updatedAt` across songs, performances, and repertoire extras on this device.
   * When newer than {@link SyncCheckResult.lastSyncedLocalMaxUpdatedAt}, the local library has unsynced edits.
   */
  localMaxUpdatedAt?: string;
  /** Last local "clock" Encore treated as fully in sync with Drive (from sync meta). */
  lastSyncedLocalMaxUpdatedAt?: string;
  /** Last Drive `modifiedTime` Encore merged from (from sync meta). Remote is newer than this when the conflict fired. */
  lastKnownRemoteModified?: string;
}

export type ConflictRowKind = 'song' | 'performance';

/** A single row that differs between local and remote (used by the new conflict review UX). */
export interface ConflictRowSummary {
  id: string;
  kind: ConflictRowKind;
  /** Headline label (song title, or "Performance: <song> · <date>" for performances). */
  label: string;
  sublabel?: string;
  localUpdatedAt?: string;
  remoteUpdatedAt?: string;
  /** Filled exercise answers on each side (song rows only) — surfaced so a coarse pick is informed. */
  localAnswerCount?: number;
  remoteAnswerCount?: number;
}

/**
 * Row-level conflict diff between local and remote repertoire snapshots.
 *
 * - `localOnly`: rows the user edited on this device since the last successful sync, but Drive
 *   did not change for. Auto-merging keeps these (newer-wins).
 * - `remoteOnly`: rows Drive picked up since last sync that this device hasn't touched. Auto-merging
 *   accepts them.
 * - `bothEdited`: rows both sides edited since the divergence point. These need the user's call.
 */
export interface ConflictAnalysis {
  localOnly: ConflictRowSummary[];
  remoteOnly: ConflictRowSummary[];
  bothEdited: ConflictRowSummary[];
}

/** The rows to ask about whose copies are not the ones that `question` showed. An answer to it does not cover them. */
export function rowsNotYetAsked(now: ConflictAnalysis, question: ConflictAnalysis): ConflictRowSummary[] {
  const shown = new Map(question.bothEdited.map((row) => [row.id, row]));
  return now.bothEdited.filter((row) => {
    const asked = shown.get(row.id);
    return asked?.localUpdatedAt !== row.localUpdatedAt || asked?.remoteUpdatedAt !== row.remoteUpdatedAt;
  });
}

interface RowWithMeta {
  id: string;
  updatedAt: string;
}

function songSummary(
  s: EncoreSong | undefined,
  remote: EncoreSong | undefined,
): ConflictRowSummary {
  const ref = s ?? remote;
  if (!ref) throw new Error('songSummary called with no row');
  const title = ref.title?.trim() || 'Untitled song';
  const artist = ref.artist?.trim();
  return {
    id: ref.id,
    kind: 'song',
    label: title,
    sublabel: artist || undefined,
    localUpdatedAt: s?.updatedAt,
    remoteUpdatedAt: remote?.updatedAt,
    localAnswerCount: s ? songExerciseAnswerCount(s) : undefined,
    remoteAnswerCount: remote ? songExerciseAnswerCount(remote) : undefined,
  };
}

function perfSummary(
  songsById: Map<string, EncoreSong>,
  remoteSongsById: Map<string, EncoreSong>,
  p: EncorePerformance | undefined,
  remote: EncorePerformance | undefined,
): ConflictRowSummary {
  const ref = p ?? remote;
  if (!ref) throw new Error('perfSummary called with no row');
  const song = songsById.get(ref.songId) ?? remoteSongsById.get(ref.songId);
  const songTitle = song?.title?.trim() || 'Performance';
  const venue = ref.venueTag?.trim();
  return {
    id: ref.id,
    kind: 'performance',
    label: `${songTitle} · ${ref.date || ''}`.trim(),
    sublabel: venue || undefined,
    localUpdatedAt: p?.updatedAt,
    remoteUpdatedAt: remote?.updatedAt,
  };
}

function classifyRow(
  local: RowWithMeta | undefined,
  remote: RowWithMeta | undefined,
  lastSynced: string,
  lastRemote: string,
  markedHere: boolean,
): 'inSync' | 'localOnly' | 'remoteOnly' | 'bothEdited' {
  if (!local && !remote) return 'inSync';
  const localChanged = local !== undefined && (local.updatedAt > lastSynced || markedHere);
  if (local && !remote) return localChanged ? 'localOnly' : 'inSync';
  if (!local && remote) return remote.updatedAt > lastRemote ? 'remoteOnly' : 'inSync';
  // both present
  if (local!.updatedAt === remote!.updatedAt) return 'inSync';
  const remoteChanged = remote!.updatedAt > lastRemote;
  if (localChanged && remoteChanged) return 'bothEdited';
  if (localChanged) return 'localOnly';
  if (remoteChanged) return 'remoteOnly';
  return 'inSync';
}

/** Delete tombstones (per-id `deletedAt` clock) known at conflict-analysis time. */
export interface RepertoireConflictTombstones {
  deletedSongIds?: RepertoireTombstones;
  deletedPerformanceIds?: RepertoireTombstones;
}

/**
 * Compute a row-level conflict analysis between local and remote repertoire snapshots. Used by
 * the new {@link runInitialSyncIfPossible} flow: when `bothEdited.length === 0` we silently
 * auto-merge; otherwise the conflict review dialog asks the user only about the overlapping rows.
 *
 * Tombstoned rows are dropped from both sides first (clock supersede — the same
 * {@link filterTombstonedRows} the resolve/pull paths apply), so a row already deleted on either
 * device is never surfaced as a choice the merge would then silently discard (S3). A row restored
 * with a newer `updatedAt` than its tombstone survives the filter and is still surfaced.
 *
 * `markedHere` holds the rows this device changed since it last sent them, as `dirtySyncRowKey` ids. On a
 * device whose clock runs behind, an edit can look older than the last sync, and only its mark tells.
 */
export function analyzeRepertoireConflict(
  local: { songs: EncoreSong[]; performances: EncorePerformance[] },
  remote: { songs: EncoreSong[]; performances: EncorePerformance[] },
  syncMeta: Pick<SyncMetaRow, 'lastSyncedLocalMaxUpdatedAt' | 'lastRemoteModified'>,
  tombstones?: RepertoireConflictTombstones,
  markedHere: ReadonlySet<string> = new Set(),
): ConflictAnalysis {
  const lastSynced = syncMeta.lastSyncedLocalMaxUpdatedAt ?? '';
  const lastRemote = syncMeta.lastRemoteModified ?? '';

  const liveLocalSongs = filterTombstonedRows(local.songs, tombstones?.deletedSongIds);
  const liveRemoteSongs = filterTombstonedRows(remote.songs, tombstones?.deletedSongIds);
  const liveLocalPerf = filterTombstonedRows(local.performances, tombstones?.deletedPerformanceIds);
  const liveRemotePerf = filterTombstonedRows(remote.performances, tombstones?.deletedPerformanceIds);

  const localSongsById = new Map(liveLocalSongs.map((s) => [s.id, s] as const));
  const remoteSongsById = new Map(liveRemoteSongs.map((s) => [s.id, s] as const));
  const localPerfById = new Map(liveLocalPerf.map((p) => [p.id, p] as const));
  const remotePerfById = new Map(liveRemotePerf.map((p) => [p.id, p] as const));

  const localOnly: ConflictRowSummary[] = [];
  const remoteOnly: ConflictRowSummary[] = [];
  const bothEdited: ConflictRowSummary[] = [];

  const allSongIds = new Set([...localSongsById.keys(), ...remoteSongsById.keys()]);
  for (const id of allSongIds) {
    const l = localSongsById.get(id);
    const r = remoteSongsById.get(id);
    const cls = classifyRow(l, r, lastSynced, lastRemote, markedHere.has(`song:${id}`));
    if (cls === 'inSync') continue;
    const summary = songSummary(l, r);
    if (cls === 'localOnly') localOnly.push(summary);
    else if (cls === 'remoteOnly') remoteOnly.push(summary);
    else bothEdited.push(summary);
  }

  const allPerfIds = new Set([...localPerfById.keys(), ...remotePerfById.keys()]);
  for (const id of allPerfIds) {
    const l = localPerfById.get(id);
    const r = remotePerfById.get(id);
    const cls = classifyRow(l, r, lastSynced, lastRemote, markedHere.has(`performance:${id}`));
    if (cls === 'inSync') continue;
    const summary = perfSummary(localSongsById, remoteSongsById, l, r);
    if (cls === 'localOnly') localOnly.push(summary);
    else if (cls === 'remoteOnly') remoteOnly.push(summary);
    else bothEdited.push(summary);
  }

  return { localOnly, remoteOnly, bothEdited };
}
