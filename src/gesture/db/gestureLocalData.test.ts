// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isGestureLocalChangePending } from './gestureChangeBus';
import { gestureDb } from './gestureDb';
import { LabsDriveLocalChangedError } from '../../shared/drive/labsDriveWriteBaseline';
import {
  applyGestureMergedPayload,
  readGestureLocalPayload,
  recordGestureDraw,
  supplementPackFilesFromLocalIndex,
} from './gestureLocalData';

describe('applyGestureMergedPayload', () => {
  beforeEach(async () => {
    await gestureDb.delete();
    await gestureDb.open();
  });

  afterEach(async () => {
    await gestureDb.packs.clear();
    await gestureDb.packFiles.clear();
    await gestureDb.drawHistory.clear();
    await gestureDb.uploadManifestFiles.clear();
    await gestureDb.uploadStagingBlobs.clear();
    await gestureDb.uploadDirectoryHandles.clear();
  });

  it('preserves local packFiles when merged payload omits the photo index', async () => {
    await gestureDb.packs.put({
      id: 'pack-1',
      driveFolderId: 'folder-1',
      name: 'Cats',
      linkedAt: '2026-01-01T00:00:00.000Z',
      lastIndexedAt: '2026-01-01T00:00:00.000Z',
    });
    await gestureDb.packFiles.put({
      driveFileId: 'photo-1',
      packId: 'pack-1',
      name: 'a.jpg',
      mimeType: 'image/jpeg',
    });

    await applyGestureMergedPayload({
      packs: [
        {
          id: 'pack-1',
          driveFolderId: 'folder-1',
          name: 'Cats',
          linkedAt: '2026-01-01T00:00:00.000Z',
          lastIndexedAt: '2026-01-02T00:00:00.000Z',
        },
      ],
      packFiles: [],
      drawHistory: [],
    });

    const files = await gestureDb.packFiles.toArray();
    expect(files).toHaveLength(1);
    expect(files[0]?.driveFileId).toBe('photo-1');
  });

  it('keeps the larger local photo index when merge payload shrinks a collection', async () => {
    const linkedAt = '2026-01-01T00:00:00.000Z';
    await gestureDb.packs.put({
      id: 'pack-1',
      driveFolderId: 'folder-1',
      name: 'Hattie in Motion',
      linkedAt,
      lastIndexedAt: '2026-01-03T00:00:00.000Z',
      source: 'link',
    });
    const localFiles = Array.from({ length: 700 }, (_, index) => ({
      driveFileId: `photo-${index}`,
      packId: 'pack-1',
      name: `photo-${index}.jpg`,
      mimeType: 'image/jpeg',
    }));
    await gestureDb.packFiles.bulkPut(localFiles);

    await applyGestureMergedPayload({
      packs: [
        {
          id: 'pack-1',
          driveFolderId: 'folder-1',
          name: 'Hattie in Motion',
          linkedAt,
          lastIndexedAt: '2026-01-02T00:00:00.000Z',
          source: 'link',
        },
      ],
      packFiles: Array.from({ length: 10 }, (_, index) => ({
        driveFileId: `remote-${index}`,
        packId: 'pack-1',
        name: `remote-${index}.jpg`,
        mimeType: 'image/jpeg',
      })),
      drawHistory: [],
    });

    expect(await gestureDb.packFiles.count()).toBe(710);
  });

  it('supplementPackFilesFromLocalIndex remaps stale pack ids by folder', () => {
    const linkedAt = '2026-01-01T00:00:00.000Z';
    const existingFiles = Array.from({ length: 700 }, (_, index) => ({
      driveFileId: `photo-${index}`,
      packId: 'old-pack-id',
      name: `photo-${index}.jpg`,
      mimeType: 'image/jpeg',
    }));
    const supplemented = supplementPackFilesFromLocalIndex({
      mergedPackFiles: [],
      mergedPacks: [
        {
          id: 'new-pack-id',
          driveFolderId: 'folder-1',
          name: 'Hattie in Motion',
          linkedAt,
          lastIndexedAt: linkedAt,
          source: 'link',
        },
      ],
      existingPackFiles: existingFiles,
      existingPacks: [
        {
          id: 'old-pack-id',
          driveFolderId: 'folder-1',
          name: 'Hattie in Motion',
          linkedAt,
          lastIndexedAt: '2026-01-03T00:00:00.000Z',
          source: 'link',
        },
      ],
    });

    expect(supplemented).toHaveLength(700);
    expect(supplemented.every((row) => row.packId === 'new-pack-id')).toBe(true);
  });

  it('drops upload manifest rows for packs removed during merge', async () => {
    await gestureDb.uploadManifestFiles.put({
      id: 'pack-ghost::a.jpg',
      packId: 'pack-ghost',
      relativePath: 'a.jpg',
      name: 'a.jpg',
      size: 100,
      lastModified: 1,
      status: 'pending',
    });

    await applyGestureMergedPayload({
      packs: [],
      packFiles: [],
      drawHistory: [],
    });

    expect(await gestureDb.uploadManifestFiles.count()).toBe(0);
  });

  it('is not a local change, so a pull does not start a push', async () => {
    await applyGestureMergedPayload({
      packs: [
        {
          id: 'pack-1',
          driveFolderId: 'folder-1',
          name: 'Cats',
          linkedAt: '2026-01-01T00:00:00.000Z',
          lastIndexedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      packFiles: [],
      drawHistory: [],
    });
    expect(await gestureDb.packs.count()).toBe(1);
    expect(isGestureLocalChangePending()).toBe(false);
  });

  it('refuses to write over a drawing saved after the merge read the library', async () => {
    const pack = {
      id: 'pack-1',
      driveFolderId: 'folder-1',
      name: 'Cats',
      linkedAt: '2026-01-01T00:00:00.000Z',
      lastIndexedAt: '2026-01-01T00:00:00.000Z',
    };
    await gestureDb.packs.put(pack);
    const basedOn = await readGestureLocalPayload();
    await recordGestureDraw({ driveFileId: 'photo-1', packId: 'pack-1', durationMs: 1000 });
    await expect(applyGestureMergedPayload(basedOn, basedOn)).rejects.toBeInstanceOf(LabsDriveLocalChangedError);
    expect(await gestureDb.drawHistory.get('photo-1')).toBeDefined();
  });

  it('counts as a new device once a merge drops drawings, so its next draw is not hidden', async () => {
    const pack = {
      id: 'pack-1',
      driveFolderId: 'folder-1',
      name: 'Cats',
      linkedAt: '2026-01-01T00:00:00.000Z',
      lastIndexedAt: '2026-01-01T00:00:00.000Z',
    };
    await gestureDb.packs.put(pack);
    const draw = () => recordGestureDraw({ driveFileId: 'photo-1', packId: 'pack-1', durationMs: 1000 });
    const drawnBy = async () => Object.keys((await gestureDb.drawHistory.get('photo-1'))?.byDevice ?? {});
    await draw();
    const before = await drawnBy();
    const { drawHistory } = await readGestureLocalPayload();
    await applyGestureMergedPayload({ packs: [pack], packFiles: [], drawHistory });
    await draw();
    expect(await drawnBy()).toEqual(before);

    await applyGestureMergedPayload({ packs: [pack], packFiles: [], drawHistory: [] });
    await draw();
    expect(await drawnBy()).toHaveLength(1);
    expect(await drawnBy()).not.toEqual(before);
  });
});
