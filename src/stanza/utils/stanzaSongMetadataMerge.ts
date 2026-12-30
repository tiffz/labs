import {
  mergeFieldEdits,
  type ClockedField,
} from '../../shared/drive/fieldEditClocks';
import type { StanzaSong } from '../db/stanzaDb';
import type { StanzaSongDriveRow } from '../drive/stanzaDriveEnvelope';
import { mergeStanzaMarkers } from './stanzaMarkerMerge';
import { mergeMarkerTombstones } from './stanzaMarkerTombstones';
import { mergeStanzaStemTracks } from './stanzaStemMerge';
import {
  stanzaMarkerCount,
  stanzaSongPracticeCustomizationScore,
} from './stanzaSongCustomizationScore';

type MergeSide = StanzaSong | StanzaSongDriveRow;

/** When this device has metadata only, adopt Drive's main-recording link so hydration can run. */
export function resolveDriveSourceFileIdForMerge(
  local: Pick<StanzaSong, 'driveSourceFileId' | 'localAudioBlob'>,
  remote: Pick<StanzaSongDriveRow, 'driveSourceFileId'>,
): string | undefined {
  const localId = local.driveSourceFileId?.trim();
  const remoteId = remote.driveSourceFileId?.trim();
  // Bytes on device: keep local link, else adopt remote (dual-source uploads included).
  if (local.localAudioBlob?.size) return localId ?? remoteId;
  return remoteId ?? localId;
}

/** Prefer the newer practice-source choice when both sides set one. */
export function mergePracticeSource(
  local: Pick<StanzaSong, 'updatedAt' | 'practiceSource'>,
  remote: Pick<MergeSide, 'updatedAt' | 'practiceSource'>,
): StanzaSong['practiceSource'] {
  if (local.practiceSource && remote.practiceSource) {
    return local.updatedAt >= remote.updatedAt ? local.practiceSource : remote.practiceSource;
  }
  return local.practiceSource ?? remote.practiceSource;
}

/** Union two per-section maps; `top` wins a section both sides set. */
function mergeSectionMaps<V>(
  top: Record<string, V> | undefined,
  under: Record<string, V> | undefined,
): Record<string, V> | undefined {
  const merged = { ...under, ...top };
  return Object.keys(merged).length > 0 ? merged : undefined;
}

/**
 * Skip maps are sparse `{ [segmentId]: true }` — clearing a skip removes the key.
 * Union-merge would resurrect cleared skips from a stale remote/overlay copy.
 * Prefer the newer `updatedAt` side's map wholesale (including empty/undefined).
 */
export function mergePracticeSkippedBySegmentId(
  local: Pick<StanzaSong, 'updatedAt' | 'skippedBySegmentId'>,
  remote: Pick<MergeSide, 'updatedAt' | 'skippedBySegmentId'>,
): StanzaSong['skippedBySegmentId'] {
  if (local.updatedAt > remote.updatedAt) return normalizeSkippedMap(local.skippedBySegmentId);
  if (remote.updatedAt > local.updatedAt) return normalizeSkippedMap(remote.skippedBySegmentId);
  // Equal clocks: prefer local wholesale (including an explicit clear).
  return normalizeSkippedMap(local.skippedBySegmentId);
}

function normalizeSkippedMap(
  map: StanzaSong['skippedBySegmentId'],
): StanzaSong['skippedBySegmentId'] {
  if (!map) return undefined;
  return Object.keys(map).length > 0 ? map : undefined;
}

/** Once enabled on either side, stay enabled — stale remote `false` must not clear local practice toggles. */
export function mergePracticePlaybackToggle(
  local: boolean | undefined,
  remote: boolean | undefined,
): boolean | undefined {
  if (local === true || remote === true) return true;
  if (local === false || remote === false) return local ?? remote;
  return undefined;
}

/**
 * The ONE marker-merge policy. Exported so the practice-overlay channel resolves markers the same
 * way `progress.json` does — it used to run its own marker-count heuristic, which is the exact
 * algorithm this function was written to replace.
 */
