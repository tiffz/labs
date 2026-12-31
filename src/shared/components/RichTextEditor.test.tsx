// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { RichTextEditor } from './RichTextEditor';

it('reports no change when it opens or becomes read-only, because nobody has typed', async () => {
  const onChange = vi.fn();
  const field = (readOnly: boolean) => (
    <RichTextEditor aria-label="Answer" value="Saved as plain text" onChange={onChange} readOnly={readOnly} />
  );
  const { rerender } = render(field(false));
  await screen.findByLabelText('Answer');
  await act(async () => rerender(field(true)));
  await act(async () => rerender(field(false)));

  expect(onChange).not.toHaveBeenCalled();
});
