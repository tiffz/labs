// @vitest-environment jsdom
import { appendFileSync } from 'node:fs';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getAvailableMeritPoints,
  getMeritUpgradeCost,
  meritUpgradeData,
} from '../data/meritUpgradeData';
import { getThingPrice, thingsData } from '../data/thingsData';
import { newGame } from '../game/newGame';
import { useAchievementSystem } from '../hooks/useAchievementSystem';
import { useGameStateManager } from '../hooks/useGameStateManager';
import { GameEconomyService } from '../services/GameEconomyService';
import { calculateInterviewCost } from '../systems/interviewSystem';
import { getPromotionCost } from '../systems/jobTrainingSystem';
import { calculateFinalLoveGain } from '../systems/lovePerInteractionSystem';
import {
  askCat,
  canAskCat,
  chooseGoal,
  finish,
  countPet,
  isRevealed,
} from './progress';
import { goalChoices } from './goals';
import { useStory } from './useStory';

const quiet = () => {};

/** The real game without the room: the same hooks App uses. */
function useGame() {
  const manager = useGameStateManager({ initialState: newGame() });
  useAchievementSystem(manager.gameState, manager.updateState, quiet);
  useStory(manager.gameState, manager.updateState);
  return manager;
}

/**
 * Plays second by second: pets, takes at most one other action a second, and buys the cheapest
 * thing it can. Returns when each moment came, in seconds.
 */
function play(petsPerSecond: number, minutes: number) {
  const { result, unmount } = renderHook(useGame);
  const game = () => result.current.gameState;
  const moments: Record<string, number> = {};
  let lastAction = 0;
  let longestWait = 0;

  /** One action, or false when there is nothing to do but pet. */
  const step = (): boolean => {
    const { jobs, purchases, updateState } = result.current;
    const now = game();
    if (now.story.open) {
      updateState((g) =>
        g.story.open === 'cat'
          ? // A different kind of goal each time.
            ((goals) => chooseGoal(g, goals[g.story.reviews % goals.length]))(goalChoices(g))
          : finish(g)
      );
      return true;
    }
    if (canAskCat(now)) {
      updateState(askCat);
      return true;
    }
    if (isRevealed.merits(now)) {
      const points = getAvailableMeritPoints(now.earnedMerits, now.spentMerits, now.story.merits);
      const merit = meritUpgradeData.find(
        ({ id, maxLevel }) =>
          (now.spentMerits[id] ?? 0) < maxLevel &&
          getMeritUpgradeCost(now.spentMerits[id] ?? 0) <= points
      );
      if (merit) return purchases.buyUpgrade(merit.id);
    }
    if (isRevealed.things(now)) {
      // What the shop offers: no feeder without a bowl, no bowl for a full cat.
      const { isCatFull } = GameEconomyService.calculateEconomy(now);
      const [cheapest] = thingsData
        .filter(({ effectType }) =>
          effectType === 'treat_consumption_rate'
            ? !isCatFull
            : effectType === 'auto_love_rate' ||
              now.thingQuantities.ceramic_bowl > 0
        )
        .map((thing) => ({
          id: thing.id,
          price: getThingPrice(thing, now.thingQuantities[thing.id] ?? 0),
        }))
        .sort((a, b) => a.price - b.price);
      // Someone saving up only buys what barely dents it.
      const isSaving = ['save', 'treats'].includes(now.story.goal.kind) && !now.story.goal.done;
      if (now.treats >= cheapest.price * (isSaving ? 10 : 1)) {
        purchases.buyThing(cheapest.id);
        return true;
      }
    }
    for (const id of [...now.unlockedJobs].reverse()) {
      const level = now.jobLevels[id] ?? 0;
      if (level === 0) {
        if (now.love < calculateInterviewCost(id)) continue;
        jobs.interviewForJob(id);
        return true;
      }
      const cost = getPromotionCost(id, level);
      if (cost !== null && now.love >= cost) return jobs.promoteJob(id);
    }
    return false;
  };

  for (let second = 1; second <= minutes * 60; second++) {
    for (let pet = 0; pet < petsPerSecond; pet++)
      act(() => {
        const economy = GameEconomyService.calculateEconomy(game());
        result.current.currency.addLove(
          calculateFinalLoveGain(
            economy.baseLovePerInteraction,
            'petting',
            2,
            economy.meritMultipliers
          )
        );
        result.current.updateState(countPet);
      });
    let acted = false;
    act(() => {
      acted = step();
    });
    // One hand on the toy or the face, when that is the goal.
    const { goal } = game().story;
    act(() => {
      if (goal.kind === 'feather' && second % 5 === 0)
        document.dispatchEvent(new CustomEvent('cat-pounce-complete'));
      if (goal.kind === 'nose' || goal.kind === 'cheeks')
        result.current.updateState((g) => ({
          ...g,
          specialActions: {
            ...g.specialActions,
            noseClicks: g.specialActions.noseClicks + 1,
            cheekPets: g.specialActions.cheekPets + 1,
          },
        }));
    });
    if (acted) {
      longestWait = Math.max(longestWait, second - lastAction);
      lastAction = second;
    }
    act(() => {
      result.current.currency.applyPassiveIncome(1);
    });
    act(() => {
      vi.advanceTimersByTime(100);
    });
    const { story, jobLevels } = game();
    for (const id of story.told) moments[id] ??= second;
    // Love arrives without a hand on the cat.
    if (GameEconomyService.calculateEconomy(game()).lovePerSecond > 0)
      moments.automatic ??= second;
    if (story.goal.kind === 'treats') moments.last ??= second;
    if (story.finished) moments.finished ??= second;
    if (story.reviews > 0) moments[`meets-${story.reviews}`] ??= second;
    if (jobLevels.box_factory)
      moments[`level-${jobLevels.box_factory}`] ??= second;
    if (jobLevels.software_developer)
      moments[`dev-${jobLevels.software_developer}`] ??= second;
  }
  const end = game();
  unmount();
  return { moments, end, longestWait };
}

