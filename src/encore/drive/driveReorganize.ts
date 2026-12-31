import { encoreDb } from '../db/encoreDb';
import { saveRepertoireSettings } from '../db/libraryWrites';
import { ensureEncoreDriveLayout } from './bootstrapFolders';
import { applyEncoreDriveDuplicateDedup, type ApplyDriveDuplicateDedupResult } from './driveDuplicateDedup';
import { scanEncoreDriveDuplicateUploads, type DriveDuplicateGroup } from './driveDuplicateDetection';
import { mergeEncoreDriveContentIndex } from './encoreDriveContentIndex';
import { reorganizeAllPerformanceVideos } from './performanceShortcut';
import { reorganizeAllSongAttachments } from './songAttachmentOrganize';

export type DriveReorganizeDedupSummary = ApplyDriveDuplicateDedupResult & {
  duplicateGroups: number;
};

export type ReorganizeDriveUploadsResult = {
  performanceVideos: {
    renamed: number;
    skipped: number;
    errors: number;
    shortcutsCreated: number;
  };
  attachments: {
    renamed: number;
    moved: number;
    skipped: number;
    errors: number;
    shortcutsCreated: number;
  };
  /** Present when duplicate uploads were merged before reorganize; null when none were found. */
  dedup: DriveReorganizeDedupSummary | null;
  /** Duplicate sets from the pre-organize scan (for review UI). */
  duplicateGroupsForReview: DriveDuplicateGroup[];
};

/**
 * One-shot Drive tidy: merge duplicate uploads (same content hash), then performance video
 * names/shortcuts, plus song attachments moved into Encore folders and renamed.
 */
export async function reorganizeAllDriveUploads(accessToken: string): Promise<ReorganizeDriveUploadsResult> {
  const scan = await scanEncoreDriveDuplicateUploads(accessToken);
  let dedup: DriveReorganizeDedupSummary | null = null;
  if (scan.groups.length > 0) {
    const applied = await applyEncoreDriveDuplicateDedup(accessToken, scan.groups);
    dedup = { ...applied, duplicateGroups: scan.groups.length };
  }

  const driveContentIndex = (await encoreDb.repertoireExtras.get('default'))?.driveContentIndex;
  await saveRepertoireSettings(
    { driveContentIndex },
    { driveContentIndex: mergeEncoreDriveContentIndex(driveContentIndex, scan.contentIndex) },
  );

  await ensureEncoreDriveLayout(accessToken);
  const overrides = (await encoreDb.repertoireExtras.get('default'))?.driveUploadFolderOverrides;
  const [performanceVideos, attachments] = await Promise.all([
    reorganizeAllPerformanceVideos(accessToken, overrides),
    reorganizeAllSongAttachments(accessToken, overrides),
  ]);
  return { performanceVideos, attachments, dedup, duplicateGroupsForReview: scan.groups };
}
