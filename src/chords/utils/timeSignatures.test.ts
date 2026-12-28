import { describe, expect, it } from 'vitest';
import { getCompatibleStylingStrategies } from './stylingCompatibility';
import {
  AVAILABLE_TIME_SIGNATURES,
  timeSignatureChange,
  timeSignatureRandomChange,
} from './timeSignatures';

const label = ({ numerator, denominator }: { numerator: number; denominator: number }) =>
  `${numerator}/${denominator}`;

describe('time signatures', () => {
  it('lists each one once, quarters before eighths', () => {
    expect(AVAILABLE_TIME_SIGNATURES.map(label)).toEqual([
      '2/4',
      '3/4',
      '4/4',
      '6/8',
      '12/8',
    ]);
  });

  it('keeps the styling when it fits the new meter, and swaps it when it does not', () => {
    for (const from of AVAILABLE_TIME_SIGNATURES) {
      for (const stylingStrategy of getCompatibleStylingStrategies(from)) {
        for (const to of AVAILABLE_TIME_SIGNATURES) {
          const next = timeSignatureChange({ stylingStrategy }, to);
          const fits = getCompatibleStylingStrategies(to);
          expect(next.timeSignature).toEqual(to);
          expect(fits).toContain(next.stylingStrategy);
          if (fits.includes(stylingStrategy)) {
            expect(next.stylingStrategy).toBe(stylingStrategy);
          }
        }
      }
    }
  });

  it('never breaks a locked styling when it picks a random meter', () => {
    for (const ts of AVAILABLE_TIME_SIGNATURES) {
      for (const stylingStrategy of getCompatibleStylingStrategies(ts)) {
        for (let i = 0; i < 20; i += 1) {
          expect(
            timeSignatureRandomChange({ stylingStrategy }, { stylingStrategy: true })
              .stylingStrategy
          ).toBe(stylingStrategy);
        }
      }
    }
  });
});
