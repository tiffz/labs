// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { notePendingStanzaEdit } from '../db/stanzaPendingEdits';
import type { StanzaSong } from '../db/stanzaDb';
import { STANZA_DELAYED_SAVE_MS, StanzaDelayedSave } from './stanzaDelayedSave';

const song: StanzaSong = {
  id: 's',
  ytId: null,
  title: 'Song',
  markers: [],
  stats: {},
  updatedAt: 1,
};
const up = (n: number) => ({ id: 's', localTransposeSemitones: n });

describe('StanzaDelayedSave', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('folds a burst into one save of the last value', () => {
    const persist = vi.fn(async () => {});
    const saver = new StanzaDelayedSave();
    saver.schedule(up(1), song, persist);
    saver.schedule(up(2), song, persist);
    vi.advanceTimersByTime(STANZA_DELAYED_SAVE_MS);
    expect(persist.mock.calls).toEqual([[up(2)]]);
  });

  it('counts as unsaved until the write lands, not only while it waits', async () => {
    let land = () => {};
    const saver = new StanzaDelayedSave();
    saver.schedule(up(1), song, () => new Promise<void>((r) => (land = r)));
    expect(saver.isUnsaved).toBe(true);
    await vi.advanceTimersByTimeAsync(STANZA_DELAYED_SAVE_MS);
    expect(saver.isUnsaved).toBe(true);
    land();
    await vi.advanceTimersByTimeAsync(0);
    expect(saver.isUnsaved).toBe(false);
  });

  it('notes the edit while it waits, so closing the page keeps it', () => {
    new StanzaDelayedSave().schedule(
      up(1),
      song,
      vi.fn(async () => {})
    );
    expect(localStorage.length).toBe(1);
  });

  it('keeps the value of a save still running when a held edit replaces another', () => {
    const saver = new StanzaDelayedSave();
    // +1 is being written; +2 then +3 are held while the page still shows the old row.
    notePendingStanzaEdit(up(1), song, { now: 1, touchUpdatedAt: true });
    saver.schedule(
      up(2),
      song,
      vi.fn(async () => {})
    );
    saver.schedule(
      up(3),
      song,
      vi.fn(async () => {})
    );
    const note = JSON.parse(localStorage.getItem('stanza-pending-edit:s')!);
    expect(note.patch.localTransposeSemitones).toBe(3);
    // Replay writes +3 only over a value listed here, and +1 is what the row will hold.
    expect(note.seen.localTransposeSemitones).toContain('1');
  });

  it('saves at once on flush, passing its options on', () => {
    const persist = vi.fn(async () => {});
    const saver = new StanzaDelayedSave();
    saver.schedule(up(1), song, persist);
    saver.flush({ recordUndo: false });
    vi.advanceTimersByTime(STANZA_DELAYED_SAVE_MS);
    expect(persist.mock.calls).toEqual([[up(1), { recordUndo: false }]]);
  });

  it('leaves no note behind on cancel', () => {
    const persist = vi.fn(async () => {});
    const saver = new StanzaDelayedSave();
    saver.schedule(up(1), song, persist);
    saver.cancel();
    vi.advanceTimersByTime(STANZA_DELAYED_SAVE_MS);
    expect(persist).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
  });
});