export function mergePracticeMarkers(local: StanzaSong, remote: MergeSide): StanzaSong['markers'] {
  const lMarkers = local.markers ?? [];
  const rMarkers = remote.markers ?? [];

  /*
   * Always union, then subtract explicit deletions.
   *
   * This used to pick a whole side by marker COUNT and only union when the counts were equal —
   * "more markers means more recent work", a proxy for deletion that the union could not express.
   * It lost data both ways: a rename on the smaller side was discarded wholesale, and a delete
   * was undone by any device that still had the section. Tombstones let the union always run, so
   * concurrent edits on BOTH sides survive. See `stanzaMarkerTombstones.ts`.
   */
  const preferRemote = remote.updatedAt > local.updatedAt;
  const localScore = stanzaSongPracticeCustomizationScore(local);
  const remoteScore = stanzaSongPracticeCustomizationScore(remote);
  // A side with no practice customization is a bare row, so its default marker adds nothing. Its
  // deletions still count: a song with every section deleted looks bare too.
  const union =
    localScore > 0 && remoteScore === 0
      ? [...lMarkers]
      : remoteScore > 0 && localScore === 0
        ? [...rMarkers]
        : mergeStanzaMarkers(lMarkers, rMarkers, { preferRemote });

  const tombstones = mergeMarkerTombstones(
    local.deletedMarkerIds,
    (remote as Partial<StanzaSong>).deletedMarkerIds,
  );
  if (!tombstones) return union;
  const restored = mergeMarkerTombstones(
    local.restoredMarkerIds,
    (remote as Partial<StanzaSong>).restoredMarkerIds,
  );

  // A marker survives its tombstone when the side still carrying it was touched afterwards — a
  // genuine re-add, or an undo (both bump `updatedAt`).
  const localIds = new Set(lMarkers.map((m) => m.id).filter(Boolean) as string[]);
  const remoteIds = new Set(rMarkers.map((m) => m.id).filter(Boolean) as string[]);
  return union.filter((m) => {
    if (!m.id) return true;
    const deletedAt = tombstones[m.id];
    if (deletedAt == null) return true;
    const vouchedAt = Math.max(
      localIds.has(m.id) ? local.updatedAt : 0,
      remoteIds.has(m.id) ? remote.updatedAt : 0,
      restored?.[m.id] ?? 0,
    );
    return vouchedAt > deletedAt;
  });
}

export interface StanzaRicherMergeResult {
  song: StanzaSong;
  /** True when local markers were kept despite remote being newer or having higher updatedAt. */
  markersRecoveredFromLocal: boolean;
}

interface StanzaRicherMergeOptions {
  /** A Drive pull where the remote row is newer: take its settings where it has them. */
  remoteWins?: boolean;
}

/**
 * Settings with a clock of their own, so an edit to one is not undone by a later edit to another.
 * Drum patterns already follow the newer row, so a copy with no clock may hold the later edit.
 */
export const STANZA_CLOCKED_FIELDS: readonly ClockedField<StanzaSong>[] = [
  { field: 'metronomeSongCalibration' },
  { field: 'metronomeBySegmentId', perEntry: true },
  { field: 'drumPatternBySegmentId', perEntry: true, needsBoth: true },
];

/** Merge two copies of a song. This device's settings win unless `remoteWins`. */
export function mergeStanzaRicherSongMetadata(
  local: StanzaSong,
  remote: StanzaSongDriveRow | StanzaSong,
  opts?: StanzaRicherMergeOptions,
): StanzaSong {
  return mergeStanzaRicherSongMetadataWithReport(local, remote, opts).song;
}

