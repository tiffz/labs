import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LabsUndoCommit } from '../../shared/undo/labsUndoStack';
import { newSong } from '../components/song/songPageHelpers';
import { openEncoreTab, testSong, type EncoreTab } from '../drive/test/encoreSyncTab';
import { appendMiscResource, createResourceFromUrl } from '../repertoire/encoreResourceLinks';
import { ensureSongHasDerivedMediaLinks } from '../repertoire/songMediaLinks';
import type { EncoreSong } from '../types';
import { addSongAttachment, effectiveSongAttachments, removeSongAttachment } from '../utils/songAttachments';
import { openSongDraft, type SongDraftOptions } from './songDraft';

/** An editor on a song, with the real library. What another device saves is written past the editor. */
let tab: EncoreTab;
let undoSteps: LabsUndoCommit[];
const saveSong = vi.fn<SongDraftOptions['saveSong']>(async (from, to, options) => {
  const { isChange, songs, undo, redo } = await tab.saveLibraryRows({ songs: [{ from, to }] });
  if (isChange) options?.takeUndo?.({ undo: async () => void (await undo()), redo: async () => void (await redo()) });
  return songs[0]!;
});

const AUTOSAVE: Partial<SongDraftOptions> = { autosaveMs: 550 };
const openNew = (song: EncoreSong, options = AUTOSAVE) => {
  const draft = openSongDraft(song, { saveSong, pushUndo: (step) => undoSteps.push(step), ...options });
  draft.open();
  return draft;
};
const open = async (options = AUTOSAVE) => openNew((await tab.song('s1'))!, options);
type Draft = ReturnType<typeof openNew>;

const type = (draft: Draft, change: Partial<EncoreSong>) => draft.set((now) => now && { ...now, ...change });
/** Let the pause before a save pass, and the save end. Then the editor hears of the song as it is now. */
async function aWhile(draft?: Draft): Promise<void> {
  await vi.advanceTimersByTimeAsync(1_000);
  await Promise.all(saveSong.mock.results.map((result) => result.value));
  const stored = await tab.song(draft?.id ?? 's1');
  if (stored) draft?.follow(stored);
}

beforeAll(async () => {
  tab = await openEncoreTab();
});

