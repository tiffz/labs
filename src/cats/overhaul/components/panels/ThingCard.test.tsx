// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { thingsData } from '../../data/thingsData';
import ThingCard from './ThingCard';

// The card said "Enough bowls for now", and its hint "One more: +0 love/sec".
it('a thing you cannot use promises nothing', () => {
  const thing = thingsData.find(({ id }) => id === 'ceramic_bowl')!;
  const { container } = render(
    <ThingCard thing={thing} quantity={1} currentTreats={1e6} adds={0} boost={1} useless="Enough bowls for now" onPurchase={() => {}} />
  );
  fireEvent.pointerEnter(container.firstElementChild!);
  expect(screen.getAllByText('Enough bowls for now').length).toBe(2);
  expect(screen.queryByText(/One more/)).toBeNull();
});
