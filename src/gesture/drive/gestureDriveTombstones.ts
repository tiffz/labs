import { createLabsTombstoneStore } from '../../shared/drive/labsPortfolioDriveTombstones';
import type { GesturePack, GesturePackFile } from '../types';

const STORAGE_KEY = 'gesture_drive_tombstones_v1';

/** Collections removed from the app, by Drive folder id. */
export const removedFolders = createLabsTombstoneStore({
  storageKey: STORAGE_KEY,
  savedAs: 'deletedDriveFolderIds',
  driveList: 'deletedDriveFolderIds',
  idKey: 'folderId',
  max: 200,
});

/** Photos removed with their collection, or put in the Drive trash, by Drive file id. */
export const removedPhotos = createLabsTombstoneStore({
  storageKey: STORAGE_KEY,
  savedAs: 'deletedDriveFileIds',
  driveList: 'deletedDriveFileIds',
  idKey: 'fileId',
  max: 2000,
});

export const GESTURE_TOMBSTONES = [removedFolders, removedPhotos];

/**
 * Someone brought these collections back. Their photos come with them, but only for a collection
 * that was gone: a photo missing from a collection still here was a duplicate, now in the Drive trash.
 */
export function restoreGesturePacks(packs: readonly GesturePack[], packFiles: readonly GesturePackFile[]): void {
  const wereGone = removedFolders.restore(packs.map((p) => p.driveFolderId));
  const packIds = new Set(packs.filter((p) => wereGone.has(p.driveFolderId)).map((p) => p.id));
  removedPhotos.restore(packFiles.filter((f) => packIds.has(f.packId)).map((f) => f.driveFileId));
}
