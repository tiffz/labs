// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';

import type { LabsUndoCommit } from '../../shared/undo/labsUndoStack';
import { buildMockComics } from '../db/mockDriveImport';
import { zineboxDb } from '../db/zineboxDb';
import { applyZineboxOrganizeSuggestions } from './applyZineboxOrganize';

beforeEach(async () => {
  localStorage.clear();
  await Promise.all(zineboxDb.tables.map((t) => t.clear()));
});

it('undo puts a removed duplicate back in its stack', async () => {
  const comics = buildMockComics(3);
  const [keep, twin, other] = comics.map((c) => c.id);
  const stack = { id: 's', name: 'Stack', itemIds: [keep, twin, other] };
  await zineboxDb.comics.bulkPut(comics);
  await zineboxDb.collections.put(stack);
  const commits: LabsUndoCommit[] = [];

  await applyZineboxOrganizeSuggestions({
    duplicateIdsToApply: new Set(['d']),
    stackIdsToApply: new Set(),
    duplicates: [{ id: 'd', kind: 'duplicate', label: 'Twins', comicIds: [keep, twin], keepComicId: keep, reason: '' }] as never,
    stackCandidates: [],
    comicsById: new Map(comics.map((c) => [c.id, c])),
    pushUndoCommit: (commit) => commits.push(commit),
  });
  expect((await zineboxDb.collections.get('s'))?.itemIds).toEqual([keep, other]);

  for (const commit of commits.reverse()) await commit.undo();
  expect(await zineboxDb.comics.get(twin)).toBeTruthy();
  expect((await zineboxDb.collections.get('s'))?.itemIds).toEqual(stack.itemIds);
});
