// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { LABS_CREDITS_HREF } from '../../legal/labsCredits';
import { PlaybackSoundSelect } from './PlaybackSoundSelect';

it('credits the piano recordings where they are chosen', () => {
  render(<PlaybackSoundSelect value="piano" onChange={() => {}} aria-label="Chord sound" />);
  fireEvent.click(screen.getByRole('button', { name: 'Chord sound' }));

  const credit = screen.getByRole('link', { name: /Salamander Grand Piano by Alexander Holm/ });
  expect(credit.getAttribute('href')).toBe(LABS_CREDITS_HREF);
  expect(credit.parentElement?.textContent).toContain('CC BY 3.0');
});