export function mergeStanzaRicherSongMetadataWithReport(
  local: StanzaSong,
  remote: StanzaSongDriveRow | StanzaSong,
  opts?: StanzaRicherMergeOptions,
): StanzaRicherMergeResult {
  const remoteWouldWin = remote.updatedAt > local.updatedAt;
  const [top, under] = opts?.remoteWins ? [remote, local] : [local, remote];
  const newer = <K extends keyof StanzaSong & keyof StanzaSongDriveRow>(key: K) =>
    (top[key] ?? under[key]) as StanzaSong[K];

  const markers = mergePracticeMarkers(local, remote);
  const localMarkerCount = stanzaMarkerCount(local);
  const markersRecoveredFromLocal =
    remoteWouldWin &&
    localMarkerCount > stanzaMarkerCount(remote) &&
    markers.length >= localMarkerCount;

  const song: StanzaSong = {
    ...local,
    title: remoteWouldWin ? remote.title : local.title,
    driveSourceFileId: resolveDriveSourceFileIdForMerge(local, remote),
    practiceSource: mergePracticeSource(local, remote),
    markers,
    stats: mergeSectionMaps(local.stats, remote.stats) ?? {},
    // This device's tempo stays unless the clocks below say another device set it later.
    metronomeBySegmentId: mergeSectionMaps(local.metronomeBySegmentId, remote.metronomeBySegmentId),
    metronomeSongCalibration: local.metronomeSongCalibration ?? remote.metronomeSongCalibration,
    deletedMarkerIds: mergeMarkerTombstones(
      local.deletedMarkerIds,
      (remote as Partial<StanzaSong>).deletedMarkerIds,
    ),
    restoredMarkerIds: mergeMarkerTombstones(
      local.restoredMarkerIds,
      (remote as Partial<StanzaSong>).restoredMarkerIds,
    ),
    metronomeTimingScope: newer('metronomeTimingScope'),
    metronomeEnabled: mergePracticePlaybackToggle(local.metronomeEnabled, remote.metronomeEnabled),
    metronomeGain: newer('metronomeGain'),
    metronomeMuted: newer('metronomeMuted'),
    drumsEnabled: mergePracticePlaybackToggle(local.drumsEnabled, remote.drumsEnabled),
    drumPattern: newer('drumPattern'),
    drumPatternBySegmentId: opts?.remoteWins
      ? (remote.drumPatternBySegmentId ?? local.drumPatternBySegmentId)
      : mergeSectionMaps(local.drumPatternBySegmentId, remote.drumPatternBySegmentId),
    drumsGain: newer('drumsGain'),
    drumsMuted: newer('drumsMuted'),
    localTransposeSemitones: newer('localTransposeSemitones'),
    localOriginalKey: newer('localOriginalKey'),
    playbackRate: newer('playbackRate'),
    primaryGain: newer('primaryGain'),
    primaryMuted: newer('primaryMuted'),
    skippedBySegmentId: mergePracticeSkippedBySegmentId(local, remote),
    analysisCache: local.analysisCache ?? remote.analysisCache,
    localMediaFingerprint: local.localMediaFingerprint ?? remote.localMediaFingerprint,
    /**
     * Adopting the remote fingerprint is what stops duplicate Drive uploads. A device that
     * takes the remote `driveSourceFileId` (above) but keeps an empty fingerprint concludes via
     * `mainMediaNeedsDriveUpload` that its bytes are unsynced, re-uploads them, and trashes the
     * file the other device just wrote. Local wins when set, so a device that genuinely holds
     * newer bytes still re-uploads.
     */
    driveMainMediaBytesFingerprint:
      local.driveMainMediaBytesFingerprint ?? remote.driveMainMediaBytesFingerprint,
    /** Encore federation link (ADR 0007) — otherwise it never reaches a second device. */
    encoreSongId: local.encoreSongId ?? remote.encoreSongId,
    stems: mergeStanzaStemTracks(local.stems, remote.stems) ?? local.stems,
    updatedAt: Math.max(local.updatedAt, remote.updatedAt),
  };
  return {
    song: mergeFieldEdits(song, local, remote as Partial<StanzaSong>, STANZA_CLOCKED_FIELDS),
    markersRecoveredFromLocal,
  };
}
