import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { gestureDb } from '../db/gestureDb';
import {
  deleteCollectionAndDrivePhotos,
  GestureDriveTrashStewardshipError,
} from './gestureDeleteCollection';

vi.mock('../../shared/drive/driveFetch', () => ({
  driveListFiles: vi.fn(),
  driveTrashFile: vi.fn(),
}));

vi.mock('../../shared/drive/driveAncestry', () => ({
  driveFileIsUnderAnyAncestor: vi.fn(),
  filterDriveFileIdsUnderAncestors: vi.fn(async (_token: string, ids: string[]) => ({
    allowed: ids,
    blocked: [] as string[],
  })),
}));

vi.mock('./gestureDriveLayout', () => ({
  ensureGestureReferencePacksLayout: vi.fn().mockResolvedValue({
    rootFolderId: 'labs-root',
    appFolderId: 'gesture-app',
    referencePacksFolderId: 'ref-packs',
  }),
  listAllGestureReferencePacksRootIds: vi.fn().mockResolvedValue(['ref-packs']),
  listGestureTrashableRootIds: vi.fn().mockResolvedValue(new Set(['ref-packs'])),
}));

import { driveListFiles, driveTrashFile } from '../../shared/drive/driveFetch';
import {
  driveFileIsUnderAnyAncestor,
  filterDriveFileIdsUnderAncestors,
} from '../../shared/drive/driveAncestry';

describe('deleteCollectionAndDrivePhotos', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await gestureDb.packs.clear();
    await gestureDb.packFiles.clear();
    await gestureDb.drawHistory.clear();
    await gestureDb.uploadManifestFiles.clear();
    (driveFileIsUnderAnyAncestor as ReturnType<typeof vi.fn>).mockResolvedValue(true);
    (filterDriveFileIdsUnderAncestors as ReturnType<typeof vi.fn>).mockImplementation(
      async (_token: string, ids: string[]) => ({
        allowed: ids,
        blocked: [] as string[],
      }),
    );
  });

  it('reports trash progress while removing Drive photos and pins ancestors strictly to Reference Packs', async () => {
    await gestureDb.packs.add({
      id: 'pack-1',
      name: 'Cats',
      driveFolderId: 'folder-1',
      linkedAt: new Date().toISOString(),
      lastIndexedAt: new Date().toISOString(),
    });

    (driveListFiles as ReturnType<typeof vi.fn>).mockResolvedValue({
      files: [
        { id: 'photo-1', name: 'a.jpg', mimeType: 'image/jpeg' },
        { id: 'photo-2', name: 'b.jpg', mimeType: 'image/jpeg' },
      ],
    });
    (driveTrashFile as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);

    const progress: string[] = [];
    await deleteCollectionAndDrivePhotos('token', 'pack-1', (p) => {
      if (p.phase === 'trashing') progress.push(`${p.done}/${p.total}`);
    });

    expect(driveFileIsUnderAnyAncestor).toHaveBeenCalledWith(
      'token',
      'folder-1',
      new Set(['ref-packs']),
    );
    expect(filterDriveFileIdsUnderAncestors).toHaveBeenCalledWith(
      'token',
      ['photo-1', 'photo-2'],
      new Set(['ref-packs']),
    );
    expect(progress).toContain('1/2');
    expect(progress).toContain('2/2');
    expect(driveTrashFile).toHaveBeenCalledWith('token', 'photo-1');
    expect(driveTrashFile).toHaveBeenCalledWith('token', 'photo-2');
    expect(driveTrashFile).toHaveBeenCalledWith('token', 'folder-1');
    expect(await gestureDb.packs.get('pack-1')).toBeUndefined();
  });

  it('never trashes foreign descendants that fail per-file ancestry/provenance checks', async () => {
    await gestureDb.packs.add({
      id: 'pack-nested',
      name: 'Mixed',
      driveFolderId: 'folder-under-ref-packs',
      linkedAt: new Date().toISOString(),
      lastIndexedAt: new Date().toISOString(),
    });
    (driveListFiles as ReturnType<typeof vi.fn>).mockResolvedValue({
      files: [
        { id: 'owned-photo', name: 'owned.jpg', mimeType: 'image/jpeg' },
        { id: 'foreign-photo', name: 'foreign.jpg', mimeType: 'image/jpeg' },
      ],
    });
    (filterDriveFileIdsUnderAncestors as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      allowed: ['owned-photo'],
      blocked: ['foreign-photo'],
    });
    (driveTrashFile as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);

    const result = await deleteCollectionAndDrivePhotos('token', 'pack-nested');

    expect(result.drivePhotosTrashed).toBe(1);
    expect(driveTrashFile).toHaveBeenCalledWith('token', 'owned-photo');
    expect(driveTrashFile).not.toHaveBeenCalledWith('token', 'foreign-photo');
  });

  it('refuses Drive trash when the pack folder is the Reference Packs root itself', async () => {
    await gestureDb.packs.add({
      id: 'pack-root',
      name: 'Reference Packs',
      driveFolderId: 'ref-packs',
      linkedAt: new Date().toISOString(),
      lastIndexedAt: new Date().toISOString(),
    });

    await expect(deleteCollectionAndDrivePhotos('token', 'pack-root')).rejects.toBeInstanceOf(
      GestureDriveTrashStewardshipError,
    );
    expect(driveTrashFile).not.toHaveBeenCalled();
  });

  it('refuses Drive trash for folders outside Reference Packs', async () => {
    await gestureDb.packs.add({
      id: 'pack-2',
      name: 'Personal album',
      driveFolderId: 'foreign-folder',
      linkedAt: new Date().toISOString(),
      lastIndexedAt: new Date().toISOString(),
    });
    (driveFileIsUnderAnyAncestor as ReturnType<typeof vi.fn>).mockResolvedValue(false);

    await expect(deleteCollectionAndDrivePhotos('token', 'pack-2')).rejects.toBeInstanceOf(
      GestureDriveTrashStewardshipError,
    );
    expect(driveTrashFile).not.toHaveBeenCalled();
    expect(await gestureDb.packs.get('pack-2')).toBeDefined();
  });
});
