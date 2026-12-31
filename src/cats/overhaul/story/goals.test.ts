// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { jobData } from '../data/jobData';
import { getMeritUpgradeCost, meritUpgradeData } from '../data/meritUpgradeData';
import { allMilestones } from '../data/milestoneData';
import { thingsData } from '../data/thingsData';
import { createRng } from '../furniture/rng';
import { newGame } from '../game/newGame';
import { SAVE_KEY, loadGame, saveGame } from '../game/save';
import type { GameState } from '../game/types';
import { useAchievementSystem } from '../hooks/useAchievementSystem';
import { useGameStateManager } from '../hooks/useGameStateManager';
import { GameEconomyService } from '../services/GameEconomyService';
import { FIRST_GOAL, REVIEWS_BEFORE_LAST, goalChoices, goalLabel } from './goals';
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
const choose = (play: Play, goal: Goal) =>
  act(() => play.current.updateState((game) => chooseGoal(game, goal)));

/** Any game at all, with every milestone behind you, so only goals pay merits. */
function anyGame(seed: number, reviews: number): GameState {
  const rng = createRng(seed);
  const upTo = (most: number) => rng.int(0, most);
  const isTop = rng.chance(0.2);
  const careers = jobData.slice(0, 1 + upTo(jobData.length - 1));
  const spentMerits = Object.fromEntries(meritUpgradeData.map(({ id, maxLevel }) => [id, rng.chance(0.2) ? maxLevel : upTo(4)]));
  const spent = Object.values(spentMerits).reduce((sum, level) => sum + (level * getMeritUpgradeCost(level)) / 2, 0);
  return atReview(
    reviews,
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

/** Presses anything the shop, the merits and the jobs offer, in no order, with money to spare. Merits stay scarce. */
function pressAnything(play: Play, rng: ReturnType<typeof createRng>) {
  const { currency, purchases, jobs, gameState } = play.current;
  act(() => {
    currency.addLove(1e15);
    currency.addTreats(1e15);
  });
  const box = gameState.items[0];
  const presses = [
    ...thingsData.map(({ id }) => () => purchases.buyThing(id)),
    ...meritUpgradeData.map(({ id }) => () => purchases.buyUpgrade(id)),
    ...gameState.unlockedJobs.map((id) => () => (gameState.jobLevels[id] ? jobs.promoteJob(id) : jobs.interviewForJob(id))),
    ...(box ? [() => purchases.sellItem(box.id)] : []),
  ];
  act(() => void presses[rng.int(0, presses.length - 1)]());
}

/** Touching the cat always counts, so these need no proof. */
const WITH_THE_CAT = ['pets', 'feather', 'nose', 'cheeks'];

describe('every goal on offer', () => {
  const forms = Array.from({ length: REVIEWS_BEFORE_LAST - 1 }, (_, form) => form);
  /** Five games at each form. */
  const gamesAt = (form: number) =>
    [0, 1, 2, 3, 4].map((turn) => {
      const seed = turn * forms.length + form;
      return { seed, game: anyGame(seed, form) };
    });

  it('covers every kind of goal', () => {
    const seen = new Set(forms.flatMap(gamesAt).flatMap(({ game }) => goalChoices(game).map(({ kind }) => kind)));
    expect([...seen].sort()).toEqual([...WITH_THE_CAT, 'promotions', 'job', 'things', 'boxes'].sort());
  });

  it.each(forms)('can be reached after %i reviews, whatever you buy and in whatever order', (form) => {
    for (const { seed, game } of gamesAt(form)) {
      // Love and treats always come in, so any price is only a matter of time.
      const { treatsPerSecond, treatsEaten } = GameEconomyService.calculateEconomy(game);
      expect(treatsPerSecond - treatsEaten).toBeGreaterThan(0);
      for (const goal of goalChoices(game)) {
        if (WITH_THE_CAT.includes(goal.kind)) continue;
        const play = start(game);
        choose(play, goal);
        const rng = createRng(seed);
        for (let i = 0; i < 400 && !canAskCat(play.current.gameState); i++) pressAnything(play, rng);
        expect(canAskCat(play.current.gameState), `game ${seed}: ${JSON.stringify(goal)}`).toBe(true);
      }
    }
  });

  it('is about the cat or the home once every job is at the top', () => {
    const jobLevels = Object.fromEntries(jobData.map(({ id, levels }) => [id, levels.length]));
    const game = atReview(3, { jobLevels, unlockedJobs: Object.keys(jobLevels) });
    expect(goalChoices(game).map(({ kind }) => kind)).toEqual(['cheeks', 'things']);
  });
});

describe('"Start a new job"', () => {
  const nine = (level: number) => Object.fromEntries(jobData.map(({ id }) => [id, level]));

  it('is on offer until you hold every job, and never after', () => {
    for (let reviews = 0; reviews < REVIEWS_BEFORE_LAST; reviews++)
      for (const held of [8, 9]) {
        const jobLevels = Object.fromEntries(Object.entries(nine(1)).slice(0, held));
        const kinds = goalChoices(atReview(reviews, { jobLevels, unlockedJobs: Object.keys(nine(1)) })).map(({ kind }) => kind);
        if (kinds[0] !== 'treats') expect(kinds.includes('job'), `${held} jobs, ${reviews} reviews`).toBe(held === 8);
      }
  });

  it('is done when no job is left to start', () => {
    const { story, ...game } = atReview(7, { jobLevels: nine(1), unlockedJobs: Object.keys(nine(1)) });
    const goal: Goal = { kind: 'job', from: 9, count: 1, reward: 9, done: false };
    expect(canAskCat(start({ ...game, story: { ...story, open: null, goal } }).current.gameState)).toBe(true);
  });
});

describe('a save on a goal that no longer exists', () => {
  beforeEach(() => localStorage.clear());

  it.each(['upgrades', 'save'])('pays what "%s" promised, once, and moves on', (kind) => {
    const { story, ...game } = atReview(7, allMilestonesDone, 4);
    const goal = { kind, from: 7, count: 3, reward: 14, done: false };
    localStorage.setItem(SAVE_KEY, JSON.stringify({ ...game, story: { ...story, open: null, goal } }));
    const play = start(loadGame()!);
    expect(play.current.gameState.story).toMatchObject({ reviews: 7, merits: 18 });
    act(() => play.current.updateState(askCat));
    expect(goalChoices(play.current.gameState)).toHaveLength(3);
    expect(play.current.gameState.story.open).toBe('cat');

    saveGame(play.current.gameState);
    expect(start(loadGame()!).current.gameState.story.merits).toBe(18);
  });

  it.each(['upgrades', 'save'])('does not pay for "%s" again when it was already reached', (kind) => {
    const { story, ...game } = atReview(7, allMilestonesDone, 4);
    const goal = { kind, from: 7, count: 3, reward: 14, done: true };
    localStorage.setItem(SAVE_KEY, JSON.stringify({ ...game, story: { ...story, goal } }));
    expect(start(loadGame()!).current.gameState.story).toMatchObject({ open: 'cat', merits: 4 });
  });
});

describe('the words of a goal', () => {
  const label = (kind: Goal['kind'], count: number, from: number) => goalLabel({ kind, count, from, reward: 1, done: false });

  // Testers owned two boxes and read "Get 2 boxes, 0 / 2".
  it('says "more" when what you own already does not count', () => {
    expect(label('boxes', 2, 2)).toBe('Get 2 more boxes');
    expect(label('boxes', 1, 2)).toBe('Get another box');
    expect(label('things', 3, 1)).toBe('Get 3 more things for the cat');
    expect(label('things', 1, 1)).toBe('Get 1 more thing for the cat');
  });

  it('leaves "more" out when you own none', () => {
    expect(label('boxes', 2, 0)).toBe('Get 2 boxes');
    expect(label('boxes', 1, 0)).toBe('Get a box');
    expect(label('things', 3, 0)).toBe('Get 3 things for the cat');
    expect(label('things', 1, 0)).toBe('Get something for the cat');
  });

  // Twelve clicks with the feather counted three times: only a catch counts.
  it('says what counts with the feather', () => {
    expect(label('feather', 12, 0)).toBe('Let the cat catch the feather 12 times');
  });
});
