import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { encoreDb, getLibraryState } from '../db/encoreDb';
import { clearDeletedOriginalIds, recordDeletedOriginalIds } from './encoreRepertoireTombstones';

it('a deleted original has a record until undo, and each change of the records is sent', async () => {
  const recorded = async () => Object.keys((await encoreDb.repertoireExtras.get('default'))?.deletedOriginalIds ?? {});
  const { edits } = await getLibraryState();

  await recordDeletedOriginalIds(['o1', 'o2']);
  expect(await recorded()).toEqual(['o1', 'o2']);
  await clearDeletedOriginalIds(['o1']);
  expect(await recorded()).toEqual(['o2']);

  expect((await getLibraryState()).edits).toBe(edits + 2);
});
