// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { gestureDb } from '../db/gestureDb';
import { applyGestureDuplicateDedup } from './gestureDuplicateDedup';
import type { GestureDuplicateGroup } from './gestureDuplicateDetection';

vi.mock('../../shared/drive/driveFetch', () => ({
  driveTrashFile: vi.fn(),
}));

vi.mock('../../shared/drive/driveAncestry', () => ({
  filterDriveFileIdsUnderAncestors: vi.fn(async (_token: string, ids: string[]) => ({
    allowed: ids,
    blocked: [] as string[],
  })),
}));

vi.mock('./gestureDriveLayout', () => ({
  ensureGestureReferencePacksLayout: vi.fn().mockResolvedValue({
    appFolderId: 'gesture-app',
    referencePacksFolderId: 'ref-packs',
  }),
  listAllGestureReferencePacksRootIds: vi.fn().mockResolvedValue(['ref-packs']),
  listGestureTrashableRootIds: vi.fn().mockResolvedValue(new Set(['ref-packs'])),
}));

import { filterDriveFileIdsUnderAncestors } from '../../shared/drive/driveAncestry';
import { driveTrashFile } from '../../shared/drive/driveFetch';

function sampleGroup(): GestureDuplicateGroup {
  return {
    packId: 'pack-1',
    packName: 'Cats',
    driveFolderId: 'pack-folder-1',
    key: 'md5:abc:100',
    canonicalFileId: 'keep-1',
    members: [],
    fileIdsToTrash: ['dup-1'],
  };
}

describe('applyGestureDuplicateDedup', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await gestureDb.packFiles.clear();
    await gestureDb.drawHistory.clear();
    (driveTrashFile as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    (filterDriveFileIdsUnderAncestors as ReturnType<typeof vi.fn>).mockImplementation(
      async (_token: string, ids: string[]) => ({
        allowed: ids,
        blocked: [] as string[],
      }),
    );
  });

  it('pins trashable ancestors strictly to Reference Packs roots (never the Gesture app folder)', async () => {
    await applyGestureDuplicateDedup('tok', [sampleGroup()]);

    expect(filterDriveFileIdsUnderAncestors).toHaveBeenCalledWith(
      'tok',
      ['dup-1'],
      new Set(['ref-packs']),
    );
    const passedRoots = (filterDriveFileIdsUnderAncestors as ReturnType<typeof vi.fn>).mock
      .calls[0]?.[2] as Set<string>;
    expect(passedRoots.has('gesture-app')).toBe(false);
    expect(driveTrashFile).toHaveBeenCalledWith('tok', 'dup-1');
  });

  it('refuses to trash files blocked by ancestry (such as app-folder backups or foreign files)', async () => {
    (filterDriveFileIdsUnderAncestors as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      allowed: [],
      blocked: ['dup-1'],
    });

    const result = await applyGestureDuplicateDedup('tok', [sampleGroup()]);

    expect(result.trashed).toBe(0);
    expect(driveTrashFile).not.toHaveBeenCalled();
  });
});
