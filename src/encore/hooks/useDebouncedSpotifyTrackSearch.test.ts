// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SpotifySearchTrack } from '../spotify/spotifyApi';
import { useDebouncedSpotifyTrackSearch } from './useDebouncedSpotifyTrackSearch';

const pending = vi.hoisted(() => new Map<string, (tracks: unknown[]) => void>());
vi.mock('../spotify/pkce', () => ({ ensureSpotifyAccessToken: async () => 'token' }));
vi.mock('../spotify/spotifyApi', () => ({
  searchTracks: (_token: string, q: string) => new Promise((resolve) => pending.set(q, resolve)),
}));

const hits = (id: string) => [{ id }] as unknown as SpotifySearchTrack[];
const settle = (q: string) => act(async () => pending.get(q)!(hits(q)));
const wait = () => act(async () => void (await vi.advanceTimersByTimeAsync(250)));

describe('useDebouncedSpotifyTrackSearch', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    pending.clear();
  });
  afterEach(() => vi.useRealTimers());

  const start = () =>
    renderHook(({ query }) => useDebouncedSpotifyTrackSearch({ query, clientId: 'c', enabled: true }), {
      initialProps: { query: 'hello' },
    });

  it('ignores an old answer that arrives after the new one', async () => {
    const view = start();
    await wait();
    view.rerender({ query: 'hello world' });
    await wait();
    await settle('hello world');
    await settle('hello');
    expect(view.result.current.results).toEqual(hits('hello world'));
    expect(view.result.current.loading).toBe(false);
  });

  it('stays empty when an answer arrives after the box is cleared', async () => {
    const view = start();
    await wait();
    view.rerender({ query: '' });
    await settle('hello');
    expect(view.result.current.results).toEqual([]);
    expect(view.result.current.loading).toBe(false);
  });
});
