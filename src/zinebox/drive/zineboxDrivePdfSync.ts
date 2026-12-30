import {
  driveCreateFolder,
  driveGetMediaArrayBuffer,
  driveListFiles,
  driveUploadFileResumable,
} from '../../shared/drive/driveFetch';
import { zineboxDb } from '../db/zineboxDb';
import type { ZineboxComic } from '../types';
import { ZINEBOX_DRIVE_COMICS_FOLDER } from './zineboxDriveEnvelope';
import { escapeDriveQueryLiteral } from '../../shared/drive/escapeDriveQueryLiteral';
import { formatMissingSidecarsMessage, runSidecarBatch } from '../../shared/drive/sidecarBatchTolerance';
import { verifyUploadedSidecarSize } from '../../shared/drive/verifyUploadedSidecarSize';

async function ensureComicsFolder(accessToken: string, appFolderId: string): Promise<string> {
  const q = `name='${escapeDriveQueryLiteral(ZINEBOX_DRIVE_COMICS_FOLDER)}' and mimeType='application/vnd.google-apps.folder' and '${appFolderId}' in parents and trashed=false`;
  const list = await driveListFiles(accessToken, q);
  const existingId = (list.files?.[0] as { id?: string } | undefined)?.id;
  if (existingId) return existingId;
  const created = await driveCreateFolder(accessToken, ZINEBOX_DRIVE_COMICS_FOLDER, appFolderId);
  return created.id;
}

/** Upload local PDF blobs missing a portfolio `driveBackupFileId`. */
export async function uploadZineboxPdfsForBackup(
  accessToken: string,
  appFolderId: string,
  comics: readonly ZineboxComic[],
  onProgress?: (label: string) => void,
): Promise<void> {
  const comicsFolderId = await ensureComicsFolder(accessToken, appFolderId);
  const needingUpload = comics.filter((c) => c.storageKind !== 'sample' && !c.driveBackupFileId);
  let uploaded = 0;

  for (const comic of needingUpload) {
    const row = await zineboxDb.comicFiles.get(comic.id);
    if (!row?.blob || row.blob.size <= 0) continue;
    uploaded += 1;
    onProgress?.(`Uploading PDF ${uploaded} of ${needingUpload.length}: ${comic.title}`);
    const fileName = comic.filename?.trim() || `${comic.id}.pdf`;
    const file = new File([row.blob], fileName, { type: 'application/pdf' });
    const { id } = await driveUploadFileResumable(accessToken, file, [comicsFolderId], `${comic.id}.pdf`);
    await verifyUploadedSidecarSize(accessToken, id, file.size, `PDF “${comic.title || comic.id}”`);
    await zineboxDb.comics.update(comic.id, { driveBackupFileId: id, storageKind: 'local' });
  }
}

/** Download PDFs referenced by backup metadata when missing locally. */
export async function downloadMissingZineboxPdfs(
  accessToken: string,
  comics: readonly ZineboxComic[],
  onProgress?: (label: string) => void,
): Promise<void> {
  const pending = comics.filter((c) => c.driveBackupFileId);
  let downloaded = 0;

  // One trashed PDF used to abort this loop, so every later comic in the library went unfetched.
  const outcome = await runSidecarBatch(
    pending,
    async (comic) => {
      const fileId = comic.driveBackupFileId;
      if (!fileId) return;
      const existing = await zineboxDb.comicFiles.get(comic.id);
      if (existing?.blob && existing.blob.size > 0) return;
      downloaded += 1;
      onProgress?.(`Downloading PDF ${downloaded}: ${comic.title}`);
      const bytes = await driveGetMediaArrayBuffer(accessToken, fileId);
      const blob = new Blob([bytes], { type: 'application/pdf' });
      await zineboxDb.comicFiles.put({ comicId: comic.id, blob });
      if (!comic.storageKind) {
        await zineboxDb.comics.update(comic.id, { storageKind: 'local' });
      }
    },
    { labelOf: (comic) => comic.title || comic.id },
  );

  const missing = formatMissingSidecarsMessage(outcome);
  if (missing) onProgress?.(missing);
}