beforeEach(async () => {
  await tab.forgetEverything();
  await tab.addSong(testSong('s1', 'Start', { spotifyTrackId: 'track' }));
  saveSong.mockClear();
  undoSteps = [];
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => vi.useRealTimers());

describe('a song that is open while another device changes it', () => {
  it('shows the change, and is not saved when nobody types', async () => {
    const draft = await open();
    await tab.editSong('s1', { title: 'From the phone', journalMarkdown: 'Notes from the phone' });
    await aWhile(draft);
    expect(draft.now().draft).toMatchObject({ title: 'From the phone', journalMarkdown: 'Notes from the phone' });

    draft.close();
    await aWhile();
    expect(saveSong).not.toHaveBeenCalled();
  });

  it('keeps what the person types in one field, and shows the change in the others', async () => {
    const draft = await open();
    type(draft, { title: 'Typed here' });
    await tab.editSong('s1', { journalMarkdown: 'Notes from the phone' });
    draft.follow((await tab.song('s1'))!);
    expect(draft.now().draft).toMatchObject({ title: 'Typed here', journalMarkdown: 'Notes from the phone' });

    await aWhile(draft);
    expect(await tab.song('s1')).toMatchObject({ title: 'Typed here', journalMarkdown: 'Notes from the phone' });
    expect(await tab.questions()).toEqual([]);
  });

  it('keeps the words typed here, and asks, when the change is in the same field', async () => {
    const draft = await open();
    type(draft, { title: 'Typed here' });
    await tab.editSong('s1', { title: 'From the phone' });
    draft.follow((await tab.song('s1'))!);
    await aWhile(draft);

    expect(await tab.song('s1')).toMatchObject({ title: 'Typed here' });
    expect(await tab.questions()).toMatchObject([{ here: 'Typed here', question: { others: ['From the phone'] } }]);
  });
});

describe('what a person types', () => {
  it('is saved after a pause, however often, and is one undo step', async () => {
    const draft = await open();
    for (const title of ['One', 'One two', 'One two three']) {
      type(draft, { title });
      await aWhile(draft);
      expect(await tab.song('s1')).toMatchObject({ title });
    }
    draft.close();
    await aWhile();

    expect(undoSteps).toHaveLength(1);
    await undoSteps[0]!.undo();
    expect(await tab.song('s1')).toMatchObject({ title: 'Start' });
  });

  it.each(['stays', 'leaves the page'])('is saved a little later when the device could not store it, and she %s', async (what) => {
    const draft = await open();
    saveSong.mockRejectedValueOnce(new Error('No room'));
    type(draft, { title: 'Last words' });
    if (what === 'leaves the page') draft.close();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await tab.song('s1')).toMatchObject({ title: 'Start' });
    expect(draft.now().draft).toMatchObject({ title: 'Last words' });

    await vi.advanceTimersByTimeAsync(5_000);
    await saveSong.mock.results[1]?.value;
    expect(await tab.song('s1')).toMatchObject({ title: 'Last words' });
  });

  it('is saved when the person leaves the page at once', async () => {
    const draft = await open();
    type(draft, { title: 'Last words' });
    draft.close();
    await aWhile();

    expect(await tab.song('s1')).toMatchObject({ title: 'Last words' });
  });

  it.each<[string, Partial<EncoreSong>]>([
    ['"Instrumental"', { instrumental: true }],
    ['the lyrics', { lyricsSourceGenius: 'A line' }],
    ['a resource', { miscResources: appendMiscResource(newSong(), createResourceFromUrl('https://example.com', 'A video')!).miscResources }],
  ])('is saved when only %s changed', async (_what, change) => {
    const draft = await open();
    type(draft, change);
    await aWhile(draft);

    expect(await tab.song('s1')).toMatchObject(change);
  });

  it('saves nothing when it is a space behind the title', async () => {
    const draft = await open();
    type(draft, { title: 'Start ' });
    draft.close();
    await aWhile();

    expect(saveSong).not.toHaveBeenCalled();
  });

  it('waits for "Save notes" when it is notes, and is dropped with the page', async () => {
    const draft = await open({ ...AUTOSAVE, notesWait: true });
    type(draft, { journalMarkdown: 'First thoughts' });
    await aWhile(draft);
    expect(saveSong).not.toHaveBeenCalled();
    await draft.save();
    expect(await tab.song('s1')).toMatchObject({ journalMarkdown: 'First thoughts' });

    type(draft, { journalMarkdown: 'Second thoughts', title: 'New title' });
    draft.close();
    await aWhile();
    expect(await tab.song('s1')).toMatchObject({ journalMarkdown: 'First thoughts', title: 'New title' });
  });

  it('is dropped when the person cancels a dialog with a "Save" button', async () => {
    const draft = await open({});
    type(draft, { title: 'Never mind' });
    await aWhile(draft);
    draft.close();
    await aWhile();

    expect(saveSong).not.toHaveBeenCalled();
  });
});

describe('what the app does by itself', () => {
  it('works out links without a save, and adds them to the first change', async () => {
    const draft = await open({ ...AUTOSAVE, prepare: ensureSongHasDerivedMediaLinks });
    expect(draft.now().draft.referenceLinks).toMatchObject([{ spotifyTrackId: 'track' }]);
    await aWhile(draft);
    expect(saveSong).not.toHaveBeenCalled();

    type(draft, { title: 'Changed' });
    draft.close();
    await aWhile();
    expect(await tab.song('s1')).toMatchObject({ title: 'Changed', referenceLinks: draft.now().draft.referenceLinks });
  });

  it('gives a link that it works out the same id on every device', () => {
    const song = testSong('s1', 'Start', { spotifyTrackId: 'track' });
    const [here, there] = [song, { ...song }].map((row) => ensureSongHasDerivedMediaLinks(row).referenceLinks);
    expect(here).toEqual(there);
  });

  it('brings an upload to its song, though the person has left the page', async () => {
    const draft = await open();
    draft.close();
    await aWhile();
    type(draft, { attachments: [{ kind: 'chart', driveFileId: 'chart' }] });
    await aWhile();

    expect(await tab.song('s1')).toMatchObject({ attachments: [{ driveFileId: 'chart' }] });
  });

  it('does not bring a deleted song back with words that were not saved yet', async () => {
    const draft = await open();
    type(draft, { title: 'Too late' });
    await draft.discard();
    await tab.deleteLibraryRows({ songIds: ['s1'] });
    draft.close();
    await aWhile();

    expect(await tab.song('s1')).toBeUndefined();
  });
});

