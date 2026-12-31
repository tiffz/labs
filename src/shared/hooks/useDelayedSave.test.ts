// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDelayedSave } from './useDelayedSave';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const start = () => renderHook(() => useDelayedSave(500));

describe('useDelayedSave', () => {
  it('folds quick edits to one row into the last one', async () => {
    const { result } = start();
    const first = vi.fn(async () => {});
    const last = vi.fn(async () => {});
    result.current.saves.schedule('a', first);
    result.current.saves.schedule('a', last);
    await wait(600);
    expect([first, last].map((f) => f.mock.calls.length)).toEqual([0, 1]);
  });

  it('saves at once when the tab is hidden', () => {
    const { result } = start();
    const save = vi.fn(async () => {});
    result.current.saves.schedule('a', save);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('keeps retrying one row while another is edited', async () => {
    const { result } = start();
    const a = vi.fn(async () => {}).mockRejectedValueOnce(new Error('refused'));
    act(() => result.current.saves.schedule('a', a));
    await wait(600);
    expect(result.current.failed).toBe(true);
    act(() => result.current.saves.schedule('b', async () => {}));
    await wait(5000);
    expect(a).toHaveBeenCalledTimes(2);
    expect(result.current.failed).toBe(false);
  });

  it('does not retry a save cancelled while it ran', async () => {
    const { result } = start();
    let refuse = () => {};
    const save = vi.fn(() => new Promise<void>((_, reject) => (refuse = () => reject(new Error('refused')))));
    act(() => result.current.saves.schedule('a', save));
    await wait(600);
    act(() => result.current.saves.cancel('a'));
    refuse();
    await wait(10_000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(result.current.failed).toBe(false);
  });
});
