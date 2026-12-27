// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import StanzaSectionHoverCard from './StanzaSectionHoverCard';

afterEach(cleanup);

function cardStyle(toolbarTop: number): CSSStyleDeclaration {
  render(
    <StanzaSectionHoverCard
      segment={{ id: 'a', index: 0, start: 0, end: 2, label: 'Verse' }}
      position={{ x: 300, toolbarTop, trackBottom: toolbarTop + 100 }}
      draftLabel="Verse"
      onDraftLabelChange={() => undefined}
      onRenameCommit={() => undefined}
      onPointerEnter={() => undefined}
      onPointerLeave={() => undefined}
    />,
  );
  return getComputedStyle(screen.getByLabelText('Name').closest('.stanza-section-hover-card')!);
}

it('ends above the toolbar, so Play stays in reach', () => {
  const style = cardStyle(400);
  expect(style.top).toBe('392px');
  expect(style.transform).toBe('translateY(-100%)');
});

it('starts below the track when the toolbar is near the top of the window', () => {
  const style = cardStyle(100);
  expect(style.top).toBe('208px');
  expect(style.transform).toBe('');
});
