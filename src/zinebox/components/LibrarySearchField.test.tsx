// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import LibrarySearchField from './LibrarySearchField';

describe('LibrarySearchField', () => {
  it('does not emit onChange when debounced draft matches the current value', async () => {
    const onChange = vi.fn();
    render(<LibrarySearchField value="" onChange={onChange} />);

    await waitFor(
      () => {
        expect(onChange).not.toHaveBeenCalled();
      },
      { timeout: 500 },
    );
  });

  it('emits onChange when the debounced draft differs from the current value', async () => {
    const onChange = vi.fn();
    const { getByPlaceholderText } = render(<LibrarySearchField value="" onChange={onChange} />);

    fireEvent.change(getByPlaceholderText('Search library…'), { target: { value: 'cats' } });

    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith('cats');
    });
  });
});

function Host() {
  const [q, setQ] = useState('');
  return (
    <>
      <LibrarySearchField value={q} onChange={(next) => setQ(next ?? '')} />
      <button onClick={() => setQ('')}>Clear from outside</button>
    </>
  );
}
const box = () => screen.getByTestId<HTMLInputElement>('zinebox-library-search');

describe('LibrarySearchField with its own search echoed back', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('keeps the space when you pause between two words', () => {
    render(<Host />);
    fireEvent.change(box(), { target: { value: 'dark ' } });
    act(() => void vi.advanceTimersByTime(300));
    expect(box().value).toBe('dark ');
  });

  it('empties when the search is cleared from outside', () => {
    render(<Host />);
    fireEvent.change(box(), { target: { value: 'dark ' } });
    act(() => void vi.advanceTimersByTime(300));
    fireEvent.click(screen.getByText('Clear from outside'));
    act(() => void vi.advanceTimersByTime(300));
    expect(box().value).toBe('');
  });
});
