/**
 * Stanza practice overlay Drive sync — Phase 1 dual-read / dual-write (ADR 0007 Option B).
 * Reads and writes `Encore_App/stanza_practice_overlay.json` alongside legacy Stanza `progress.json`.
 */

import type { StanzaSong } from '../db/stanzaDb';
import type { StanzaSongDriveRow } from './stanzaDriveEnvelope';
import { mergeFieldEdits } from '../../shared/drive/fieldEditClocks';
import {
  mergePracticeMarkers,
  mergePracticePlaybackToggle,
  mergePracticeSkippedBySegmentId,
  STANZA_CLOCKED_FIELDS,
} from '../utils/stanzaSongMetadataMerge';
import {
  driveCreateJsonFile,
  driveGetMedia,
  driveListFiles,
  drivePatchJsonMedia,
} from '../../shared/drive/driveFetch';
import { escapeDriveQueryLiteral } from '../../shared/drive/escapeDriveQueryLiteral';
import {
  emptyStanzaPracticeOverlayV1,
  isStanzaPracticeOverlayV1,
  STANZA_PRACTICE_OVERLAY_FILE_NAME,
  type StanzaPracticeOverlayEntry,
  type StanzaPracticeOverlayKey,
  type StanzaPracticeOverlayV1,
} from './stanzaPracticeOverlay';

function qJsonInEncoreRoot(name: string, encoreRootId: string): string {
  return `name='${escapeDriveQueryLiteral(name)}' and mimeType='application/json' and '${encoreRootId}' in parents and trashed=false`;
}

/** Must match Encore `ENCORE_ROOT_FOLDER` — duplicated to respect import boundaries. */
const ENCORE_APP_FOLDER_NAME = 'Encore_App';

function qEncoreRootFolder(): string {
  return `name='${escapeDriveQueryLiteral(ENCORE_APP_FOLDER_NAME)}' and mimeType='application/vnd.google-apps.folder' and 'root' in parents and trashed=false`;
}

export async function resolveEncoreAppFolderId(accessToken: string): Promise<string | null> {
  const list = await driveListFiles(accessToken, qEncoreRootFolder());
  return (list.files?.[0] as { id?: string } | undefined)?.id ?? null;
}

