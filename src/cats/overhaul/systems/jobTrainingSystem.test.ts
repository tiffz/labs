import { describe, expect, it } from 'vitest';
import { jobData } from '../data/jobData';
import { getPromotionCost } from './jobTrainingSystem';

const costs = (jobId: string, levels: number) =>
  Array.from({ length: levels - 1 }, (_, i) => getPromotionCost(jobId, i + 1)!);

describe('promotions', () => {
  it.each(jobData.map((job) => [job.id, job] as const))(
    'get dearer all the way up in %s, and pay more each time',
    (id, { levels }) => {
      const prices = costs(id, levels.length);
      expect(prices).toEqual([...prices].sort((a, b) => a - b));
      expect(prices.every((price) => price > 0 && Number.isFinite(price))).toBe(
        true
      );
      const pay = levels.map(({ treatsPerSecond }) => treatsPerSecond);
      expect(pay).toEqual([...pay].sort((a, b) => a - b));
      expect(new Set(pay).size).toBe(pay.length);
    }
  );

  it('start within reach of a minute of petting', () => {
    expect(getPromotionCost('box_factory', 1)).toBeLessThanOrEqual(50);
  });

  it('stop at the top, and need a job first', () => {
    expect(getPromotionCost('box_factory', 13)).toBeNull();
    expect(getPromotionCost('box_factory', 0)).toBeNull();
    expect(getPromotionCost('nothing', 1)).toBeNull();
  });
});

// Nothing may run without you until this does.
it('every job pays from the first day', () => {
  for (const { levels } of jobData)
    expect(levels[0].treatsPerSecond).toBeGreaterThan(0);
});
