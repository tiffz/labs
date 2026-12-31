// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameState } from '../game/types';

/** The game as it loads at an address. */
async function open(address: string) {
  window.history.replaceState(null, '', address);
  vi.resetModules();
  const [script, prices, jobs, start, progress, goals, save, economy, manager] = await Promise.all([
    import('./script'),
    import('../systems/jobTrainingSystem'),
    import('../data/jobData'),
    import('../game/newGame'),
    import('./progress'),
    import('./goals'),
    import('../game/save'),
    import('../services/GameEconomyService'),
    import('../hooks/useGameStateManager'),
  ]);
  return { ...script, ...prices, ...jobs, ...start, ...progress, ...goals, ...save, ...economy, ...manager };
}
type Game = Awaited<ReturnType<typeof open>>;

const TODAY = '/cats/overhaul/';
const PROPOSAL = '/cats/overhaul/?try=rules';

/** Someone some way in, with a few of everything. */
const midway = ({ newGame, jobData }: Game, change: Partial<GameState> = {}): GameState => ({
  ...newGame(),
  love: 5000,
  treats: 900,
  unlockedJobs: jobData.map(({ id }) => id),
  jobLevels: { box_factory: 6, software_developer: 2 },
  thingQuantities: { ceramic_bowl: 3, slow_feeder: 2, cardboard_box: 4, heated_bed: 1 },
  ...change,
});

beforeEach(() => localStorage.clear());
afterEach(cleanup);

it('is the same game as ever without the address', async () => {
  const game = await open(TODAY);
  const { jobData, getPromotionCost, BEATS, newGame, goalChoices, SAVE_KEY, GameEconomyService } = game;
  const story = newGame().story;
  const all = JSON.stringify([
    SAVE_KEY,
    newGame(),
    jobData.map(({ id, levels }) => levels.map((_, i) => getPromotionCost(id, i + 1))),
    // Every line, and the first job level that sets each off.
    BEATS.map(({ id, say, when }) => [
      id,
      say,
      jobData.map((job) => job.levels.findIndex((_, i) => when({ ...newGame(), jobLevels: { [job.id]: i + 1 } }))),
    ]),
    [0, 1, 3, 5, 9].map((ceramic_bowl) =>
      GameEconomyService.calculateEconomy(midway(game, { thingQuantities: { ceramic_bowl, slow_feeder: 2, cardboard_box: 4 } }))
    ),
    Array.from({ length: 15 }, (_, reviews) => goalChoices(midway(game, { story: { ...story, reviews } }))),
    Array.from({ length: 6 }, (_, reviews) =>
      goalChoices(midway(game, { unlockedJobs: ['box_factory', 'software_developer'], story: { ...story, reviews } }))
    ),
    goalChoices(midway(game, { jobLevels: { entrepreneur: 1 } })),
  ]);
  // Taken from the game as it was before the proposal. Change it only when the game itself changes.
  expect(createHash('sha256').update(all).digest('hex').slice(0, 16)).toBe('179f1faf205755ef');
});

const levelThatOpensTheNextJob = async (address: string) => {
  const { useGameStateManager, newGame } = await open(address);
  const { result } = renderHook(() =>
    useGameStateManager({ initialState: { ...newGame(), love: 1e9, jobLevels: { box_factory: 1 } } })
  );
  while (!result.current.gameState.unlockedJobs.includes('software_developer'))
    act(() => void result.current.jobs.promoteJob('box_factory'));
  return result.current.gameState.jobLevels.box_factory;
};

it('opens the next job at level 5 today, and at level 3 in the proposal', async () => {
  expect(await levelThatOpensTheNextJob(TODAY)).toBe(5);
  expect(await levelThatOpensTheNextJob(PROPOSAL)).toBe(3);
});

