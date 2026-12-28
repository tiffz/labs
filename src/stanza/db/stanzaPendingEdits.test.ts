// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';

import { StanzaDB, type StanzaSong } from './stanzaDb';
import {
  notePendingStanzaEdit,
  type StanzaSongPatch,
} from './stanzaPendingEdits';

const EDIT = { now: 100, touchUpdatedAt: true };

let base: StanzaSong;

/** Note an edit made while looking at the stored row. */
const note = (patch: StanzaSongPatch, opts = EDIT) =>
  notePendingStanzaEdit(patch, base, opts);

async function store(overrides: Partial<StanzaSong> = {}) {
  const db = new StanzaDB();
  base = {
    id: 's',
    ytId: null,
    title: 'Song',
    markers: [],
    stats: {},
    updatedAt: 1,
    ...overrides,
  };
  await db.songs.put(base);
  db.close();
}

/** Open the database as the next page load does, and read the song. */
async function songAfterReload() {
  const db = new StanzaDB();
  const row = await db.songs.get('s');
  db.close();
  return row;
}

describe('stanza pending edits', () => {
  beforeEach(async () => {
    localStorage.clear();
    const db = new StanzaDB();
    await db.songs.clear();
    db.close();
  });

  it('applies an edit whose save never finished, before the first read', async () => {
    await store({ metronomeGain: 0.4 });
    note({ id: 's', title: 'Renamed' }, EDIT);
    expect(await songAfterReload()).toMatchObject({
      title: 'Renamed',
      metronomeGain: 0.4,
      updatedAt: 100,
    });
    expect(localStorage.length).toBe(0);
  });

  it('merges edits queued behind one slow save, and clears fields set to undefined', async () => {
    await store({ localTransposeSemitones: 3, drumPattern: 'D---' });
    note({ id: 's', drumPattern: undefined, title: 'A' }, EDIT);
    note(
      { id: 's', localTransposeSemitones: undefined, title: 'B' },
      { ...EDIT, now: 101 }
    );
    note({ id: 's', drumPattern: 'T---' }, { ...EDIT, now: 102 });
    const row = await songAfterReload();
    expect(row).toMatchObject({
      title: 'B',
      drumPattern: 'T---',
      updatedAt: 102,
    });
    expect(row?.localTransposeSemitones).toBeUndefined();
  });

  it('keeps the note until the last queued save lands', async () => {
    await store();
    const first = note({ id: 's', title: 'A' }, EDIT);
    const second = note({ id: 's', title: 'B' }, { ...EDIT, now: 101 });
    first.landed();
    expect(localStorage.length).toBe(1);
    second.landed();
    expect(localStorage.length).toBe(0);
  });

  it('never overwrites a newer row, or brings back a deleted song', async () => {
    await store({ title: 'Newer', updatedAt: 200 });
    note({ id: 's', title: 'Old edit' }, EDIT);
    note({ id: 'gone', title: 'Old edit' }, EDIT);
    expect((await songAfterReload())?.title).toBe('Newer');
    const db = new StanzaDB();
    expect(await db.songs.count()).toBe(1);
    db.close();
    expect(localStorage.length).toBe(0);
  });

  it('records a section deletion for sync, as a normal save does', async () => {
    await store({
      markers: [
        { id: 'm1', time: 1, label: 'A' },
        { id: 'm2', time: 2, label: 'B' },
      ],
    });
    note({ id: 's', markers: [{ id: 'm1', time: 1, label: 'A' }] }, EDIT);
    expect((await songAfterReload())?.deletedMarkerIds).toEqual({ m2: 100 });
  });

  it('leaves the edit time alone when the save would have', async () => {
    await store();
    note({ id: 's', playbackRate: 0.5 }, { now: 100, touchUpdatedAt: false });
    expect(await songAfterReload()).toMatchObject({
      playbackRate: 0.5,
      updatedAt: 1,
    });
  });

  it('never notes a patch that holds a recording, which JSON would empty', () => {
    const localBlob = new Blob(['x']);
    note({ id: 's', stems: [{ id: 'a', label: 'A', localBlob }] }, EDIT);
    note({ id: 's', localAudioBlob: localBlob }, EDIT);
    expect(localStorage.length).toBe(0);
  });

  /** Change the stored row behind the note's back, as a sync does: `updatedAt` stays below the note's. */
  async function syncIn(patch: Partial<StanzaSong>) {
    const db = new Dexie('stanza-practice');
    await db.open();
    await db.table('songs').update('s', patch);
    db.close();
  }

  it('leaves a section synced from another device alone, but keeps the rest of the edit', async () => {
    const mine = { id: 'm1', time: 1, label: 'A' };
    const theirs = { id: 'm2', time: 2, label: 'B' };
    await store({ markers: [mine] });
    note({ id: 's', markers: [{ ...mine, label: 'A2' }], title: 'Renamed' });
    await syncIn({ markers: [mine, theirs], updatedAt: 50 });
    const row = await songAfterReload();
    expect(row).toMatchObject({ markers: [mine, theirs], title: 'Renamed' });
    expect(row?.deletedMarkerIds).toBeUndefined();
  });

  it('applies the last of several edits when only the first one landed', async () => {
    await store();
    note({ id: 's', title: 'A' });
    note({ id: 's', title: 'B' }, { ...EDIT, now: 101 });
    await syncIn({ title: 'A', updatedAt: 100 });
    expect((await songAfterReload())?.title).toBe('B');
  });

  it('does not carry a failed save into the next edit', async () => {
    await store({ metronomeGain: 0.4 });
    note({ id: 's', metronomeGain: 0.9 }).failed();
    note({ id: 's', title: 'Renamed' }, { ...EDIT, now: 101 });
    expect(await songAfterReload()).toMatchObject({
      title: 'Renamed',
      metronomeGain: 0.4,
    });
  });

  it('opens the library when a note is unreadable', async () => {
    await store();
    localStorage.setItem('stanza-pending-edit:s', '{nope');
    expect((await songAfterReload())?.title).toBe('Song');
  });
});
