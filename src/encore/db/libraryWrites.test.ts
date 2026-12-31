import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { openEncoreTab, testPerformance, testSong, type EncoreTab } from '../drive/test/encoreSyncTab';
import type { EncorePracticeExerciseRun } from '../types';

let tab: EncoreTab;

const deletedSongs = async () => Object.keys((await tab.settings()).deletedSongIds ?? {});
const deletedPerformances = async () => Object.keys((await tab.settings()).deletedPerformanceIds ?? {});
const everything = async () => {
  const { songs, performances, repertoireExtras, libraryState } = tab.encoreDb;
  return Promise.all([songs, performances, repertoireExtras, libraryState].map((table) => table.toArray()));
};
const exercise = (id: string): EncorePracticeExerciseRun => {
  const at = '2026-01-01T00:00:00.000Z';
  return { id, kind: 'characterNineQuestions', status: 'draft', startedAt: at, updatedAt: at, answers: ['An answer'] };
};

beforeAll(async () => {
  tab = await openEncoreTab();
});

beforeEach(async () => {
  await tab.forgetEverything();
  await tab.addSong(testSong('s1', 'Start'));
  await tab.addPerformance(testPerformance('s1', 'Went well'));
});

afterEach(() => vi.restoreAllMocks());

describe('a save', () => {
  it('from an editor that was open for long writes only what was typed in it', async () => {
    const from = (await tab.song('s1'))!;
    await tab.editSong('s1', { journalMarkdown: 'Notes from the phone', performanceKey: 'Eb' });

    await tab.saveLibraryRows({ songs: [{ from, to: { ...from, title: 'Better title' } }] });

    const now = await tab.song('s1');
    expect(now).toMatchObject({ title: 'Better title', journalMarkdown: 'Notes from the phone', performanceKey: 'Eb' });
    expect(await tab.questions()).toEqual([]);
  });

  it('keeps the words typed here when somebody else has changed the same field, and asks', async () => {
    const from = (await tab.performance('s1:show'))!;
    await tab.editPerformance('s1:show', { notes: 'From the phone' });

    await tab.saveLibraryRows({ performances: [{ from, to: { ...from, notes: 'Typed here' } }] });

    expect(await tab.performance('s1:show')).toMatchObject({ notes: 'Typed here' });
    expect(await tab.questions()).toMatchObject([{ here: 'Typed here', question: { path: ['notes'], others: ['From the phone'] } }]);
  });

  it('writes a performance again that somebody has deleted meanwhile, and its delete record goes', async () => {
    const from = (await tab.performance('s1:show'))!;
    await tab.deleteLibraryRows({ performanceIds: ['s1:show'] });

    await tab.saveLibraryRows({ performances: [{ from, to: { ...from, notes: 'More words' } }] });

    expect(await tab.performance('s1:show')).toMatchObject({ notes: 'More words' });
    expect(await deletedPerformances()).toEqual([]);
  });

  it('is newer than the copy it replaces, though that copy is from a clock that runs fast', async () => {
    const { songs, repertoireExtras } = tab.encoreDb;
    await songs.update('s1', { updatedAt: '2099-01-01T00:00:00.000Z' });
    await repertoireExtras.put({ ...(await tab.settings()), updatedAt: '2099-01-01T00:00:00.000Z' });

    await tab.editSong('s1', { title: 'Edited' });
    await tab.saveRepertoireSettings({}, { ownerDisplayName: 'New name' });

    expect((await tab.song('s1'))?.updatedAt).toBe('2099-01-01T00:00:00.001Z');
    expect((await tab.settings()).updatedAt).toBe('2099-01-01T00:00:00.001Z');
  });

  it('that changes nothing writes nothing', async () => {
    await tab.saveRepertoireSettings({}, { ownerDisplayName: 'Name' });
    const before = await everything();

    const writes = [
      await tab.editSong('s1', { title: 'Start' }),
      await tab.saveRepertoireSettings({}, { ownerDisplayName: 'Name', venueCatalog: [] }),
      await tab.deleteLibraryRows({ songIds: ['gone'], performanceIds: ['gone'] }),
    ];

    expect(writes.map(({ isChange }) => isChange)).toEqual([false, false, false]);
    expect(await everything()).toEqual(before);
  });

  it('writes a change and its delete record together or not at all', async () => {
    const before = await everything();
    vi.spyOn(tab.encoreDb.repertoireExtras, 'put').mockRejectedValue(new Error('The disk is full.'));

    await expect(tab.deleteLibraryRows({ songIds: ['s1'] })).rejects.toThrow('The disk is full.');

    expect(await everything()).toEqual(before);
  });
});

