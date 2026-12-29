// @vitest-environment jsdom
import { act, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { EncoreSong } from '../types';
import { SongResourcesEditDialog } from './SongResourcesEditDialog';

type Hub = { draft: EncoreSong | null; setDraft: (next: EncoreSong) => void };
const seen = vi.hoisted(() => ({ hub: null as unknown, songs: [] as unknown[] }));

vi.mock('../context/EncoreContext', () => ({
  useEncore: () => ({
    songs: seen.songs,
    repertoireExtras: { milestoneTemplate: [] },
    googleAccessToken: null,
    signInWithGoogle: vi.fn(),
    spotifyLinked: false,
    saveSong: vi.fn(),
  }),
}));
vi.mock('./song/useSongPageMediaHub', () => ({
  useSongPageMediaHub: (args: unknown) => {
    seen.hub = args;
    return { resourceGroups: [] };
  },
}));
vi.mock('../../shared/undo/LabsUndoContext', () => ({
  useLabsUndo: () => ({ push: vi.fn(), isReplayingRef: { current: false } }),
}));

const song = { id: 's1', title: 'Valerie', artist: 'Amy', updatedAt: '2026-01-01' } as unknown as EncoreSong;
const hub = () => seen.hub as Hub;
const dialog = (target: EncoreSong | null = song) => (
  <SongResourcesEditDialog open={Boolean(target)} song={target} onClose={vi.fn()} />
);

describe('SongResourcesEditDialog draft', () => {
  beforeEach(() => {
    seen.songs = [song];
  });

  it('keeps unsaved edits when any song in the library is saved or synced', () => {
    const view = render(dialog());
    act(() => hub().setDraft({ ...hub().draft!, artist: 'edited here' }));
    seen.songs = [{ ...song }, { ...song, id: 's2', title: 'Synced from another device' }];
    view.rerender(dialog());
    expect(hub().draft?.artist).toBe('edited here');
  });

  it('picks up a newer copy while nothing has been edited', () => {
    const view = render(dialog());
    seen.songs = [{ ...song, artist: 'from sync' }];
    view.rerender(dialog());
    expect(hub().draft?.artist).toBe('from sync');
  });

  it('drops cancelled edits when it reopens', () => {
    const view = render(dialog());
    act(() => hub().setDraft({ ...hub().draft!, artist: 'cancelled' }));
    view.rerender(dialog(null));
    view.rerender(dialog());
    expect(hub().draft?.artist).toBe('Amy');
  });
});
