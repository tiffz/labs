import { driveGetFileMetadata } from '../../shared/drive/driveFetch';
import { gestureDb } from '../db/gestureDb';
import type { GesturePack } from '../types';
import { indexGesturePackFromDrive } from './gesturePackIndex';
import { parseDriveFolderIdFromInput } from './parseDriveFolderInput';
import { removedFolders } from './gestureDriveTombstones';
import { reconcileDriveFolderMerges } from './gestureReconcileDriveFolderMerges';

const FOLDER_MIME = 'application/vnd.google-apps.folder';

export type LinkPackFolderResult = {
  pack: GesturePack;
  imageCount: number;
};

export async function linkPackFolderFromInput(
  accessToken: string,
  input: string,
): Promise<LinkPackFolderResult> {
  const folderId = parseDriveFolderIdFromInput(input);
  if (!folderId) throw new Error('Paste a Google Drive folder link or folder id.');

  const meta = await driveGetFileMetadata(accessToken, folderId, 'id,name,mimeType');
  if ((meta.mimeType ?? '').toLowerCase() !== FOLDER_MIME) {
    throw new Error('That link is not a Drive folder. Choose a folder that holds your reference photos.');
  }

  removedFolders.restore([folderId]);

  const existing = await gestureDb.packs.where('driveFolderId').equals(folderId).first();
  const now = new Date().toISOString();
  const pack: GesturePack = existing
    ? { ...existing, name: meta.name?.trim() || existing.name, lastIndexedAt: now, source: existing.source ?? 'link' }
    : {
        id: crypto.randomUUID(),
        driveFolderId: folderId,
        name: meta.name?.trim() || 'Reference pack',
        linkedAt: now,
        lastIndexedAt: now,
        source: 'link',
      };

  return { pack, imageCount: await indexGesturePackFromDrive(accessToken, pack, { linking: true }) };
}

export type RefreshPackFolderResult = {
  photoCount: number;
  driveMergeMessages: string[];
  driveMergeErrors: string[];
};

export type RefreshPackFolderOptions = {
  /** 0–1 listing/index progress for the pack refresh, or null when unknown. */
  onProgress?: (fraction: number | null) => void;
};

export async function refreshPackFolder(
  accessToken: string,
  packId: string,
  options?: RefreshPackFolderOptions,
): Promise<RefreshPackFolderResult> {
  options?.onProgress?.(0.02);
  const reconcile = await reconcileDriveFolderMerges(accessToken);
  options?.onProgress?.(0.08);
  const pack = await gestureDb.packs.get(packId);
  if (!pack) {
    const absorbed = reconcile.groups.flatMap((group) =>
      group.absorbedPackIds.includes(packId)
        ? [`This collection is now part of “${group.parentName}”.`]
        : [],
    );
    if (absorbed.length > 0) {
      return {
        photoCount: 0,
        driveMergeMessages: absorbed,
        driveMergeErrors: reconcile.errors,
      };
    }
    return {
      photoCount: 0,
      driveMergeMessages: [],
      driveMergeErrors: reconcile.errors,
    };
  }
  const photoCount = await indexGesturePackFromDrive(accessToken, pack, {
    onProgress: (fraction) => {
      if (fraction == null) {
        options?.onProgress?.(null);
        return;
      }
      options?.onProgress?.(0.08 + fraction * 0.92);
    },
  });
  return {
    photoCount,
    driveMergeMessages: reconcile.messages,
    driveMergeErrors: reconcile.errors,
  };
}
