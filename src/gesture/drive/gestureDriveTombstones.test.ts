// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { removedFolders, removedPhotos } from './gestureDriveTombstones';
import { prepareGestureDriveMerge } from './prepareGestureDriveMerge';
import { buildGestureDriveEnvelope } from './gestureDriveEnvelope';

afterEach(() => {
  localStorage.clear();
});

describe('gestureDriveTombstones', () => {
  it('round-trips a folder tombstone', () => {
    removedFolders.record(['folder-a'], '2026-06-01T00:00:00.000Z');
    expect(removedFolders.goneIds()).toEqual(new Set(['folder-a']));
  });

  it('unions remote tombstones without losing local-only ones', () => {
    removedFolders.record(['folder-local'], '2026-06-01T00:00:00.000Z');
    prepareGestureDriveMerge({
      ...buildGestureDriveEnvelope({ packs: [], packFiles: [], drawHistory: [] }),
      deletedDriveFolderIds: [{ folderId: 'folder-remote', removedAt: '2026-06-02T00:00:00.000Z' }],
      deletedDriveFileIds: [{ fileId: 'file-remote', removedAt: '2026-06-02T00:00:00.000Z' }],
    });
    expect(removedFolders.goneIds()).toEqual(new Set(['folder-local', 'folder-remote']));
    expect(removedPhotos.goneIds()).toEqual(new Set(['file-remote']));
  });

  it('clears a folder tombstone when the user re-links', () => {
    removedFolders.record(['folder-a']);
    removedFolders.restore(['folder-a']);
    expect(removedFolders.goneIds()).toEqual(new Set());
  });

  it('dedupes file tombstones by id keeping newest removedAt', () => {
    removedPhotos.record(['file-a'], '2026-06-01T00:00:00.000Z');
    removedPhotos.record(['file-a'], '2026-06-03T00:00:00.000Z');
    expect(removedPhotos.list()).toEqual([
      { fileId: 'file-a', removedAt: '2026-06-03T00:00:00.000Z' },
    ]);
  });
});
