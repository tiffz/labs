import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { LabsDriveLocalChangedError } from '../../shared/drive/labsDriveWriteBaseline';
import { zineboxDb } from '../db/zineboxDb';
import type { ZineboxComic } from '../types';
import { readZineboxLocalPayload, writeZineboxLocalPayload } from './zineboxLocalData';

const comic: ZineboxComic = {
  id: 'c1',
  title: 'Comic',
  source: 'local',
  fileId: 'c1',
  coverThumbnailBase64: '',
  readStatus: 'unread',
  progressPercentage: 0,
};

beforeEach(async () => {
  await zineboxDb.comics.clear();
  await zineboxDb.comics.put(comic);
});

it('writes a merge back when the library is still what the merge read', async () => {
  const basedOn = await readZineboxLocalPayload();
  await writeZineboxLocalPayload({ ...basedOn, comics: [{ ...comic, title: 'From Drive' }] }, basedOn);
  expect((await zineboxDb.comics.get('c1'))?.title).toBe('From Drive');
});

it('refuses to write over a page turned or a comic added after the merge read the library', async () => {
  const basedOn = await readZineboxLocalPayload();
  await zineboxDb.comics.update('c1', { progressPercentage: 40 });
  await zineboxDb.comics.put({ ...comic, id: 'c2' });
  await expect(writeZineboxLocalPayload(basedOn, basedOn)).rejects.toBeInstanceOf(LabsDriveLocalChangedError);
  expect((await zineboxDb.comics.get('c1'))?.progressPercentage).toBe(40);
  expect(await zineboxDb.comics.get('c2')).toBeDefined();
});
