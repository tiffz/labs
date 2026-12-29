// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { VisualDevAsset } from '../types';
import { ConceptArtDetailDialog } from './ConceptArtDetailDialog';

const loadBlob = vi.hoisted(() => vi.fn(async () => null));
vi.mock('../db/lyreflyProjectMutations', async (original) => ({
  ...(await original<object>()),
  loadVisualDevBlobUrl: loadBlob,
}));

const asset = { id: 'a1', projectId: 'p1', kind: 'image', title: 'Sketch', markdown: 'saved' } as unknown as VisualDevAsset;
const props = { open: true, onClose: vi.fn(), onNotesCommit: vi.fn(), onRemove: vi.fn() };
const notes = () => screen.getAllByRole<HTMLTextAreaElement>('textbox')[0]!;

describe('ConceptArtDetailDialog notes', () => {
  it('keeps typed notes when the asset list reloads with the same row', () => {
    const view = render(<ConceptArtDetailDialog {...props} asset={asset} />);
    fireEvent.change(notes(), { target: { value: 'saved, and more' } });
    view.rerender(<ConceptArtDetailDialog {...props} asset={{ ...asset }} />);
    expect(notes().value).toBe('saved, and more');
  });

  it('shows the next asset’s own notes', () => {
    const view = render(<ConceptArtDetailDialog {...props} asset={asset} />);
    fireEvent.change(notes(), { target: { value: 'typed' } });
    view.rerender(<ConceptArtDetailDialog {...props} asset={{ ...asset, id: 'a2', markdown: 'second' }} />);
    expect(notes().value).toBe('second');
  });
});