describe('removing something', () => {
  const link = { id: 'link', source: 'youtube' as const, youtubeVideoId: 'video' };

  it('is saved at once and is an undo step of its own, after the words typed before', async () => {
    await tab.editSong('s1', { referenceLinks: [link] });
    const draft = await open();
    type(draft, { title: 'Typed' });
    await aWhile(draft);
    draft.change((song) => ({ ...song, referenceLinks: [] }));
    await Promise.all(saveSong.mock.results.map((result) => result.value));
    await vi.waitFor(async () => expect(undoSteps).toHaveLength(2));

    await undoSteps[1]!.undo();
    expect(await tab.song('s1')).toMatchObject({ title: 'Typed', referenceLinks: [link] });
    await undoSteps[0]!.undo();
    expect(await tab.song('s1')).toMatchObject({ title: 'Start', referenceLinks: [link] });
  });

  it('can be undone in a dialog before it is saved, and leaves alone what was typed since', async () => {
    await tab.editSong('s1', { referenceLinks: [link] });
    const draft = await open({});
    draft.change((song) => ({ ...song, referenceLinks: [] }));
    type(draft, { title: 'Typed after it' });

    await undoSteps[0]!.undo();
    expect(draft.now().draft).toMatchObject({ title: 'Typed after it', referenceLinks: [link] });
    await undoSteps[0]!.redo();
    expect(draft.now().draft).toMatchObject({ title: 'Typed after it', referenceLinks: [] });
    expect(saveSong).not.toHaveBeenCalled();
  });

  it.each([
    ['last chart', addSongAttachment(newSong(), { kind: 'chart', driveFileId: 'chart' })],
    ['chart that Encore stored before songs had a list of files', { sheetMusicDriveFileId: 'chart' }],
  ])('works for the %s too', async (_which, chart: Partial<EncoreSong>) => {
    const { attachments, sheetMusicDriveFileId } = chart;
    await tab.editSong('s1', { attachments, sheetMusicDriveFileId });
    const draft = await open();
    expect(effectiveSongAttachments(draft.now().draft!)).toHaveLength(1);
    draft.change((song) => removeSongAttachment(song, 'chart', 'chart'));
    await aWhile(draft);

    expect(effectiveSongAttachments((await tab.song('s1'))!)).toEqual([]);
  });
});

describe('a new song', () => {
  const songsHere = async () => (await tab.encoreDb.songs.toArray()).filter((song) => song.id !== 's1');

  it('is saved once it has a title, with the notes typed before', async () => {
    const onAdded = vi.fn();
    const draft = openNew(newSong(), { ...AUTOSAVE, isNew: true, notesWait: true, onAdded });
    type(draft, { journalMarkdown: 'Heard it on the radio' });
    await aWhile(draft);
    expect(await songsHere()).toEqual([]);

    type(draft, { title: 'New' });
    await aWhile(draft);
    expect(await songsHere()).toMatchObject([{ id: draft.id, title: 'New', journalMarkdown: 'Heard it on the radio' }]);
    expect(onAdded).toHaveBeenCalledOnce();
  });

  it('is saved when the person types its title and leaves at once', async () => {
    const onAdded = vi.fn();
    const draft = openNew(newSong(), { ...AUTOSAVE, isNew: true, onAdded });
    type(draft, { title: 'New' });
    draft.close();
    await aWhile();

    expect(await songsHere()).toMatchObject([{ title: 'New' }]);
    // The person is somewhere else now, and stays there.
    expect(onAdded).not.toHaveBeenCalled();
  });

  it('is not saved without a title', async () => {
    const draft = openNew(newSong(), { ...AUTOSAVE, isNew: true });
    type(draft, { artist: 'Somebody' });
    draft.close();
    await aWhile();

    expect(await songsHere()).toEqual([]);
  });
});
