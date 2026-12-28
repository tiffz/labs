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

  /** The save now being written. */
  private running: Promise<unknown> | null = null;

  /** An edit is on screen but not stored yet, so the stored value must not replace it. */
  get isUnsaved(): boolean {
    return this.waiting != null || this.running != null;
  }

  schedule(
    patch: StanzaSongPatch,
    base: StanzaSong,
    persist: (
      patch: StanzaSongPatch,
      opts?: { recordUndo: boolean }
    ) => Promise<void>
  ): void {
    // Before `cancel`: the new note builds on the old one, which may record a save still running.
    const note = notePendingStanzaEdit(patch, base, {
      now: Date.now(),
      touchUpdatedAt: true,
    });
    this.cancel();
    this.waiting = {
      clearNote: note.clear,
      save: (opts) => void persist(patch, opts),
      timer: window.setTimeout(() => {
        this.waiting = null;
        const running = persist(patch).finally(() => {
          if (this.running === running) this.running = null;
        });
        this.running = running;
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

  /** Save now, because the control is about to show something else. */
  flush(opts?: { recordUndo: boolean }): void {
    this.running = null;
    if (!this.waiting) return;
    window.clearTimeout(this.waiting.timer);
    const { save } = this.waiting;
    this.waiting = null;
    save(opts);
  }
}
