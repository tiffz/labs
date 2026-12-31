// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LabsUndoProvider } from '../../shared/undo/LabsUndoContext';
import type { GesturePack } from '../types';
import { updatePackMetadataUndoable } from '../undo/gestureUndoableMutations';
import InlinePackTags from './InlinePackTags';

vi.mock('../undo/gestureUndoableMutations', () => ({
  updatePackMetadataUndoable: vi.fn(async () => ({ updated: {}, commit: null })),
}));

afterEach(() => vi.clearAllMocks());

const PACK = { id: 'pack-1', name: 'Hands', tags: ['hands', 'feet'] } as unknown as GesturePack;

describe('InlinePackTags', () => {
  it('saves a tag change when the card goes away before the wait ends', () => {
    const { unmount } = render(<InlinePackTags pack={PACK} allTags={[]} />, { wrapper: LabsUndoProvider });
    fireEvent.click(screen.getByRole('button', { name: 'Remove tag feet' }));
    expect(updatePackMetadataUndoable).not.toHaveBeenCalled();
    unmount();
    expect(updatePackMetadataUndoable).toHaveBeenCalledWith(null, 'pack-1', { tags: ['hands'] });
  });
});
