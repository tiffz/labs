// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LIBRARY_SEARCH_DEBOUNCE_MS, useDebouncedSearchDraft } from './useDebouncedSearchDraft';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function setup() {
  return renderHook(() => {
    const [query, setQuery] = useState('');
    return { query, setQuery, ...useDebouncedSearchDraft(query, setQuery) };
  });
}
const settle = () => act(() => void vi.advanceTimersByTime(LIBRARY_SEARCH_DEBOUNCE_MS * 2));

it('a clear right after typing is not undone by the pending publish', () => {
  const { result } = setup();
  act(() => result.current.setDraft('moon'));
  act(() => {
    result.current.discardPending();
    result.current.setQuery('');
  });
  settle();
  expect(result.current).toMatchObject({ query: '', draft: '' });
});

it('a search set from outside wins over typing that has not been published', () => {
  const { result } = setup();
  act(() => result.current.setDraft('moon'));
  act(() => result.current.setQuery('river'));
  settle();
  expect(result.current).toMatchObject({ query: 'river', draft: 'river' });
});
