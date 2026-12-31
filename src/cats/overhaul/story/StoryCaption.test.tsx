// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import StoryCaption from './StoryCaption';
import { isPromotionLine } from './script';

const caption = (lines: string[], isPaused = false) => (
  <StoryCaption lines={lines} said={lines.length} isPaused={isPaused} />
);
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const shown = () => screen.getByRole('status').textContent;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('gives each line time to be read, then goes quiet', () => {
  const { rerender } = render(caption([]));
  rerender(caption(['a', 'b']));
  wait(0);
  expect(shown()).toBe('a');
  wait(2300);
  expect(shown()).toBe('a');
  wait(200);
  expect(shown()).toBe('b');
  wait(6000);
  expect(shown()).toBe('');
});

it('says nothing old when you come back', () => {
  render(caption(['a', 'b']));
  wait(5000);
  expect(shown()).toBe('');
});

it('waits for a form to close', () => {
  const { rerender } = render(caption([]));
  rerender(caption(['a'], true));
  wait(5000);
  expect(shown()).toBe('');
  rerender(caption(['a']));
  wait(0);
  expect(shown()).toBe('a');
});

it('drops old lines rather than trail the game', () => {
  const { rerender } = render(caption([]));
  rerender(caption(['a', 'b', 'c', 'd', 'e']));
  wait(0);
  expect(shown()).toBe('d');
});

// Testers saw no line for four promotions: a faster promotion or an idle line pushed it out.
it('shows the newest promotion at once, before older lines', () => {
  const PROMOTIONS = ['a corner office. no boxes in it.', 'a museum wants the black circle.', 'treats are up nine percent.'];
  expect(PROMOTIONS.every(isPromotionLine)).toBe(true);
  const { rerender } = render(caption([]));
  const told: string[] = [];
  for (const promotion of PROMOTIONS) {
    told.push(promotion, 'an idle line.');
    rerender(caption([...told]));
    wait(0);
    expect(shown()).toBe(promotion);
    wait(1000);
  }
  wait(1500);
  expect(shown()).toBe('an idle line.');
});