describe('?try=rules', () => {
  it('never touches the save of the real game', async () => {
    const today = await open(TODAY);
    today.saveGame({ ...today.newGame(), love: 7 });
    const rules = await open(PROPOSAL);
    expect(rules.loadGame()).toBeNull();
    rules.saveGame({ ...rules.newGame(), love: 99, treatsEarned: 12 });
    expect(rules.loadGame()).toMatchObject({ love: 99, treatsEarned: 12 });
    expect((await open(TODAY)).loadGame()).toEqual({ ...today.newGame(), love: 7 });
  });

  it('feeds the cat a tenth of your pay for each bowl, up to half', async () => {
    const game = await open(PROPOSAL);
    const eaten = (ceramic_bowl: number) => {
      const economy = game.GameEconomyService.calculateEconomy(midway(game, { thingQuantities: { ceramic_bowl } }));
      return economy.treatsEaten / economy.treatsPerSecond;
    };
    [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.5].forEach((share, bowls) => expect(eaten(bowls)).toBeCloseTo(share));
  });

  it('feeds it something on the first day', async () => {
    const game = await open(PROPOSAL);
    const { treatsEaten, treatsPerSecond } = game.GameEconomyService.calculateEconomy(
      midway(game, { jobLevels: { box_factory: 1 }, thingQuantities: { ceramic_bowl: 1 } })
    );
    expect(treatsEaten).toBe(Math.min(1, treatsPerSecond / 2));
  });

  it('does not sell a bowl that would add nothing', async () => {
    const game = await open(PROPOSAL);
    for (const pay of [1, 2, 3, 6])
      for (let ceramic_bowl = 0; ceramic_bowl < 8; ceramic_bowl++) {
        const now = midway(game, { jobLevels: { box_factory: pay }, thingQuantities: { ceramic_bowl } });
        const adds = game.GameEconomyService.loveFromOneMore(now, 'ceramic_bowl')!;
        expect(game.GameEconomyService.calculateEconomy(now).isCatFull, `${pay} ${ceramic_bowl}`).toBe(adds <= 0);
      }
  });

  it.each([true, false])('shows a price on a bowl only while it is for sale: %s', async (isForSale) => {
    const game = await open(PROPOSAL);
    const { default: ThingsPanel } = await import('../components/panels/ThingsPanel');
    const now = midway(game, { jobLevels: { box_factory: isForSale ? 13 : 1 }, thingQuantities: { ceramic_bowl: 1 } });
    render(
      createElement(ThingsPanel, {
        thingQuantities: now.thingQuantities,
        onPurchaseThing: () => {},
        currentTreats: 1e6,
        economy: game.GameEconomyService.calculateEconomy(now),
        loveFrom: (id) => game.GameEconomyService.loveFromOneMore(now, id),
        isRoomFull: () => false,
      })
    );
    const card = screen.getByRole('button', { name: /^Ceramic Bowl/ });
    expect(card.textContent?.includes('Enough bowls for now')).toBe(!isForSale);
    const cost = card.querySelector('.thing-card-cost');
    if (isForSale) expect(cost).toBeVisible();
    else expect(cost).not.toBeVisible();
  });

  it('says on each card what buying it adds', async () => {
    const game = await open(PROPOSAL);
    const { GameEconomyService: economy } = game;
    const now = midway(game);
    for (const id of ['ceramic_bowl', 'slow_feeder', 'cardboard_box']) {
      const after = { ...now, thingQuantities: { ...now.thingQuantities, [id]: now.thingQuantities[id] + 1 } };
      expect(economy.calculateEconomy(now).lovePerSecond + economy.loveFromOneMore(now, id)!).toBeCloseTo(
        economy.calculateEconomy(after).lovePerSecond
      );
    }
  });

  it('offers the last goal with the ninth job, on the goal card, and never before', async () => {
    const game = await open(PROPOSAL);
    const { goalChoices, lastGoalOnOffer, takeLastGoal, newGame } = game;
    const late = midway(game, { story: { ...newGame().story, reviews: 40 } });
    expect(lastGoalOnOffer(late)).toBeNull();
    expect(goalChoices(late).map(({ kind }) => kind)).not.toContain('treats');
    const ninth = midway(game, { jobLevels: { entrepreneur: 1 }, treatsEarned: 500 });
    expect(goalChoices(ninth).map(({ kind }) => kind)).toEqual(['treats']);
    const taken = takeLastGoal(ninth);
    expect(taken.story.goal).toMatchObject({ kind: 'treats', from: 500 });
    expect(taken.story.reviews).toBe(ninth.story.reviews);
    expect(lastGoalOnOffer(taken)).toBeNull();
  });

  it('ends after three minutes of your own pay, though you spend it all', async () => {
    const game = await open(PROPOSAL);
    const { useGameStateManager, takeLastGoal, tellStory, askCat, goalProgress } = game;
    const { result } = renderHook(() =>
      useGameStateManager({
        initialState: takeLastGoal(midway(game, { jobLevels: { entrepreneur: 1 }, treatsEarned: 0, treats: 0 })),
      })
    );
    const earn = (seconds: number) =>
      act(() => {
        result.current.currency.applyPassiveIncome(seconds);
        result.current.updateState((now) => tellStory({ ...now, treats: 0 }));
      });
    earn(170);
    expect(result.current.gameState.story.goal.done).toBe(false);
    expect(goalProgress(result.current.gameState)).toBeGreaterThan(0);
    earn(11);
    expect(result.current.gameState.story.goal.done).toBe(true);
    expect(askCat(result.current.gameState).story.open).toBe('ending');
  });

  it('says something new at every promotion, and nothing twice', async () => {
    const { jobData, newGame, tellStory, BEATS } = await open(PROPOSAL);
    const lines = BEATS.flatMap(({ say = [] }) => say);
    expect(new Set(lines).size).toBe(lines.length);
    for (const { id, levels } of jobData) {
      let game = tellStory({ ...newGame(), jobLevels: { [id]: 1 } });
      for (let level = 2; level <= levels.length; level++) {
        const next = tellStory({ ...game, jobLevels: { [id]: level } });
        expect(next.story.said - game.story.said, `${id} ${level}`).toBe(1);
        game = next;
      }
    }
  });
});
