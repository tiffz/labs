// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { expect, it, vi } from 'vitest';
import { DEFAULT_SECTIONS } from '../utils/wordsAppDefaults';
import WordsSectionCard from './WordsSectionCard';

type CardProps = ComponentProps<typeof WordsSectionCard>;
const moving = { ...DEFAULT_SECTIONS[0]!, id: 'moving' };
const other = { ...DEFAULT_SECTIONS[0]!, id: 'other' };

/** The card for `moving`, with only what its section tools read. */
const card = (sections: CardProps['sections'], onMoveUp: () => void) => (
  <WordsSectionCard
    {...({
      section: moving,
      sections,
      sectionDisplayName: 'Verse',
      effectiveLyrics: '',
      randomizeAnchorEl: null,
      chorusLinkAnchorEl: null,
      onMoveUp,
    } as unknown as CardProps)}
  />
);

it('shows a move that can do nothing as off, and keeps the focus there', () => {
  const onMoveUp = vi.fn();
  const { rerender } = render(card([other, moving], onMoveUp));
  const up = screen.getByRole('button', { name: 'Move Verse up' });
  const down = screen.getByRole('button', { name: 'Move Verse down' });
  expect(up).toHaveAttribute('aria-disabled', 'false');
  expect(down).toHaveAttribute('aria-disabled', 'true');

  up.focus();
  fireEvent.click(up);
  expect(onMoveUp).toHaveBeenCalledOnce();
  rerender(card([moving, other], onMoveUp));
  expect(up).toHaveAttribute('aria-disabled', 'true');
  expect(up).toHaveFocus();
  fireEvent.click(up);
  expect(onMoveUp).toHaveBeenCalledOnce();
});
