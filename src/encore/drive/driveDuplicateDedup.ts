import { filterDriveFileIdsUnderAncestors } from '../../shared/drive/driveAncestry';
import { driveTrashFile } from '../../shared/drive/driveFetch';
import { encoreDb } from '../db/encoreDb';
import { updateLibraryRows } from '../db/libraryWrites';
import type {
  EncoreMediaLink,
  EncoreMiscResource,
  EncorePerformance,
  EncorePerformanceVideo,
  EncoreSong,
  EncoreSongAttachment,
} from '../types';
import { sameJson } from '../utils/sameJson';
import { songWithSyncedLegacyDriveIds } from '../utils/songAttachments';
import { ensureEncoreDriveLayout } from './bootstrapFolders';
import {
  buildDuplicateReplacementMap,
  type DriveDuplicateGroup,
} from './driveDuplicateDetection';

function remapId(id: string | undefined, replacements: Map<string, string>): string | undefined {
  const trimmed = id?.trim();
  if (!trimmed) return undefined;
  return replacements.get(trimmed) ?? trimmed;
}

function remapAttachment(att: EncoreSongAttachment, replacements: Map<string, string>): EncoreSongAttachment {
  const prev = att.driveFileId?.trim();
  const nextDrive = prev ? (replacements.get(prev) ?? prev) : att.driveFileId;
  const shortcutRemapped =
    replacements.has(att.encoreShortcutDriveFileId?.trim() ?? '') ||
    (prev !== undefined && replacements.has(prev));
  return {
    ...att,
    driveFileId: nextDrive,
    encoreShortcutDriveFileId: shortcutRemapped
      ? undefined
      : remapId(att.encoreShortcutDriveFileId, replacements),
  };
}

function remapMediaLink(link: EncoreMediaLink, replacements: Map<string, string>): EncoreMediaLink {
  if (link.source !== 'drive') return link;
  const prev = link.driveFileId?.trim();
  const nextDrive = prev ? (replacements.get(prev) ?? prev) : link.driveFileId;
  const shortcutRemapped =
    replacements.has(link.encoreShortcutDriveFileId?.trim() ?? '') ||
    (prev !== undefined && replacements.has(prev));
  return {
    ...link,
    driveFileId: nextDrive,
    encoreShortcutDriveFileId: shortcutRemapped
      ? undefined
      : remapId(link.encoreShortcutDriveFileId, replacements),
  };
}

function remapMiscResource(resource: EncoreMiscResource, replacements: Map<string, string>): EncoreMiscResource {
  const prev = resource.driveFileId?.trim();
  const nextDrive = prev ? (replacements.get(prev) ?? prev) : resource.driveFileId;
  const shortcutRemapped =
    replacements.has(resource.encoreShortcutDriveFileId?.trim() ?? '') ||
    (prev !== undefined && replacements.has(prev));
  return {
    ...resource,
    driveFileId: nextDrive,
    encoreShortcutDriveFileId: shortcutRemapped
      ? undefined
      : remapId(resource.encoreShortcutDriveFileId, replacements),
  };
}

function applyReplacementsToSong(song: EncoreSong, replacements: Map<string, string>): EncoreSong {
  const next: EncoreSong = {
    ...song,
    sheetMusicDriveFileId: remapId(song.sheetMusicDriveFileId, replacements),
    backingTrackDriveFileId: remapId(song.backingTrackDriveFileId, replacements),
    recordingDriveFileIds: song.recordingDriveFileIds
      ?.map((id) => remapId(id, replacements))
      .filter((id): id is string => Boolean(id)),
    attachments: song.attachments?.map((a) => remapAttachment(a, replacements)),
    referenceLinks: song.referenceLinks?.map((l) => remapMediaLink(l, replacements)),
    backingLinks: song.backingLinks?.map((l) => remapMediaLink(l, replacements)),
    miscResources: song.miscResources?.map((r) => remapMiscResource(r, replacements)),
  };
  return songWithSyncedLegacyDriveIds(next);
}

function remapVideo<T extends Pick<EncorePerformanceVideo, 'videoTargetDriveFileId' | 'videoShortcutDriveFileId'>>(
  video: T,
  replacements: Map<string, string>,
): T {
  const prevTarget = video.videoTargetDriveFileId?.trim();
  const prevShortcut = video.videoShortcutDriveFileId?.trim();
  const nextTarget = prevTarget ? (replacements.get(prevTarget) ?? prevTarget) : undefined;
  const nextShortcut = prevShortcut ? (replacements.get(prevShortcut) ?? prevShortcut) : undefined;
  const shortcutRemapped =
    (prevShortcut !== undefined && replacements.has(prevShortcut)) ||
    (prevTarget !== undefined && replacements.has(prevTarget));

  return {
    ...video,
    videoTargetDriveFileId: nextTarget ?? nextShortcut,
    videoShortcutDriveFileId: shortcutRemapped ? undefined : nextShortcut,
  };
}

/** The performance repeats its main video in fields of its own. Both must point to the file that stays. */
function applyReplacementsToPerformance(
  performance: EncorePerformance,
  replacements: Map<string, string>,
): EncorePerformance {
  return {
    ...remapVideo(performance, replacements),
    videos: performance.videos?.map((video) => remapVideo(video, replacements)),
  };
}

export type ApplyDriveDuplicateDedupResult = {
  songsUpdated: number;
  performancesUpdated: number;
  trashed: number;
  trashErrors: number;
};

export async function applyEncoreDriveDuplicateDedup(
  accessToken: string,
  groups: readonly DriveDuplicateGroup[],
): Promise<ApplyDriveDuplicateDedupResult> {
  const replacements = buildDuplicateReplacementMap(groups);
  if (replacements.size === 0) {
    return { songsUpdated: 0, performancesUpdated: 0, trashed: 0, trashErrors: 0 };
  }

  const changed = <T,>(rows: T[], replace: (row: T, replacements: Map<string, string>) => T) =>
    rows.map((from) => ({ from, to: replace(from, replacements) })).filter(({ from, to }) => !sameJson(from, to));
  const songs = changed(await encoreDb.songs.toArray(), applyReplacementsToSong);
  const performances = changed(await encoreDb.performances.toArray(), applyReplacementsToPerformance);
  await updateLibraryRows({ songs, performances });

  const canonical = new Set(groups.map((g) => g.canonicalMediaFileId));
  const toTrash = new Set<string>();
  for (const group of groups) {
    for (const id of group.fileIdsToTrash) {
      if (!canonical.has(id)) toTrash.add(id);
    }
  }

  // Stewardship: only trash duplicates under Encore_App — never user override / foreign folders.
  const layout = await ensureEncoreDriveLayout(accessToken);
  const { allowed: trashableIds } = await filterDriveFileIdsUnderAncestors(
    accessToken,
    [...toTrash],
    new Set([layout.rootFolderId]),
  );

  let trashed = 0;
  let trashErrors = 0;
  for (const fileId of trashableIds) {
    try {
      await driveTrashFile(accessToken, fileId);
      trashed += 1;
    } catch {
      trashErrors += 1;
    }
  }

  return { songsUpdated: songs.length, performancesUpdated: performances.length, trashed, trashErrors };
}
