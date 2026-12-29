// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newGame } from './newGame';
import { SAVE_KEY, loadGame, saveGame } from './save';
import type { GameState } from './types';
import { useSavedGame } from './useSavedGame';

const withLove = (love: number): GameState => ({ ...newGame(), love });
const update = vi.fn();
const open = (game: GameState) =>
  renderHook(({ game }) => useSavedGame(game, update), {
    initialProps: { game },
  });

describe('useSavedGame', () => {
  beforeEach(() => {
    localStorage.clear();
    update.mockClear();
  });
  afterEach(() => vi.restoreAllMocks());

  it('saves every change', () => {
    const { rerender } = open(withLove(1));
    rerender({ game: withLove(2) });
    expect(loadGame()?.love).toBe(2);
  });

  it('never saves the old game back after you start over', () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    const { result, rerender } = open(withLove(500));
    act(() => result.current.startOver());
    // Income lands while the page is still reloading.
    rerender({ game: withLove(501) });
    expect(loadGame()).toEqual(newGame());
    expect(reload).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('waits while another tab plays, then picks up its save', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const { result, rerender } = open(withLove(1));
    saveGame(withLove(900));
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: SAVE_KEY }));
    });
    expect(result.current.isWaiting()).toBe(true);
    rerender({ game: withLove(2) });
    expect(loadGame()?.love).toBe(900);

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(update).toHaveBeenCalledWith(withLove(900));
    expect(result.current.isWaiting()).toBe(false);
  });
});
