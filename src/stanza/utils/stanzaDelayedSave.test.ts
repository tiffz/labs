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
    const persist = vi.fn();
    const saver = new StanzaDelayedSave();
    saver.schedule(up(1), song, persist);
    saver.schedule(up(2), song, persist);
    expect(saver.isWaiting).toBe(true);
    vi.advanceTimersByTime(STANZA_DELAYED_SAVE_MS);
    expect(persist.mock.calls).toEqual([[up(2)]]);
    expect(saver.isWaiting).toBe(false);
  });

  it('notes the edit while it waits, so closing the page keeps it', () => {
    new StanzaDelayedSave().schedule(up(1), song, vi.fn());
    expect(localStorage.length).toBe(1);
  });

  it('keeps the value of a save still running when a held edit replaces another', () => {
    const saver = new StanzaDelayedSave();
    // +1 is being written; +2 then +3 are held while the page still shows the old row.
    notePendingStanzaEdit(up(1), song, { now: 1, touchUpdatedAt: true });
    saver.schedule(up(2), song, vi.fn());
    saver.schedule(up(3), song, vi.fn());
    const note = JSON.parse(localStorage.getItem('stanza-pending-edit:s')!);
    expect(note.patch.localTransposeSemitones).toBe(3);
    // Replay writes +3 only over a value listed here, and +1 is what the row will hold.
    expect(note.seen.localTransposeSemitones).toContain('1');
  });

  it('saves at once on flush, without an undo step', () => {
    const persist = vi.fn();
    const saver = new StanzaDelayedSave();
    saver.schedule(up(1), song, persist);
    saver.flush();
    vi.advanceTimersByTime(STANZA_DELAYED_SAVE_MS);
    expect(persist.mock.calls).toEqual([[up(1), { recordUndo: false }]]);
  });

  it('leaves no note behind on cancel', () => {
    const persist = vi.fn();
    const saver = new StanzaDelayedSave();
    saver.schedule(up(1), song, persist);
    saver.cancel();
    vi.advanceTimersByTime(STANZA_DELAYED_SAVE_MS);
    expect(persist).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
  });
});
