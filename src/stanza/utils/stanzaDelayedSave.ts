import {
  notePendingStanzaEdit,
  type StanzaSongPatch,
} from '../db/stanzaPendingEdits';
import type { StanzaSong } from '../db/stanzaDb';

/** Long enough to fold a burst of taps or typing into one save and one undo step. */
export const STANZA_DELAYED_SAVE_MS = 420;

/**
 * One control's save, held back until the user pauses.
 *
 * The edit is noted at once, so closing the page during the wait keeps it, and `flush` saves it early
 * when the user opens another song.
 */
export class StanzaDelayedSave {
  private waiting: {
    timer: number;
    clearNote: () => void;
    save: (opts?: { recordUndo: boolean }) => void;
  } | null = null;

  get isWaiting(): boolean {
    return this.waiting != null;
  }

  schedule(
    patch: StanzaSongPatch,
    base: StanzaSong,
    persist: (patch: StanzaSongPatch, opts?: { recordUndo: boolean }) => void
  ): void {
    // Before `cancel`: the new note builds on the old one, which may record a save still running.
    const note = notePendingStanzaEdit(patch, base, {
      now: Date.now(),
      touchUpdatedAt: true,
    });
    this.cancel();
    this.waiting = {
      clearNote: note.clear,
      save: (opts) => persist(patch, opts),
      timer: window.setTimeout(() => {
        this.waiting = null;
        persist(patch);
      }, STANZA_DELAYED_SAVE_MS),
    };
  }

  /** Drop the waiting edit. When a newer one replaces it, note that one first. */
  cancel(): void {
    if (!this.waiting) return;
    window.clearTimeout(this.waiting.timer);
    this.waiting.clearNote();
    this.waiting = null;
  }

  /** Save now, with no undo step: the undo stack belongs to the song being opened. */
  flush(): void {
    if (!this.waiting) return;
    window.clearTimeout(this.waiting.timer);
    const { save } = this.waiting;
    this.waiting = null;
    save({ recordUndo: false });
  }
}
