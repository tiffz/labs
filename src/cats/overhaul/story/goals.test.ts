// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { jobData } from '../data/jobData';
import { getMeritUpgradeCost, meritUpgradeData } from '../data/meritUpgradeData';
import { allMilestones } from '../data/milestoneData';
import { thingsData } from '../data/thingsData';
import { createRng } from '../furniture/rng';
import { newGame } from '../game/newGame';
import { loadGame, saveGame } from '../game/save';
import type { GameState } from '../game/types';
import { useAchievementSystem } from '../hooks/useAchievementSystem';
import { useGameStateManager } from '../hooks/useGameStateManager';
import { GameEconomyService } from '../services/GameEconomyService';
import { FIRST_GOAL, REVIEWS_BEFORE_LAST, goalChoices } from './goals';
import { askCat, canAskCat, chooseGoal } from './progress';
import type { Goal } from './types';
import { useStory } from './useStory';

const quiet = () => {};
const allMilestonesDone = { earnedMerits: allMilestones.map(({ id }) => id) };

/** The real rules, starting from this game. */
const start = (initialState: GameState) =>
  renderHook(() => {
    const manager = useGameStateManager({ initialState });
    useAchievementSystem(manager.gameState, manager.updateState, quiet);
    useStory(manager.gameState, manager.updateState);
    return manager;
  }).result;
type Play = ReturnType<typeof start>;

/** A form is on the floor, after this many reviews. */
const atReview = (reviews: number, changes: Partial<GameState>, merits = 0): GameState => {
  const game = { ...newGame(), jobLevels: { box_factory: 1 }, ...changes };
  return askCat({ ...game, story: { ...game.story, pets: 100, reviews, merits, goal: { ...FIRST_GOAL, done: true } } });
};
const offered = ({ current }: Play, kind: Goal['kind']) =>
  goalChoices(current.gameState).find((goal) => goal.kind === kind);
const choose = (play: Play, goal: Goal) =>
  act(() => play.current.updateState((game) => chooseGoal(game, goal)));

/** Buys the dearest upgrade you can afford, again and again, which is not how a goal is worked out. */
function spendOnTheDearest(play: Play) {
  const levelOf = (id: string) => play.current.gameState.spentMerits[id] ?? 0;
  for (let bought = true; bought && !canAskCat(play.current.gameState); ) {
    bought = false;
    for (const { id } of [...meritUpgradeData].sort((a, b) => levelOf(b.id) - levelOf(a.id))) {
      act(() => { bought = play.current.purchases.buyUpgrade(id); });
      if (bought) break;
    }
  }
}

describe('Buy N merit upgrades', () => {
  beforeEach(() => localStorage.clear());

  // Four merits buy three upgrades at 1 each, or one more level of your favourite at 4.
  const favourite = { spentMerits: { love_per_pet_multiplier: 3 } };

  it('is reached when your merits run out, however you spent them', () => {
    const play = start(atReview(1, favourite, 10));
    choose(play, offered(play, 'upgrades')!);
    expect(play.current.gameState.story.goal.count).toBe(3);
    spendOnTheDearest(play);
    expect(play.current.gameState.spentMerits).not.toEqual(favourite.spentMerits);
    expect(canAskCat(play.current.gameState)).toBe(true);
  });

  it('is not reached while you can still buy one', () => {
    const play = start(atReview(1, favourite, 10));
    choose(play, offered(play, 'upgrades')!);
    act(() => { play.current.purchases.buyUpgrade('job_treats_multiplier'); });
    expect(canAskCat(play.current.gameState)).toBe(false);
  });

  it('is never offered when you can buy none', () => {
    expect(offered(start(atReview(1, favourite, 6)), 'upgrades')).toBeUndefined();
    const maxed = Object.fromEntries(meritUpgradeData.map(({ id, maxLevel }) => [id, maxLevel]));
    expect(offered(start(atReview(1, { spentMerits: maxed }, 900)), 'upgrades')).toBeUndefined();
  });

  it('lets go of a save that was already stuck', () => {
    const goal: Goal = { kind: 'upgrades', from: 7, count: 3, reward: 2, done: false };
    // Every milestone is behind it, and all 20 merits are spent.
    const game = atReview(1, { ...allMilestonesDone, spentMerits: { love_per_pet_multiplier: 4, job_treats_multiplier: 4 } }, 1);
    saveGame({ ...game, story: { ...game.story, open: null, goal } });
    const play = start(loadGame()!);
    expect(canAskCat(play.current.gameState)).toBe(true);
  });
});