describe('undo', () => {
  it('of a deleted song brings its performance back; redo deletes both again', async () => {
    const { undo, redo } = await tab.deleteLibraryRows({ songIds: ['s1'] });
    expect(await tab.performance('s1:show')).toBeUndefined();
    expect([await deletedSongs(), await deletedPerformances()]).toEqual([['s1'], ['s1:show']]);

    expect(await undo()).toEqual([]);
    expect([await tab.song('s1'), await tab.performance('s1:show')]).toMatchObject([{ title: 'Start' }, { notes: 'Went well' }]);
    expect([await deletedSongs(), await deletedPerformances()]).toEqual([[], []]);

    expect(await redo()).toEqual([]);
    expect([await tab.song('s1'), await tab.performance('s1:show')]).toEqual([undefined, undefined]);
    expect([await deletedSongs(), await deletedPerformances()]).toEqual([['s1'], ['s1:show']]);
  });

  it('of an import takes back all of its 1,200 songs, and another device hears of each', async () => {
    const songs = Array.from({ length: 1_200 }, (_, i) => ({ from: null, to: testSong(`import-${i}`, `Song ${i}`) }));
    const { undo } = await tab.saveLibraryRows({ songs });

    expect(await undo()).toEqual([]);

    expect(await tab.encoreDb.songs.count()).toBe(1);
    expect(await deletedSongs()).toHaveLength(1_200);
  });

  it('of a change to 150 songs at once works, and so does a performance logged for each', async () => {
    const ids = Array.from({ length: 150 }, (_, i) => `many-${i}`);
    await tab.saveLibraryRows({ songs: ids.map((id) => ({ from: null, to: testSong(id, 'Old') })) });
    const { undo } = await tab.saveLibraryRows({
      songs: ids.map((id) => ({ from: testSong(id, 'Old'), to: testSong(id, 'New') })),
    });
    await tab.saveLibraryRows({ performances: ids.map((id) => ({ from: null, to: testPerformance(id, 'Played') })) });
    const titled = async (title: string) => (await tab.encoreDb.songs.toArray()).filter((song) => song.title === title);
    expect(await titled('New')).toHaveLength(150);

    expect(await undo()).toEqual([]);

    expect(await titled('Old')).toHaveLength(150);
  });

  it('of an added performance works though the app has put its video in a folder since', async () => {
    const { undo } = await tab.addPerformance(testPerformance('s1', 'New', { id: 'new' }));
    const added = (await tab.performance('new'))!;
    await tab.updateLibraryRows({ performances: [{ from: added, to: { ...added, videoShortcutDriveFileId: 'shortcut' } }] });

    expect(await undo()).toEqual([]);

    expect(await tab.performance('new')).toBeUndefined();
  });

  it('of an added song leaves it when somebody has written about it since, and says which', async () => {
    const { undo } = await tab.addSong(testSong('s2', 'Added'));
    await tab.editSong('s2', { journalMarkdown: 'First practice' });

    expect(await undo()).toEqual(['Added']);

    expect(await tab.song('s2')).toMatchObject({ journalMarkdown: 'First practice' });
  });

  it('of an added song leaves it when somebody has logged a performance of it since', async () => {
    const { undo } = await tab.addSong(testSong('s2', 'Added'));
    await tab.addPerformance(testPerformance('s2', 'Tonight'));

    expect(await undo()).toEqual(['Added']);

    expect(await tab.song('s2')).toBeDefined();
    expect(await tab.performance('s2:show')).toMatchObject({ notes: 'Tonight' });
  });

  it('of one change to many songs takes back all but what somebody has changed since', async () => {
    await tab.addSong(testSong('s2', 'Other'));
    const rows = await tab.encoreDb.songs.toArray();
    const { undo, redo } = await tab.saveLibraryRows({
      songs: rows.map((from) => ({ from, to: { ...from, performanceKey: 'Eb' } })),
    });
    await tab.editSong('s1', { performanceKey: 'F', journalMarkdown: 'Better in F' });

    expect(await undo()).toEqual(['Start']);
    expect(await tab.song('s1')).toMatchObject({ performanceKey: 'F', journalMarkdown: 'Better in F' });
    expect((await tab.song('s2'))?.performanceKey).toBeUndefined();

    expect(await redo()).toEqual([]);
    expect(await tab.song('s1')).toMatchObject({ performanceKey: 'F', journalMarkdown: 'Better in F' });
    expect(await tab.song('s2')).toMatchObject({ performanceKey: 'Eb' });
  });

  it('of a cleared exercise brings it back for good: no other device takes it for cleared', async () => {
    await tab.editSong('s1', { practiceExerciseRuns: [exercise('r1')] });
    const { undo } = await tab.editSong('s1', { practiceExerciseRuns: [] });
    expect((await tab.settings()).deletedExerciseRunIds).toEqual(['r1']);

    await undo();

    expect((await tab.song('s1'))?.practiceExerciseRuns).toMatchObject([{ answers: ['An answer'] }]);
    expect((await tab.settings()).deletedExerciseRunIds).toEqual([]);
  });

  it('of a setting keeps the settings that were changed since', async () => {
    const { undo } = await tab.saveRepertoireSettings({}, { ownerDisplayName: 'New name' });
    await tab.saveRepertoireSettings({}, { venueCatalog: ['The Cellar'] });

    expect(await undo()).toEqual([]);

    const { ownerDisplayName, venueCatalog } = await tab.settings();
    expect([ownerDisplayName, venueCatalog]).toEqual([undefined, ['The Cellar']]);
  });

  it('of a setting leaves it when somebody has changed the same one since, and says so', async () => {
    const { undo } = await tab.saveRepertoireSettings({}, { ownerDisplayName: 'New name' });
    await tab.saveRepertoireSettings({ ownerDisplayName: 'New name' }, { ownerDisplayName: 'Newer name' });

    expect(await undo()).toEqual(['your settings']);

    expect((await tab.settings()).ownerDisplayName).toBe('Newer name');
  });
});

describe('a job in the background', () => {
  it('keeps the note that somebody saves while it works', async () => {
    const from = (await tab.performance('s1:show'))!;
    await tab.editPerformance('s1:show', { notes: 'Saved meanwhile' });

    await tab.updateLibraryRows({ performances: [{ from, to: { ...from, videoShortcutDriveFileId: 'shortcut' } }] });

    expect(await tab.performance('s1:show')).toMatchObject({ notes: 'Saved meanwhile', videoShortcutDriveFileId: 'shortcut' });
  });

  it('does not bring back a performance that somebody deletes while it works', async () => {
    const from = (await tab.performance('s1:show'))!;
    await tab.deleteLibraryRows({ performanceIds: ['s1:show'] });

    await tab.updateLibraryRows({ performances: [{ from, to: { ...from, videoShortcutDriveFileId: 'shortcut' } }] });

    expect(await tab.performance('s1:show')).toBeUndefined();
  });
});
