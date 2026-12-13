/**
 * Writes a Lyrefly project package's text files only over the Drive version this device merged
 * (red-team #26). Every file is checked before any is written, so a refused package never lands
 * half-written; see `lyreflyPackageFileBaselines.ts` for what a recorded version is.
 */
import {
  driveCreateJsonFile,
  driveGetFileMetadata,
  driveListFiles,
  drivePatchJsonMedia,
  type DriveFileListRow,
} from '../../shared/drive/driveFetch';
import { DriveHttpError } from '../../shared/drive/driveFetchErrors';
import { escapeDriveQueryLiteral } from '../../shared/drive/escapeDriveQueryLiteral';
import { LABS_DRIVE_APP_FOLDER_LYREFLY } from '../../shared/drive/labsDrivePortfolioLayout';
import type { LabsDriveSidecarUploadOptions } from '../../shared/drive/labsPortfolioDriveBackupTypes';
import { LabsDriveRemoteChangedError, labsDriveRemoteMovedSinceBaseline } from '../../shared/drive/labsDriveWriteBaseline';
import {
  readLyreflyPackageFileBaseline,
  recordLyreflyPackageFileBaselines,
  type LyreflyPackageFileBaseline,
} from './lyreflyPackageFileBaselines';
import type { LyreflyProjectPackageFiles } from './projectPackage';

/** A package file as Drive holds it now. `etag` is known only when read by id. */
type DrivePackageFile = { id: string; modifiedTime: string | undefined; etag: string | undefined };

/** The file this device last merged, unless Drive has since lost or trashed it. */
async function readPackageFileById(accessToken: string, fileId: string): Promise<DrivePackageFile | null> {
  try {
    const meta = await driveGetFileMetadata(accessToken, fileId, 'id,modifiedTime,trashed');
    if (meta.trashed) return null;
    return { id: meta.id, modifiedTime: meta.modifiedTime, etag: meta.etag };
  } catch (e) {
    if (e instanceof DriveHttpError && e.status === 404) return null;
    throw e;
  }
}

async function findPackageFileByName(
  accessToken: string,
  folderId: string,
  fileName: string,
): Promise<DrivePackageFile | null> {
  const q = `name='${escapeDriveQueryLiteral(fileName)}' and '${folderId}' in parents and trashed=false`;
  const list = await driveListFiles(accessToken, q);
  const row = list.files?.[0] as DriveFileListRow | undefined;
  return row?.id ? { id: row.id, modifiedTime: row.modifiedTime, etag: undefined } : null;
}

/**
 * True when Drive holds a version of this file that local does not include: a different file under
 * the same name, a newer save from another device, or (unless `adoptUnrecorded`) one this device
 * has no record of merging.
 */
function packageFileMovedPastBaseline(
  baseline: LyreflyPackageFileBaseline | undefined,
  current: DrivePackageFile,
  adoptUnrecorded: boolean,
): boolean {
  if (!baseline) return !adoptUnrecorded;
  if (baseline.fileId !== current.id) return true;
  return labsDriveRemoteMovedSinceBaseline({ modifiedTime: baseline.modifiedTime }, current);
}

type PlannedPackageWrite = {
  relativePath: string;
  content: string;
  fileName: string;
  /** Where to create the file. Resolved only when Drive has no file to overwrite. */
  folderId: string | null;
  existing: DrivePackageFile | null;
};

/**
 * Locate every file of the package and refuse the whole package if any one has moved past what
 * this device merged. Checking all of them before writing any keeps a refused push from leaving
 * Drive with half of this device's package and half of another's.
 *
 * `adoptUnrecorded` lets a file with no recorded version count as merged. Devices that synced
 * before versions were recorded have none, and pulling every package they push would union Drive
 * back in, bringing back pages they deleted. The caller allows it only for a comic this device
 * already holds and has no pending pull for, after the portfolio write has confirmed progress.json
 * is the version this device merged: so every save the gallery reported is already merged.
 */
export async function planPackageTextWrites(
  accessToken: string,
  /** The package folder at these path segments, created if missing; `[]` is the package root. */
  resolveFolder: (segments: readonly string[]) => Promise<string>,
  projectId: string,
  files: LyreflyProjectPackageFiles,
  options: LabsDriveSidecarUploadOptions,
  adoptUnrecorded: boolean,
): Promise<PlannedPackageWrite[]> {
  const plan: PlannedPackageWrite[] = [];
  for (const [relativePath, content] of Object.entries(files)) {
    const segments = relativePath.split('/');
    const fileName = segments.pop();
    if (!fileName) continue;
    const baseline = readLyreflyPackageFileBaseline(projectId, relativePath);
    let existing = baseline ? await readPackageFileById(accessToken, baseline.fileId) : null;
    let folderId: string | null = null;
    if (!existing) {
      folderId = await resolveFolder(segments);
      existing = await findPackageFileByName(accessToken, folderId, fileName);
    }
    // A confirmed "replace Drive with this device" is the one write that may skip the check.
    if (existing && !options.intentionalReplace) {
      if (packageFileMovedPastBaseline(baseline, existing, adoptUnrecorded)) {
        throw new LabsDriveRemoteChangedError(LABS_DRIVE_APP_FOLDER_LYREFLY);
      }
      // An adopted file was found by listing, which carries no etag; read it by id so the write
      // still fails if another device saves in between.
      if (!existing.etag) existing = (await readPackageFileById(accessToken, existing.id)) ?? existing;
    }
    plan.push({ relativePath, content, fileName, folderId, existing });
  }
  return plan;
}

export async function writePlannedPackageTextFiles(
  accessToken: string,
  projectId: string,
  plan: readonly PlannedPackageWrite[],
): Promise<void> {
  const written: Array<{ relativePath: string; fileId: string; modifiedTime: string | undefined }> = [];
  try {
    for (const write of plan) {
      if (write.existing) {
        // If-Match pins the write to the version just checked; a 412 pulls and retries.
        const patched = await drivePatchJsonMedia(accessToken, write.existing.id, write.content, write.existing.etag);
        written.push({ relativePath: write.relativePath, fileId: write.existing.id, modifiedTime: patched.modifiedTime });
        continue;
      }
      if (!write.folderId) throw new Error(`Lyrefly package file ${write.relativePath} has no folder to be created in.`);
      const created = await driveCreateJsonFile(accessToken, write.content, write.fileName, [write.folderId]);
      written.push({ relativePath: write.relativePath, fileId: created.id, modifiedTime: created.modifiedTime });
    }
  } finally {
    // Once per package, and even after a failed write, so the files that did land are known.
    recordLyreflyPackageFileBaselines(projectId, written);
  }
}

/** Drive moved past this device: the package must be pulled and merged before it is written. */
export function isDriveMovedPastThisDevice(e: unknown): boolean {
  return e instanceof LabsDriveRemoteChangedError || (e instanceof DriveHttpError && e.status === 412);
}
