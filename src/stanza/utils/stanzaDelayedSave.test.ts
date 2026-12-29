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

  /** Saves that stay in flight until `land(value)`. */
  function slowSaves() {
    const landing = new Map<number, () => void>();
    return {
      persist: (patch: Partial<StanzaSong>) =>
        new Promise<void>((r) =>
          landing.set(patch.localTransposeSemitones ?? 0, r)
        ),
      land: async (value: number) => {
        landing.get(value)!();
        await vi.advanceTimersByTimeAsync(0);
      },
    };
  }

  it.each(['the timer', 'flush'])(
    'shows an edit until its write lands, when %s saves it',
    async (how) => {
      const { persist, land } = slowSaves();
      const saver = new StanzaDelayedSave();
      const shown = () => saver.withUnsaved(song).localTransposeSemitones;
      saver.schedule(up(1), song, persist);
      expect(shown()).toBe(1);
      expect(saver.withWrites(song)).toBe(song);
      if (how === 'the timer') vi.advanceTimersByTime(STANZA_DELAYED_SAVE_MS);
      else saver.flush();
      expect(shown()).toBe(1);
      expect(saver.withWrites(song).localTransposeSemitones).toBe(1);
      expect(saver.withUnsaved({ ...song, id: 'other' })).toEqual({
        ...song,
        id: 'other',
      });
      // Opening another song flushes again while the first write runs.
      saver.flush();
      expect(shown()).toBe(1);
      await land(1);
      expect(shown()).toBeUndefined();
    }
  );

  it('keeps showing the newer of two writes when the older lands', async () => {
    const { persist, land } = slowSaves();
    const saver = new StanzaDelayedSave();
    saver.schedule(up(1), song, persist);
    saver.flush();
    saver.schedule(up(2), song, persist);
    saver.flush();
    expect(saver.withUnsaved(song).localTransposeSemitones).toBe(2);
    await land(1);
    expect(saver.withUnsaved(song).localTransposeSemitones).toBe(2);
    await land(2);
    expect(saver.withUnsaved(song)).toBe(song);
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
