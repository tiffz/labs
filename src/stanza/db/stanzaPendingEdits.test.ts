// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { StanzaDB, type StanzaSong, type StanzaStemTrack } from './stanzaDb';
import {
  hasFailedStanzaEdit,
  notePendingStanzaEdit,
  takeDroppedStanzaEdits,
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
    takeDroppedStanzaEdits();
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
    first.clear();
    expect(localStorage.length).toBe(1);
    second.clear();
    expect(localStorage.length).toBe(0);
  });

  it('never overwrites a newer row, or brings back a deleted song', async () => {
    await store({ title: 'Newer', updatedAt: 200 });
    note({ id: 's', title: 'Old edit' }, EDIT);
    note({ id: 'gone', title: 'Old edit' }, EDIT);
    expect((await songAfterReload())?.title).toBe('Newer');
    expect(takeDroppedStanzaEdits()).toEqual([
      { title: 'Newer', changed: 'title change' },
    ]);
    const db = new StanzaDB();
    expect(await db.songs.count()).toBe(1);
    db.close();
    expect(localStorage.length).toBe(0);
  });

  it('reports nothing lost when the edit landed or was restored', async () => {
    await store({ title: 'Old' });
    note({ id: 's', title: 'New' });
    await songAfterReload();
    // The save landed and the page closed before its note was cleared; then the song was synced.
    note({ id: 's', title: 'New' });
    await syncIn({ title: 'New', updatedAt: 200 });
    await songAfterReload();
    expect(localStorage.length).toBe(0);
    expect(takeDroppedStanzaEdits()).toEqual([]);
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

  const layer = (id: string, more: Partial<StanzaStemTrack> = {}) => ({
    id,
    label: id,
    localBlob: new Blob([id]),
    ...more,
  });

  it('keeps layer changes and takes their audio from the stored row', async () => {
    await store({ stems: [layer('a'), layer('b'), layer('c')] });
    const [a, b] = base.stems!;
    note({ id: 's', stems: [b, { ...a, muted: true }] });
    expect(localStorage.length).toBe(1);
    const stems = (await songAfterReload())?.stems;
    expect(stems?.map((s) => [s.id, s.muted])).toEqual([
      ['b', undefined],
      ['a', true],
    ]);
    // fake-indexeddb cannot clone a Blob, so check the stored value came back at all.
    expect(stems?.every((s) => s.localBlob !== undefined)).toBe(true);
  });

  it('leaves the layers alone when one was added elsewhere meanwhile', async () => {
    await store({ stems: [layer('a')] });
    note({ id: 's', title: 'Renamed' });
    note({ id: 's', stems: [] });
    await syncIn({ stems: [layer('a'), layer('b')], updatedAt: 50 });
    const row = await songAfterReload();
    expect(row?.stems?.map((s) => s.id)).toEqual(['a', 'b']);
    expect(row?.title).toBe('Renamed');
  });

  it('never notes audio the stored row does not have', async () => {
    await store({ stems: [layer('a')], localAudioBlob: new Blob(['x']) });
    note({ id: 's', stems: [...base.stems!, layer('new')] });
    note({ id: 's', localAudioBlob: new Blob(['y']) });
    note({ id: 's', localAudioBlob: undefined, title: 'Half an edit' });
    expect(localStorage.length).toBe(0);
  });

  it('keeps a waiting edit when another save lands first', async () => {
    await store();
    note({ id: 's', localTransposeSemitones: 2 });
    note({ id: 's', title: 'Renamed' }, { ...EDIT, now: 200 }).clear();
    await syncIn({ title: 'Renamed', updatedAt: 200 });
    expect(await songAfterReload()).toMatchObject({
      title: 'Renamed',
      localTransposeSemitones: 2,
    });
  });

  it('applies fields saved together all at once or not at all', async () => {
    // Snapping a section start moves the marker and zeroes its beat offset in one edit.
    const start = { id: 'm1', time: 5.05, label: 'A' };
    const beats = (firstBeatOffsetSec: number) => ({
      m1: {
        bpm: 100,
        anchorMediaTime: 5.3,
        firstBeatOffsetSec,
        source: 'tap' as const,
      },
    });
    await store({ markers: [start], metronomeBySegmentId: beats(0.25) });
    note({ id: 's', title: 'Renamed' });
    note({
      id: 's',
      markers: [{ ...start, time: 5.3 }],
      metronomeBySegmentId: beats(0),
    });
    // Another tab renames the marker, so the noted markers no longer apply.
    await syncIn({ markers: [{ ...start, label: 'B' }], updatedAt: 50 });
    expect(await songAfterReload()).toMatchObject({
      title: 'Renamed',
      markers: [{ ...start, label: 'B' }],
      metronomeBySegmentId: beats(0.25),
    });
    expect(takeDroppedStanzaEdits()).toEqual([
      { title: 'Renamed', changed: 'changes' },
    ]);
    // Told once.
    expect(takeDroppedStanzaEdits()).toEqual([]);
  });

  it('applies an edit made in the same millisecond as one that landed', async () => {
    await store();
    note({ id: 's', title: 'A' });
    note({ id: 's', title: 'B' });
    await syncIn({ title: 'A', updatedAt: 100 });
    expect((await songAfterReload())?.title).toBe('B');
  });

  it('applies an edit noted again after a sync changed the same field', async () => {
    await store();
    note({ id: 's', localTransposeSemitones: 1 });
    await syncIn({ localTransposeSemitones: 2, updatedAt: 50 });
    base = { ...base, localTransposeSemitones: 2 };
    note({ id: 's', localTransposeSemitones: 1 }, { ...EDIT, now: 101 });
    expect((await songAfterReload())?.localTransposeSemitones).toBe(1);
  });

  it('does not fail a landed save when the browser refuses to delete the note', async () => {
    await store();
    const saved = note({ id: 's', title: 'A' });
    const refuse = vi
      .spyOn(Storage.prototype, 'removeItem')
      .mockImplementation(() => {
        throw new DOMException('denied', 'SecurityError');
      });
    expect(() => saved.clear()).not.toThrow();
    refuse.mockRestore();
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
    note({ id: 's', markers: [{ ...mine, label: 'A2' }] });
    note({ id: 's', title: 'Renamed' });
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

  it('knows when a failed edit has been replaced by a saved one', async () => {
    await store();
    note({ id: 's', title: 'Refused' }).failed();
    expect(hasFailedStanzaEdit()).toBe(true);
    const next = note({ id: 's', title: 'Saved' });
    next.clear();
    expect(hasFailedStanzaEdit()).toBe(false);
  });

  it('opens the library when a note is unreadable', async () => {
    await store();
    localStorage.setItem('stanza-pending-edit:s', '{nope');
    expect((await songAfterReload())?.title).toBe('Song');
  });
});
