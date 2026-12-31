// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import SimpleVexFlowNote from './SimpleVexFlowNote';

vi.mock('../../shared/notation/useVexFlowMusicFontReady', () => ({
  useVexFlowMusicFontReady: () => true,
}));

it('keeps its drawing through a render that changes nothing, so a click on it counts', () => {
  // Pressing a palette button renders the palette. Drawn again, the notes under the pointer were
  // gone by the release, and the browser sent no click.
  const { container, rerender } = render(<SimpleVexFlowNote pattern="D-T-" />);
  const drawn = container.querySelector('svg');
  expect(drawn).not.toBeNull();
  rerender(<SimpleVexFlowNote pattern="D-T-" />);
  expect(container.querySelector('svg')).toBe(drawn);
});
