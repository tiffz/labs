import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  calculateInterviewCost,
  canAffordInterview,
  performInterview,
  getInterviewConfig
} from './interviewSystem';
import { jobData } from '../data/jobData';

describe('Interview System', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('Interview Cost Calculation', () => {
    it('calculates base interview cost correctly', () => {
      const cost = calculateInterviewCost('box_factory');
      expect(cost).toBe(5);
    });

    it('uses default config for unknown job types', () => {
      const cost = calculateInterviewCost('unknown_job');
      expect(cost).toBe(15); // Default base cost (updated for gentler early game progression)
    });
  });

  describe('Interview Affordability', () => {
    it('returns true when player has enough love', () => {
      const canAfford = canAffordInterview(5, 'box_factory');
      expect(canAfford).toBe(true);
    });

    it('returns false when player does not have enough love', () => {
      const canAfford = canAffordInterview(2, 'box_factory');
      expect(canAfford).toBe(false);
    });
  });

  describe('Interview Performance', () => {
    it('returns interview result with success or failure', () => {
      const result = performInterview('box_factory', 0);
      
      expect(result).toHaveProperty('success');
      expect(result).toHaveProperty('message');
      expect(result).toHaveProperty('loveCost');
      expect(typeof result.success).toBe('boolean');
      expect(typeof result.message).toBe('string');
      expect(result.loveCost).toBe(5);
    });
  });

  describe('Job Configuration', () => {
    it('returns correct config for known job', () => {
      const config = getInterviewConfig('box_factory');
      expect(config).toHaveProperty('baseLoveCost');
      expect(config).toHaveProperty('successRate');
      expect(config.baseLoveCost).toBe(5);
      expect(config.successRate).toBe(1);
    });

    it('returns default config for unknown job', () => {
      const config = getInterviewConfig('unknown_job');
      expect(config.baseLoveCost).toBe(15); // Updated default base cost for gentler early game progression
      expect(config.successRate).toBe(0.18);
    });
  });

  describe('System Integration', () => {
    it('maintains consistency between cost calculation and affordability check', () => {
      const love = 5;
      const jobId = 'box_factory';
      
      const cost = calculateInterviewCost(jobId);
      const canAfford = canAffordInterview(love, jobId);
      
      expect(canAfford).toBe(love >= cost);
    });
  });

  describe('Edge Cases', () => {
    it('handles zero love correctly', () => {
      const canAfford = canAffordInterview(0, 'box_factory');
      expect(canAfford).toBe(false);
    });

    it('handles exact love amount needed', () => {
      const cost = calculateInterviewCost('box_factory');
      const canAfford = canAffordInterview(cost, 'box_factory');
      expect(canAfford).toBe(true);
    });
  });

  it('costs what the button says, however often they turn you down', () => {
    for (const { id } of jobData)
      for (let run = 0; run < 50; run++) {
        let paid = 0;
        for (let rejections = 0; ; rejections++) {
          const { success, loveCost } = performInterview(id, rejections);
          paid += loveCost;
          if (success) break;
        }
        expect(paid, id).toBe(calculateInterviewCost(id));
      }
    expect(canAffordInterview(0, 'chef', 1)).toBe(true);
  });

  it('gives a reason short enough for one line of the card, and none when you are hired', () => {
    const reasons = Array.from({ length: 200 }, () => performInterview('box_factory', 0).message!);
    expect(new Set(reasons).size).toBeGreaterThan(10);
    for (const reason of reasons) expect(reason.length).toBeLessThan(40);
    expect(performInterview('box_factory', 2).message).toBeUndefined();
  });

  // Three of three testers noticed the same line again.
  it('tells you every reason once before one comes back, whichever job turns you down', async () => {
    vi.resetModules();
    const { performInterview: ask } = await import('./interviewSystem');
    const jobs = ['box_factory', 'chef', 'artist'];
    for (let round = 0; round < 3; round++) {
      // No luck, so nobody hires you.
      vi.spyOn(Math, 'random').mockReturnValue(0.99);
      const heard = Array.from(
        { length: 18 },
        (_, i) => ask(jobs[i % 3], i % 2).message
      );
      expect(new Set(heard).size).toBe(18);
    }
    vi.restoreAllMocks();
  });

  describe('luck', () => {
    it('always turns you down twice for your first job', () => {
      const tries = Array.from({ length: 100 }, (_, i) => performInterview('box_factory', i % 2));
      expect(tries.some(({ success }) => success)).toBe(false);
    });

    it('always gives you your first job on the third try', () => {
      for (let i = 0; i < 50; i++) expect(performInterview('box_factory', 2).success).toBe(true);
    });

    it('never turns you down more than 3 times', () => {
      expect(performInterview('entrepreneur', 3).success).toBe(true);
    });

    it('does not give the same reason twice in a row', () => {
      const { message } = performInterview('box_factory', 0);
      for (let i = 0; i < 100; i++)
        expect(performInterview('box_factory', 0, message).message).not.toBe(message);
    });
  });
});
