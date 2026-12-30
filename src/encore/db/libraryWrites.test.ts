import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testPerformance, testSong } from '../drive/test/encoreSyncTab';
import { encoreDb } from './encoreDb';
import { deleteLibraryRows, saveLibraryRows, saveRepertoireSettings, updatePerformance } from './libraryWrites';

const { songs, performances, repertoireExtras, dirtySync } = encoreDb;
const everything = async () => ({
  songs: await songs.toArray(),
  performances: await performances.toArray(),
  settings: await repertoireExtras.toArray(),
  marks: await dirtySync.toArray(),
});
const markIds = async () => (await dirtySync.toArray()).map((mark) => `${mark.op} ${mark.id}`).sort();

beforeEach(async () => {
  await Promise.all([songs, performances, repertoireExtras, dirtySync].map((table) => table.clear()));
  await saveLibraryRows({ songs: [testSong('s1', 'Start')], performances: [testPerformance('s1', 'Notes')] });
  await dirtySync.clear();
});

afterEach(() => vi.restoreAllMocks());

describe('saving to the library', () => {
  it('is newer than the copy it replaces, though that copy is from a clock that runs fast', async () => {
    await songs.update('s1', { updatedAt: '2099-01-01T00:00:00.000Z' });
    await repertoireExtras.put({ id: 'default', venueCatalog: [], milestoneTemplate: [], updatedAt: '2099-01-01T00:00:00.000Z' });

    await saveLibraryRows({ songs: [testSong('s1', 'Edited')] });
    await saveRepertoireSettings({ ownerDisplayName: 'New name' });

    expect((await songs.get('s1'))?.updatedAt).toBe('2099-01-01T00:00:00.001Z');
    expect((await repertoireExtras.get('default'))?.updatedAt).toBe('2099-01-01T00:00:00.001Z');
  });

  it('leaves everything as it is when nothing changed', async () => {
    await saveRepertoireSettings({ ownerDisplayName: 'Name' });
    const before = await everything();

    await saveLibraryRows({ songs: before.songs, performances: before.performances });
    await saveRepertoireSettings({ ownerDisplayName: 'Name', venueCatalog: [] });
    await deleteLibraryRows({ songIds: ['gone'], performanceIds: ['gone'] });

    expect(await everything()).toEqual(before);
  });

  it('saves a change, its push mark and its delete record together or not at all', async () => {
    const before = await everything();
    vi.spyOn(repertoireExtras, 'put').mockRejectedValue(new Error('The disk is full.'));

    await expect(deleteLibraryRows({ songIds: ['s1'] })).rejects.toThrow('The disk is full.');

    expect(await everything()).toEqual(before);
  });
});

describe('undo', () => {
  it('of a deleted song brings its performance back, and marks both to be sent', async () => {
    const { undo, redo } = await deleteLibraryRows({ songIds: ['s1'] });
    expect(await markIds()).toEqual(['delete performance:s1:show', 'delete song:s1']);
    expect(Object.keys((await repertoireExtras.get('default'))?.deletedSongIds ?? {})).toEqual(['s1']);

    await undo();
    expect(await markIds()).toEqual(['upsert performance:s1:show', 'upsert song:s1']);
    expect((await repertoireExtras.get('default'))?.deletedSongIds).toBeUndefined();
    expect(await songs.count()).toBe(1);

    await redo();
    expect(await markIds()).toEqual(['delete performance:s1:show', 'delete song:s1']);
    expect(await performances.count()).toBe(0);
  });

  it('of an added song leaves a delete record, or another device would bring the song back', async () => {
    const { undo } = await saveLibraryRows({ songs: [testSong('s2', 'Added')] });
    await undo();

    expect(await songs.get('s2')).toBeUndefined();
    expect(Object.keys((await repertoireExtras.get('default'))?.deletedSongIds ?? {})).toEqual(['s2']);
  });

  it('of a setting keeps the other settings that were changed since', async () => {
    const { undo } = await saveRepertoireSettings({ ownerDisplayName: 'New name' });
    await saveRepertoireSettings({ venueCatalog: ['The Cellar'] });
    await undo();

    expect(await repertoireExtras.get('default')).toMatchObject({ venueCatalog: ['The Cellar'] });
    expect((await repertoireExtras.get('default'))?.ownerDisplayName).toBeUndefined();
  });
});

it('does not bring back a performance that was deleted before a late change to it', async () => {
  await deleteLibraryRows({ performanceIds: ['s1:show'] });
  await updatePerformance('s1:show', (now) => ({ ...now, notes: 'Late' }));
  expect(await performances.count()).toBe(0);

  await saveLibraryRows({ performances: [testPerformance('s1', 'New')] });
  await updatePerformance('s1:show', (now) => ({ ...now, venueTag: 'The Cellar' }));
  expect(await performances.get('s1:show')).toMatchObject({ notes: 'New', venueTag: 'The Cellar' });
});
