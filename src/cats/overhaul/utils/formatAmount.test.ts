import { expect, it } from 'vitest';
import { formatAmount, formatPrice } from './formatAmount';

it('shows small amounts in full and big ones in a few characters', () => {
  expect(formatAmount(7.9)).toBe('7');
  expect(formatAmount(999_999)).toBe('999,999');
  expect(formatAmount(1_239_999)).toBe('1.23M');
  expect(formatAmount(5e12)).toBe('5T');
});

it('never makes a price look affordable before it is', () => {
  expect(formatPrice(1_231_000)).toBe('1.24M');
  expect(formatAmount(1_230_999)).toBe('1.23M');
});
