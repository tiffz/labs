// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useSyncedDraft } from './useSyncedDraft';

const start = () =>
  renderHook(({ saved, id }) => useSyncedDraft(saved, id), { initialProps: { saved: 'one', id: 'a' } });

describe('useSyncedDraft', () => {
  it('follows the saved value until someone edits', () => {
    const view = start();
    view.rerender({ saved: 'two', id: 'a' });
    expect(view.result.current[0]).toBe('two');
  });

  it('keeps typed text when the saved value changes', () => {
    const view = start();
    act(() => view.result.current[1]('typing'));
    view.rerender({ saved: 'two', id: 'a' });
    expect(view.result.current[0]).toBe('typing');
  });

  it('follows again once the typed text has been saved', () => {
    const view = start();
    act(() => view.result.current[1]('typed'));
    view.rerender({ saved: 'typed', id: 'a' });
    view.rerender({ saved: 'from another device', id: 'a' });
    expect(view.result.current[0]).toBe('from another device');
  });

  it('starts over for a different row, even with unsaved text', () => {
    const view = start();
    act(() => view.result.current[1]('typing'));
    view.rerender({ saved: 'other row', id: 'b' });
    expect(view.result.current[0]).toBe('other row');
  });
});
