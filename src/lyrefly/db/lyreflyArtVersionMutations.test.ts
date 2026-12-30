// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ComicArtVersion } from '../types';
import { updateComicArtVersion } from './lyreflyArtVersionMutations';
import { lyreflyDb } from './lyreflyDb';

const version: ComicArtVersion = {
  id: 'v1',
  projectId: 'p1',
  label: 'Roughs',
  notes: 'Sent to editor',
  completedAt: '2026-01-01',
  pageRevisions: { page1: 'rev1' },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const stored = () => lyreflyDb.artVersions.get('v1');

describe('updateComicArtVersion', () => {
  beforeEach(async () => {
    await lyreflyDb.artVersions.clear();
    await lyreflyDb.artVersions.put(version);
  });

  it('keeps the notes when the version is renamed', async () => {
    await updateComicArtVersion(version, { label: ' Inks ' });
    expect(await stored()).toMatchObject({ label: 'Inks', notes: 'Sent to editor' });
  });

  it('keeps the notes when the date changes', async () => {
    await updateComicArtVersion(version, { completedAt: '2026-02-02' });
    expect(await stored()).toMatchObject({ completedAt: '2026-02-02', notes: 'Sent to editor' });
  });

  it('still clears the notes when they are emptied', async () => {
    await updateComicArtVersion(version, { notes: undefined });
    expect((await stored())?.notes).toBeUndefined();
  });

  it('keeps the first of two quick edits that start from the same copy', async () => {
    await Promise.all([
      updateComicArtVersion(version, { notes: 'New note' }),
      updateComicArtVersion(version, { label: 'Inks' }),
    ]);
    expect(await stored()).toMatchObject({ label: 'Inks', notes: 'New note' });
  });
});
