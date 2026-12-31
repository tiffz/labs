// @vitest-environment jsdom
/** Remove a collection from the app, link its folder again, sync: the photos must stay. */
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../shared/drive/driveFetch', () => ({
  driveGetFileMetadata: vi.fn(async () => ({
    id: 'folder-aaaaaaaaaaaaaaaaaaaa',
    name: 'Hands',
    mimeType: 'application/vnd.google-apps.folder',
  })),
}));
vi.mock('./gesturePackFolderListing', () => ({
  listImagesInGesturePackFolderRecursive: vi.fn(async () =>
    ['a', 'b'].map((id) => ({ id, name: `${id}.jpg`, mimeType: 'image/jpeg' })),
  ),
}));
vi.mock('./reconcileStaleGestureUploadPacks', () => ({ reconcileStaleGestureUploadPacks: vi.fn(async () => {}) }));

import { gestureDb } from '../db/gestureDb';
import { applyGestureMergedPayload, readGestureLocalPayload } from '../db/gestureLocalData';
import type { GesturePack, GestureSyncPayload } from '../types';
import { deleteCollectionFromApp } from './gestureDeleteCollection';
import { linkUnlinkedReferencePackFolders } from './gestureDiscoverUnlinkedPacks';
import { removedPhotos } from './gestureDriveTombstones';
import { indexGesturePackFromDrive } from './gesturePackIndex';
import { gesturePortfolioDriveBackupConfig as backup } from './gesturePortfolioDriveBackupConfig';
import { linkPackFolderFromInput } from './linkPackFolder';

const FOLDER = 'folder-aaaaaaaaaaaaaaaaaaaa';

async function pull(saved: string): Promise<void> {
  const remoteEnvelope = backup.parseEnvelope(saved);
  const { payload } = backup.mergePayload(await readGestureLocalPayload(), backup.envelopeToPayload(remoteEnvelope), {
    remoteEnvelope,
  });
  await applyGestureMergedPayload(payload);
}
const save = async () => backup.serializeEnvelope(backup.buildEnvelope(await readGestureLocalPayload()));
const photoIds = async () => (await gestureDb.packFiles.toArray()).map((f) => f.driveFileId).sort();

beforeEach(async () => {
  localStorage.clear();
  await Promise.all(gestureDb.tables.map((t) => t.clear()));
});

describe('a collection linked again after "App only"', () => {
  it.each([
    { how: 'by its link', link: () => linkPackFolderFromInput('token', FOLDER) },
    {
      how: 'from the folders found on Drive',
      link: () => linkUnlinkedReferencePackFolders('token', [{ driveFolderId: FOLDER, name: 'Hands' }]),
    },
  ])('keeps its photos after a sync and a refresh, linked $how', async ({ link }) => {
    const { pack } = await linkPackFolderFromInput('token', FOLDER);
    await deleteCollectionFromApp(pack.id);
    const saved = await save();

    await link();
    expect(await photoIds()).toEqual(['a', 'b']);
    await pull(saved);
    expect(await photoIds()).toEqual(['a', 'b']);
    const [again] = await gestureDb.packs.toArray();
    expect(await indexGesturePackFromDrive('token', again)).toBe(2);
  });

  it('keeps a duplicate in the Drive trash out when a snapshot comes back', async () => {
    const { pack } = await linkPackFolderFromInput('token', FOLDER);
    const snapshot = backup.parseEnvelope(await save());
    await gestureDb.packFiles.delete('b');
    removedPhotos.record(['b']);
    const restore = async (): Promise<GestureSyncPayload> =>
      backup.mergePayload(await readGestureLocalPayload(), backup.envelopeToPayload(snapshot), {
        remoteEnvelope: snapshot,
        restoring: true,
      }).payload;

    expect((await restore()).packFiles.map((f) => f.driveFileId)).toEqual(['a']);
    await deleteCollectionFromApp(pack.id);
    const back = await restore();
    expect(back.packs.map((p: GesturePack) => p.driveFolderId)).toEqual([FOLDER]);
    expect(back.packFiles.map((f) => f.driveFileId)).toContain('a');
  });
});
