import type { SetStateAction } from 'react';
import { combineUndoCommits, type LabsUndoCommit } from '../../shared/undo/labsUndoStack';
import type { EncoreActionsContextValue } from '../context/EncoreActionsContext';
import { mergeRow } from '../drive/askable';
import { replaceAt, valueAt } from '../drive/mergeThreeWay';
import { normalizeSongTags } from '../repertoire/songTags';
import type { EncoreSong } from '../types';
import { sameJson } from '../utils/sameJson';
import { songWithSyncedLegacyDriveIds } from '../utils/songAttachments';

export interface SongDraftOptions {
  saveSong: EncoreActionsContextValue['saveSong'];
  pushUndo: (step: LabsUndoCommit) => void;
  /** The library does not have this song yet. It gets it once the song has a title. */
  isNew?: boolean;
  /** Save this long after the last change. Without it, only `save` saves. */
  autosaveMs?: number;
  /** Typed notes wait for `save`, because the screen has a button for them. */
  notesWait?: boolean;
  /** Adds what the editor needs beyond the stored song. That alone is never saved. */
  prepare?: (song: EncoreSong) => EncoreSong;
  /** Makes the song to store out of the draft. */
  tidy?: (draft: EncoreSong) => EncoreSong;
  /** The library has the new song now. Not called when the screen has gone. */
  onAdded?: (song: EncoreSong) => void;
}

export interface SongDraftState {
  /** What the editor shows. */
  draft: EncoreSong;
  /** The stored song that the changes here are measured from. Null while the library does not have it. */
  from: EncoreSong | null;
}

/** What a draft says once it is tidied for the library. */
export function songToSave(draft: EncoreSong): EncoreSong {
  const tags = normalizeSongTags(draft.tags);
  return songWithSyncedLegacyDriveIds({
    ...draft,
    title: draft.title.trim() || 'Untitled',
    artist: draft.artist.trim() || 'Unknown artist',
    tags: tags.length > 0 ? tags : undefined,
  });
}

export type SongDraft = ReturnType<typeof openSongDraft>;

const ignore = () => undefined;
const TRY_AGAIN_MS = 5_000;

/**
 * A song that is open in an editor. What nobody touched here follows the stored song, so that a change
 * from another device shows. What the person typed stays. A save carries only the difference.
 *
 * It lives outside React because it has work to do after the screen has gone: the last words typed, and
 * an upload that ends later, still go to this song.
 */