/** Repeatable luck. */
function seedLuck(seed: number) {
  let state = seed;
  vi.spyOn(Math, 'random').mockImplementation(() => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  });
}

describe('a first session', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // Gentle and brisk players, 25 minutes each. SHOW_PACING=<file> writes down when everything came.
  it.each([
    [1, 1],
    [1, 2],
    [2, 1],
    [2, 2],
  ])('paces the story (%i pets a second, luck %i)', (petsPerSecond, seed) => {
    seedLuck(seed);
    const { moments, end, longestWait } = play(petsPerSecond, 25);
    if (process.env.SHOW_PACING)
      appendFileSync(
        process.env.SHOW_PACING,
        `${JSON.stringify({ petsPerSecond, longestWait, moments, end })}\n`
      );

    // The owner got stuck: "the game is too slow to start the automation loop".
    expect(moments.hired).toBeLessThan(30);
    expect(moments.automatic).toBeLessThan(75);
    expect(moments['meets-1']).toBeGreaterThan(25);
    expect(moments['meets-1']).toBeLessThan(180);
    // A goal every few minutes, with the last one still ahead.
    expect(end.story.reviews).toBeGreaterThanOrEqual(5);
    expect(end.story.finished).toBe(false);
    const reviews = [0, ...Array.from({ length: end.story.reviews }, (_, i) => moments[`meets-${i + 1}`])];
    expect(Math.max(...reviews.slice(1).map((at, i) => at - reviews[i]))).toBeLessThan(420);
    expect(moments.keyboard).toBeLessThan(900);
    expect(end.love).toBeLessThan(1e8);
    // Always something new to do before long.
    expect(longestWait).toBeLessThan(120);
  });

  // The plan is a story you finish in about an hour.
  it('reaches the ending', { timeout: 30_000 }, () => {
    seedLuck(1);
    const { moments, longestWait } = play(1, 60);
    expect(moments.finished).toBeGreaterThan(35 * 60);
    expect(moments.finished).toBeLessThan(55 * 60);
    // Saving up is the last goal, so waiting is the point.
    expect(longestWait).toBeLessThan(600);
  });
});
