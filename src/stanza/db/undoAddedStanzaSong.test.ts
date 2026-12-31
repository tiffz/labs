// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { stanzaGoneIds } from '../drive/stanzaDriveTombstones';
import { stanzaDb, type StanzaSong } from './stanzaDb';
import { undoAddedStanzaSong } from './undoAddedStanzaSong';

const row: StanzaSong = { id: 'new', ytId: 'video', title: 'New', markers: [], stats: {}, updatedAt: 1 };

beforeEach(async () => {
  localStorage.clear();
  await stanzaDb.songs.clear();
  await stanzaDb.songs.put(row);
});

it('records the removal, so the next sync does not bring the song back', async () => {
  const step = undoAddedStanzaSong(row, false, vi.fn());
  await step.undo();
  expect(await stanzaDb.songs.count()).toBe(0);
  expect(stanzaGoneIds().localSongTombstoneIds).toEqual(new Set(['new']));
  expect(stanzaGoneIds().youtubeTombstoneVideoIds).toEqual(new Set());

  await step.redo();
  // Newer than any other device's copy, or the next merge would undo the redo.
  expect((await stanzaDb.songs.get('new'))!.updatedAt).toBeGreaterThan(row.updatedAt);
  expect(stanzaGoneIds().localSongTombstoneIds).toEqual(new Set());
});

it('removes the video again when the add had brought it back', async () => {
  await undoAddedStanzaSong(row, true, vi.fn()).undo();
  expect(stanzaGoneIds().youtubeTombstoneVideoIds).toEqual(new Set(['video']));
});
