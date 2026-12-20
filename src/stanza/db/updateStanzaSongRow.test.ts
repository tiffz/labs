// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { stanzaDb, type StanzaSong } from './stanzaDb';
import { fillYoutubePlaceholderTitle, updateStanzaSongRow } from './updateStanzaSongRow';

describe('updateStanzaSongRow', () => {
  beforeEach(async () => {
    await stanzaDb.songs.clear();
    await stanzaDb.songs.put({
      id: 's',
      ytId: null,
      title: 'Song',
      markers: [],
      stats: {},
      updatedAt: 1,
    } as StanzaSong);
  });
  afterEach(async () => {
    await stanzaDb.songs.clear();
  });

  it('starts the second of two overlapping edits from the first one', async () => {
    const [first, second] = await Promise.all([
      updateStanzaSongRow('s', (row) => ({ ...row, title: 'First' })),
      updateStanzaSongRow('s', (row) => ({ ...row, title: 'Second' })),
    ]);
    // `prev` is what undo restores, so each undo steps back one edit.
    expect(first?.prev.title).toBe('Song');
    expect(second?.prev.title).toBe('First');
    expect((await stanzaDb.songs.get('s'))?.title).toBe('Second');
  });

  it('keeps both of two overlapping edits to different fields', async () => {
    await Promise.all([
      updateStanzaSongRow('s', (row) => ({ ...row, title: 'Renamed' })),
      updateStanzaSongRow('s', (row) => ({ ...row, metronomeGain: 0.4 })),
    ]);
    expect(await stanzaDb.songs.get('s')).toMatchObject({ title: 'Renamed', metronomeGain: 0.4 });
  });

  it('reports a song that no longer exists', async () => {
    expect(await updateStanzaSongRow('gone', (row) => row)).toBeNull();
    expect(await stanzaDb.songs.count()).toBe(1);
  });

  it('fills in the YouTube title, but never over a name the user typed', async () => {
    await updateStanzaSongRow('s', (row) => ({ ...row, ytId: 'abc12345678', title: 'YouTube · abc12345678' }));
    await fillYoutubePlaceholderTitle('s', 'Real title');
    expect((await stanzaDb.songs.get('s'))?.title).toBe('Real title');
    await updateStanzaSongRow('s', (row) => ({ ...row, title: 'My name' }));
    await fillYoutubePlaceholderTitle('s', 'Real title');
    expect((await stanzaDb.songs.get('s'))?.title).toBe('My name');
  });
});