export function openSongDraft(song: EncoreSong, initialOptions: SongDraftOptions) {
  let options = initialOptions;
  const prepare = (stored: EncoreSong) => options.prepare?.(stored) ?? stored;
  const tidy = (draft: EncoreSong) => (options.tidy ?? songToSave)(draft);

  /** The draft as it was before anybody changed it. */
  let untouched = options.isNew ? song : prepare(song);
  let state: SongDraftState = { draft: untouched, from: options.isNew ? null : song };
  let isOpen = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saving: Promise<void> = Promise.resolve();
  let typedSteps: LabsUndoCommit[] = [];
  const listeners = new Set<() => void>();

  const show = (next: SongDraftState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };

  /** Everything that was typed becomes one undo step, however often it was saved. */
  const pushTyped = () => {
    const step = combineUndoCommits(typedSteps);
    typedSteps = [];
    if (step) options.pushUndo(step);
  };

  const withoutNotes = (draft: EncoreSong): EncoreSong =>
    state.from ? { ...draft, journalMarkdown: state.from.journalMarkdown } : draft;
  const isChanged = (draft: EncoreSong): boolean =>
    !state.from || !sameJson({ ...tidy(draft), updatedAt: '' }, { ...tidy(prepare(state.from)), updatedAt: '' });

  /** One save after the other: each measures its changes from what the last one stored. */
  const saveNow = ({ withNotes = !options.notesWait, isOwnStep = false } = {}): Promise<void> => {
    clearTimeout(timer);
    saving = saving.catch(ignore).then(async () => {
      const { from } = state;
      const draft = withNotes ? state.draft : withoutNotes(state.draft);
      if (!isChanged(draft)) return;
      const to = tidy(draft);
      const stored = await options.saveSong(from, to, {
        takeUndo: (step) => {
          if (!isOwnStep) {
            typedSteps.push(step);
            return;
          }
          pushTyped();
          options.pushUndo(step);
        },
      });
      // What is stored now is no longer a change. The song may have changed elsewhere during the save.
      const now = from && state.from;
      show({ ...state, from: now ? mergeRow('song', from, to, now, { stands: 'mine', emptyCounts: true }).merged : to });
      if (!from && isOpen) options.onAdded?.(stored);
    });
    return saving;
  };

  /** Save what is left when the screen goes, or may go. The draft keeps what the device cannot store yet. */
  const saveRest = async (): Promise<void> => {
    if (!options.autosaveMs || !(state.from || state.draft.title.trim())) return;
    await saveNow().catch(() => {
      clearTimeout(timer);
      timer = setTimeout(() => void saveRest(), TRY_AGAIN_MS);
    });
  };

  const set = (next: SetStateAction<EncoreSong | null>): void => {
    const draft = typeof next === 'function' ? next(state.draft) : next;
    if (!draft || draft === state.draft) return;
    show({ ...state, draft });
    clearTimeout(timer);
    if (!isOpen) void saveRest().then(pushTyped);
    else if (options.autosaveMs) {
      timer = setTimeout(() => {
        // Typed notes alone do not start a save. They go with the next one, or when the screen goes.
        if (isChanged(withoutNotes(state.draft))) void saveRest();
      }, options.autosaveMs);
    }
  };

  return {
    id: song.id,
    now: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    use: (next: SongDraftOptions) => {
      options = next;
    },

    /** The stored song has changed, here or on another device. */
    follow: (stored: EncoreSong) => {
      const { draft, from } = state;
      if (!from || stored === from) return;
      if (draft === untouched) {
        untouched = prepare(stored);
        show({ draft: untouched, from: stored });
        return;
      }
      const { merged, clashes } = mergeRow('song', from, draft, stored, { stands: 'mine', emptyCounts: true });
      // Where both changed the same thing, the save must still find that. So the old value stays the start.
      show({
        draft: merged,
        from: clashes.reduce((row, { path }) => replaceAt(row, path, valueAt(from, path)), stored),
      });
    },

    /** The person typed something. It is saved a little later. */
    set,

    /** The person did one thing, such as removing a link. It is saved now, as one undo step. */
    change: (mutate: (now: EncoreSong) => EncoreSong): void => {
      const before = state.draft;
      set((now) => now && mutate(now));
      const after = state.draft;
      if (after === before) return;
      if (state.from && options.autosaveMs) {
        void saveNow({ isOwnStep: true }).catch(ignore);
        return;
      }
      // Nothing is stored yet, so the undo works on the draft, for as long as that is open.
      const swap = (was: EncoreSong, then: EncoreSong) => () => {
        if (isOpen) set((now) => now && mergeRow('song', was, then, now, { stands: 'theirs', emptyCounts: true }).merged);
      };
      options.pushUndo({ undo: swap(after, before), redo: swap(before, after) });
    },

    /** The person pressed a save button. */
    save: () => saveNow({ withNotes: true, isOwnStep: true }),
    saveRest,

    /** Forget what is not saved, before the song itself is deleted. */
    discard: async () => {
      clearTimeout(timer);
      await saving.catch(ignore);
      if (state.from) untouched = prepare(state.from);
      show({ ...state, draft: untouched });
      pushTyped();
    },

    open: () => {
      isOpen = true;
    },
    close: () => {
      isOpen = false;
      void saveRest().then(pushTyped);
    },
  };
}
