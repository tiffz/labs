// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { loadProgress, subscribeScalesProgressSave } from './progress/store';
import { ScalesProvider, useScales } from './store';

it('reports a practice edit, but not progress that came from Drive, as a local change', () => {
  const { result } = renderHook(() => useScales(), { wrapper: ScalesProvider });
  const onLocalChange = vi.fn();
  const unsubscribe = subscribeScalesProgressSave(onLocalChange);
  try {
    const progress = { ...result.current.state.progress, seenOnboarding: false, exercises: {} };
    act(() => result.current.dispatch({ type: 'REPLACE_PROGRESS_FROM_CLOUD', progress }));
    expect(loadProgress().progressUpdatedAt).toBeTruthy();
    expect(onLocalChange).not.toHaveBeenCalled();

    act(() => result.current.dispatch({ type: 'MARK_ONBOARDING_SEEN' }));
    expect(onLocalChange).toHaveBeenCalled();
  } finally {
    unsubscribe();
  }
});
