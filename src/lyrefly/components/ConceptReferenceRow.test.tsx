// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { VisualDevAsset } from '../types';
import { ConceptReferenceRow } from './ConceptReferenceRow';

const asset = {
  id: 'a1',
  projectId: 'p1',
  kind: 'note',
  title: 'Old label',
  markdown: '',
} as unknown as VisualDevAsset;

const note = () => screen.getByPlaceholderText<HTMLTextAreaElement>('Note (optional)');
const label = () => screen.getByLabelText<HTMLInputElement>('Reference label');

describe('ConceptReferenceRow drafts', () => {
  it('keeps a half-typed note when the label save lands', () => {
    const onChange = vi.fn();
    const view = render(<ConceptReferenceRow asset={asset} onChange={onChange} onRemove={vi.fn()} />);
    fireEvent.change(label(), { target: { value: 'New label' } });
    fireEvent.blur(label());
    const saved = onChange.mock.calls[0]![1] as VisualDevAsset;
    fireEvent.change(note(), { target: { value: 'half a thought' } });
    // The save reaches IndexedDB and the live query hands back the row.
    view.rerender(<ConceptReferenceRow asset={{ ...saved }} onChange={onChange} onRemove={vi.fn()} />);
    expect(note().value).toBe('half a thought');
    expect(label().value).toBe('New label');
  });

  it('still shows a change made elsewhere when nothing is being typed', () => {
    const view = render(<ConceptReferenceRow asset={asset} onChange={vi.fn()} onRemove={vi.fn()} />);
    view.rerender(
      <ConceptReferenceRow asset={{ ...asset, title: 'From my phone' }} onChange={vi.fn()} onRemove={vi.fn()} />,
    );
    expect(label().value).toBe('From my phone');
  });
});
