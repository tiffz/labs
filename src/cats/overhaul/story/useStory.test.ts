// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newGame } from '../game/newGame';
import { say } from './progress';
import { useStory } from './useStory';

const useTold = (told: string[]) => {
  const [game, update] = useState(() => ({
    ...newGame(),
    story: { ...newGame().story, told: ['cat', 'waited', ...told] },
    catHas: ['waited'],
  }));
  return { game, update, notice: useStory(game, update) };
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

// Testers found 40 of 60 lines were about petting, with the story lost between them.
it('keeps small observations out of the way of the story', () => {
  const { result } = renderHook(() => useTold(['hired']));
  const pet = () => act(() => result.current.notice('petting'));
  const lines = () => result.current.game.story.log.length;

  vi.advanceTimersByTime(16_000);
  pet();
  expect(lines()).toBe(1);
  vi.advanceTimersByTime(30_000);
  pet();
  expect(lines()).toBe(1);
  vi.advanceTimersByTime(16_000);
  act(() => result.current.update((game) => say(game, ['meets.'])));
  pet();
  expect(lines()).toBe(2);
  vi.advanceTimersByTime(46_000);
  pet();
  expect(lines()).toBe(3);
});

it('says nothing small until you have a job', () => {
  const { result } = renderHook(() => useTold([]));
  vi.advanceTimersByTime(60_000);
  act(() => result.current.notice('petting'));
  expect(result.current.game.story.log).toEqual([]);
});