export async function readStanzaPracticeOverlayFromDrive(
  accessToken: string,
  encoreRootId: string,
): Promise<StanzaPracticeOverlayV1 | null> {
  const list = await driveListFiles(accessToken, qJsonInEncoreRoot(STANZA_PRACTICE_OVERLAY_FILE_NAME, encoreRootId));
  const fileId = (list.files?.[0] as { id?: string } | undefined)?.id;
  if (!fileId) return null;
  try {
    const raw = await driveGetMedia(accessToken, fileId);
    const parsed = JSON.parse(raw) as unknown;
    return isStanzaPracticeOverlayV1(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function overlayKeyForStanzaSong(row: StanzaSong): StanzaPracticeOverlayKey {
  if (row.encoreSongId) return row.encoreSongId;
  if (row.driveSourceFileId) return `drive:${row.driveSourceFileId}`;
  if (row.ytId) return `yt:${row.ytId}`;
  return row.id;
}

const OVERLAY_FIELDS: (keyof StanzaPracticeOverlayEntry)[] = [
  'markers',
  'stats',
  'primaryGain',
  'primaryMuted',
  'metronomeBySegmentId',
  'metronomeSongCalibration',
  'metronomeTimingScope',
  'metronomeEnabled',
  'metronomeGain',
  'metronomeMuted',
  'drumsEnabled',
  'drumPattern',
  'drumPatternBySegmentId',
  'drumsGain',
  'drumsMuted',
  'localTransposeSemitones',
  'localOriginalKey',
  'skippedBySegmentId',
  'deletedMarkerIds',
  'fieldEditedAt',
  // NOT 'stems'. A stem carries a live `Blob`, and `JSON.stringify` turns a Blob into `{}`. The
  // merge then wrote that back onto the row, and the corruption is unrecoverable by the app:
  // `stanzaSongStemsNeedHydration` tests `!localBlob || localBlob.size === 0`, and `{}` is truthy
  // with `size === undefined`, so the bytes are never re-downloaded — while
  // `URL.createObjectURL({})` throws during render. Stem BYTES sync through
  // `stanzaDriveStemSync` (`stem_audio/`); the overlay carries practice metadata only.
  'updatedAt',
];

function entryFromSong(row: StanzaSong): StanzaPracticeOverlayEntry {
  const entry: StanzaPracticeOverlayEntry = {
    updatedAt: row.updatedAt,
    markers: row.markers,
    stats: row.stats,
  };
  for (const key of OVERLAY_FIELDS) {
    if (key === 'updatedAt') continue;
    // Always persist skip map (including empty) so clearing a skip survives Drive round-trip.
    // Absent keys on older overlays are ignored on merge (see mergeStanzaPracticeOverlayIntoRows).
    if (key === 'skippedBySegmentId') {
      entry.skippedBySegmentId =
        row.skippedBySegmentId && Object.keys(row.skippedBySegmentId).length > 0
          ? row.skippedBySegmentId
          : {};
      continue;
    }
    const value = row[key as keyof StanzaSong];
    if (value !== undefined) {
      (entry as Record<string, unknown>)[key] = value;
    }
  }
  if (row.encoreSongId) entry.encoreSongId = row.encoreSongId;
  if (row.driveSourceFileId) entry.driveSourceFileId = row.driveSourceFileId;
  if (row.ytId != null) entry.ytId = row.ytId;
  return entry;
}

export function buildStanzaPracticeOverlayFromRows(rows: StanzaSong[]): StanzaPracticeOverlayV1 {
  const overlay = emptyStanzaPracticeOverlayV1();
  overlay.exportedAt = new Date().toISOString();
  for (const row of rows) {
    overlay.entries[overlayKeyForStanzaSong(row)] = entryFromSong(row);
  }
  return overlay;
}

/** Marker-safe merge: overlay wins when it has equal or more markers per segment. */
export function mergeStanzaPracticeOverlayIntoRows(
  rows: StanzaSong[],
  overlay: StanzaPracticeOverlayV1,
): StanzaSong[] {
  const byKey = new Map<string, StanzaPracticeOverlayEntry>();
  for (const [key, entry] of Object.entries(overlay.entries)) {
    byKey.set(key, entry);
  }
  return rows.map((row) => {
    const entry = byKey.get(overlayKeyForStanzaSong(row));
    if (!entry) return row;
    const merged: StanzaSong = { ...row };

    /*
     * Markers resolve through the SAME policy as `progress.json`, never by marker count.
     *
     * This channel used to keep the heuristic that `mergePracticeMarkers` was written to replace:
     * "if the overlay has fewer markers, ignore it", then assign `markers` wholesale. That lost
     * data both ways — a rename on the smaller side was discarded, and a delete was undone by any
     * device that still listed the section. Since `useStanzaDriveBackup` applies the overlay AFTER
     * the fixed merge on the same rows, the overlay could quietly overwrite the correct result.
     *
     * Proven before fixing: a locally deleted marker with a recorded tombstone came back as soon
     * as an overlay entry still listed it.
     */
    merged.markers = mergePracticeMarkers(row, entry as unknown as StanzaSongDriveRow);
    const overlayIsNewer = entry.updatedAt >= row.updatedAt;
    for (const key of OVERLAY_FIELDS) {
      // markers are resolved above by the shared policy.
      if (key === 'markers' || key === 'fieldEditedAt') continue;
      if (key === 'updatedAt') {
        if (entry.updatedAt >= row.updatedAt) merged.updatedAt = entry.updatedAt;
        continue;
      }
      if (key === 'drumsEnabled' || key === 'metronomeEnabled') {
        const overlayValue = entry[key];
        const localValue = row[key];
        const mergedToggle = mergePracticePlaybackToggle(localValue, overlayValue);
        if (mergedToggle !== undefined) {
          (merged as unknown as Record<string, unknown>)[key] = mergedToggle;
        }
        continue;
      }
      // Skip clears remove keys — never blindly copy a stale overlay map over a newer local clear.
      if (key === 'skippedBySegmentId') {
        if (!Object.prototype.hasOwnProperty.call(entry, 'skippedBySegmentId')) {
          continue;
        }
        const nextSkip = mergePracticeSkippedBySegmentId(row, {
          updatedAt: entry.updatedAt,
          skippedBySegmentId:
            entry.skippedBySegmentId && Object.keys(entry.skippedBySegmentId).length > 0
              ? entry.skippedBySegmentId
              : undefined,
        });
        if (nextSkip) merged.skippedBySegmentId = nextSkip;
        else delete merged.skippedBySegmentId;
        continue;
      }
      // Every remaining field is last-write-wins, so a STALE overlay must not clobber newer local
      // work. Without this an older entry silently reverted the drum pattern, transpose, original
      // key and mix gains — with `updatedAt` left at the local value, so nothing downstream noticed.
      // The fields above keep their own policies precisely because LWW is wrong for them.
      if (!overlayIsNewer) continue;
      const value = entry[key as keyof StanzaPracticeOverlayEntry];
      if (value !== undefined) {
        (merged as unknown as Record<string, unknown>)[key as string] = value;
      }
    }
    // The loop above takes whole maps from the newer copy. A field with its own clock knows better.
    return mergeFieldEdits(merged, row, entry as Partial<StanzaSong>, STANZA_CLOCKED_FIELDS);
  });
}

export async function writeStanzaPracticeOverlayToDrive(
  accessToken: string,
  encoreRootId: string,
  overlay: StanzaPracticeOverlayV1,
): Promise<void> {
  const body = JSON.stringify(overlay);
  const list = await driveListFiles(accessToken, qJsonInEncoreRoot(STANZA_PRACTICE_OVERLAY_FILE_NAME, encoreRootId));
  const existingId = (list.files?.[0] as { id?: string } | undefined)?.id;
  if (existingId) {
    await drivePatchJsonMedia(accessToken, existingId, body, undefined);
    return;
  }
  await driveCreateJsonFile(accessToken, body, STANZA_PRACTICE_OVERLAY_FILE_NAME, [encoreRootId]);
}
