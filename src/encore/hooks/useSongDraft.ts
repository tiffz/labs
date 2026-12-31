import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type SetStateAction } from 'react';
import { useLabsUndo } from '../../shared/undo/LabsUndoContext';
import type { EncoreSong } from '../types';
import { openSongDraft, type SongDraft, type SongDraftOptions } from './songDraft';

export type UseSongDraftOptions = Omit<SongDraftOptions, 'pushUndo'>;

/**
 * The draft of `song`, for an editor that must not draw itself again at each key press. Another id starts
 * another draft, and `null` ends it. What is left unsaved then is saved.
 */
export function useOpenSongDraft(song: EncoreSong | null, options: UseSongDraftOptions): SongDraft | null {
  const { push: pushUndo } = useLabsUndo();
  const [current, setCurrent] = useState<SongDraft | null>(null);
  const open = song?.id === current?.id ? current : song && openSongDraft(song, { ...options, pushUndo });
  if (open !== current) setCurrent(open);

  useLayoutEffect(() => {
    open?.use({ ...options, pushUndo });
  });

  useLayoutEffect(() => {
    if (song) open?.follow(song);
  }, [open, song]);

  useEffect(() => {
    if (!open) return undefined;
    open.open();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') void open.saveRest();
    };
    const onPageHide = () => void open.saveRest();
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      open.close();
    };
  }, [open]);

  return open;
}

export interface SongDraftHandle {
  draft: EncoreSong | null;
  /** The stored song that the draft is measured from. */
  from: EncoreSong | null;
  setDraft: (next: SetStateAction<EncoreSong | null>) => void;
  change: SongDraft['change'];
  save: SongDraft['save'];
  saveRest: SongDraft['saveRest'];
  discard: SongDraft['discard'];
}

const nothing = () => undefined;
const nothingToWaitFor = () => Promise.resolve();
const noState = () => null;
const noChanges = () => nothing;

/** {@link useOpenSongDraft} for a screen that shows the draft. */
export function useSongDraft(song: EncoreSong | null, options: UseSongDraftOptions): SongDraftHandle {
  const open = useOpenSongDraft(song, options);
  const state = useSyncExternalStore(open?.subscribe ?? noChanges, open?.now ?? noState);
  return {
    draft: state?.draft ?? null,
    from: state?.from ?? null,
    setDraft: open?.set ?? nothing,
    change: open?.change ?? nothing,
    save: open?.save ?? nothingToWaitFor,
    saveRest: open?.saveRest ?? nothingToWaitFor,
    discard: open?.discard ?? nothingToWaitFor,
  };
}
