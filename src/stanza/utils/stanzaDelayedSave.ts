import {
  notePendingStanzaEdit,
  type StanzaSongPatch,
} from '../db/stanzaPendingEdits';
import type { StanzaSong } from '../db/stanzaDb';

type SaveOptions = { recordUndo: boolean };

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
    patch: StanzaSongPatch;
    timer: number;
    clearNote: () => void;
    save: (...opts: [SaveOptions?]) => void;
  } | null = null;

  /** Edits now being written, oldest first. They may belong to songs that have since closed. */
  private readonly writing = new Set<StanzaSongPatch>();

  /** The song as stored once the edits now being written land. Build the next edit on this. */
  withWrites(song: StanzaSong): StanzaSong {
    let next = song;
    for (const patch of this.writing) {
      if (patch.id === song.id) next = { ...next, ...patch };
    }
    return next;
  }

  /** The song with every edit not stored yet, waiting ones too. Show this, not the stored one. */
  withUnsaved(song: StanzaSong): StanzaSong {
    const next = this.withWrites(song);
    const patch = this.waiting?.patch;
    return patch?.id === song.id ? { ...next, ...patch } : next;
  }

  schedule(
    patch: StanzaSongPatch,
    base: StanzaSong,
    persist: (
      patch: StanzaSongPatch,
      opts?: SaveOptions
    ) => Promise<void>
  ): void {
    // Before `cancel`: the new note builds on the old one, which may record a save still running.
    const note = notePendingStanzaEdit(patch, base, {
      now: Date.now(),
      touchUpdatedAt: true,
    });
    this.cancel();
    const save = (...opts: [SaveOptions?]) => {
      this.waiting = null;
      this.writing.add(patch);
      void persist(patch, ...opts).finally(() => this.writing.delete(patch));
    };
    this.waiting = {
      patch,
      clearNote: note.clear,
      save,
      timer: window.setTimeout(save, STANZA_DELAYED_SAVE_MS),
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
  flush(...opts: [SaveOptions?]): void {
    if (!this.waiting) return;
    window.clearTimeout(this.waiting.timer);
    this.waiting.save(...opts);
  }
}
