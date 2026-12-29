import { describe, expect, it } from 'vitest';
import { newGame } from '../game/newGame';
import type { GameState } from '../game/types';
import { GameEconomyService } from './GameEconomyService';

const game = (changes: Partial<GameState> = {}): GameState => ({
  ...newGame(),
  jobLevels: { box_factory: 4 },
  thingQuantities: { ceramic_bowl: 1, cardboard_box: 2 },
  ...changes,
});
const economy = (changes?: Partial<GameState>) =>
  GameEconomyService.calculateEconomy(game(changes));

describe('GameEconomyService', () => {
  // Three of the six merits once took your points and did nothing.
  it.each([
    ['job_treats_multiplier', 'treatsPerSecond'],
    ['furniture_love_multiplier', 'autoLovePerSecond'],
    ['feeding_effect_multiplier', 'loveMultiplier'],
  ] as const)('%s raises %s', (merit, stat) => {
    expect(economy({ spentMerits: { [merit]: 1 } })[stat]).toBeGreaterThan(
      economy()[stat]
    );
  });

  it('lets you save up however many bowls you own', () => {
    const hungry = game({ thingQuantities: { ceramic_bowl: 50 } });
    const { finalTreats } = GameEconomyService.calculatePassiveIncomeFromState(
      hungry,
      1
    );
    expect(finalTreats).toBeGreaterThan(0);
  });

  it('knows when another bowl would do nothing', () => {
    expect(economy({ thingQuantities: { ceramic_bowl: 1 } }).isCatFull).toBe(
      false
    );
    const full = economy({ thingQuantities: { ceramic_bowl: 3 } });
    expect(full.isCatFull).toBe(true);
    expect(
      economy({ thingQuantities: { ceramic_bowl: 4 } }).lovePerSecond
    ).toBe(full.lovePerSecond);
  });
});