/** Any game at all, with every milestone behind you, so only goals pay merits. */
function anyGame(seed: number): GameState {
  const rng = createRng(seed);
  const upTo = (most: number) => rng.int(0, most);
  const isTop = rng.chance(0.2);
  const careers = jobData.slice(0, 1 + upTo(jobData.length - 1));
  const spentMerits = Object.fromEntries(meritUpgradeData.map(({ id, maxLevel }) => [id, rng.chance(0.2) ? maxLevel : upTo(4)]));
  const spent = Object.values(spentMerits).reduce((sum, level) => sum + (level * getMeritUpgradeCost(level)) / 2, 0);
  return atReview(
    upTo(REVIEWS_BEFORE_LAST - 2),
    {
      love: 10 ** upTo(6),
      treats: 10 ** upTo(6),
      unlockedJobs: careers.map(({ id }) => id),
      jobLevels: Object.fromEntries((careers.length > 1 && rng.chance(0.2) ? careers.slice(0, -1) : careers).map(({ id, levels }) => [id, isTop ? levels.length : 1 + upTo(levels.length - 1)])),
      thingQuantities: Object.fromEntries(thingsData.map(({ id }) => [id, upTo(5)])),
      spentMerits,
      ...allMilestonesDone,
    },
    Math.max(0, spent - allMilestones.length) + upTo(8)
  );
}

/** Goes after a goal the clumsy way. Touching the cat always counts, so those goals need no proof. */
const CLUMSY: Partial<Record<Goal['kind'], (play: Play) => void>> = {
  upgrades: spendOnTheDearest,
  promotions: (play) => {
    // The dearest career first.
    for (const { id, levels } of [...jobData].reverse())
      for (let i = 0; i < levels.length && !canAskCat(play.current.gameState); i++)
        act(() => { play.current.jobs.promoteJob(id); });
  },
  job: (play) => {
    for (const { id } of jobData)
      for (let i = 0; i < 4; i++) act(() => { play.current.jobs.interviewForJob(id); });
  },
  things: (play) => {
    for (let i = 0; i < 8; i++) act(() => play.current.purchases.buyThing('ceramic_bowl'));
  },
  boxes: (play) => {
    // Sells what it owns first.
    for (const { id } of play.current.gameState.items) act(() => play.current.purchases.sellItem(id));
    for (let i = 0; i < 20; i++) act(() => play.current.purchases.buyThing('cardboard_box'));
  },
};

describe('every goal on offer', () => {
  it('can be reached, however clumsily you go about it', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 60; seed++) {
      const game = anyGame(seed);
      // Love and treats always come in, so any price is only a matter of time.
      const { treatsPerSecond, treatsEaten } = GameEconomyService.calculateEconomy(game);
      expect(treatsPerSecond - treatsEaten).toBeGreaterThan(0);
      for (const goal of goalChoices(game)) {
        seen.add(goal.kind);
        const goAfter = CLUMSY[goal.kind];
        if (!goAfter) continue;
        const play = start(game);
        choose(play, goal);
        if (goal.kind !== 'upgrades') act(() => {
          play.current.currency.addLove(1e15);
          play.current.currency.addTreats(1e15);
        });
        goAfter(play);
        expect(canAskCat(play.current.gameState), `game ${seed}: ${JSON.stringify(goal)}`).toBe(true);
      }
    }
    expect([...seen]).toEqual(expect.arrayContaining([...Object.keys(CLUMSY), 'save']));
  });
});
