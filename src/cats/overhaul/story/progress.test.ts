import { describe, expect, it } from 'vitest';
import { jobData } from '../data/jobData';
import { newGame } from '../game/newGame';
import type { GameState } from '../game/types';
import {
  askCat,
  canAskCat,
  chooseGoal,
  countPet,
  finish,
  isRevealed,
  noteCat,
  say,
  tellStory,
} from './progress';
import { FIRST_GOAL, REVIEWS_BEFORE_LAST, goalChoices, goalProgress } from './goals';
import type { GoalKind } from './types';

const at = (changes: Partial<GameState>, pets = 100): GameState =>
  tellStory({ ...newGame(), ...changes, story: { ...newGame().story, pets } });
/** You have reached your goal, and `reviews` reviews are behind you. */
const ready = (reviews = 0): GameState => {
  const game = at({ jobLevels: { box_factory: 4 } });
  return { ...game, story: { ...game.story, reviews, goal: { ...FIRST_GOAL, done: true } } };
};
const choose = (game: GameState, kind: GoalKind) =>
  chooseGoal(game, goalChoices(game).find((goal) => goal.kind === kind)!);

describe('telling the story', () => {
  it('tells each line once', () => {
    const game = at({});
    expect(tellStory(game)).toBe(game);
    expect(new Set(game.story.log).size).toBe(game.story.log.length);
  });

  it('starts with only a cat', () => {
    const game = at({}, 0);
    expect(game.story.log).toEqual(['you have a cat.']);
    expect(isRevealed.things(game)).toBe(false);
    expect(isRevealed.goal(game)).toBe(false);
    expect(isRevealed.merits(game)).toBe(false);
  });

  it('keeps counting lines after the log forgets old ones', () => {
    const lines = Array.from({ length: 70 }, (_, i) => `${i}`);
    const { story } = say(newGame(), lines);
    expect(story.log).toHaveLength(60);
    expect(story.said).toBe(70);
  });

  it('holds other lines back while a review is open', () => {
    const open = askCat(ready());
    expect(open.story.open).toBe('cat');
    expect(tellStory({ ...open, treats: 1000 })).toEqual({ ...open, treats: 1000 });
  });
});

it('has a line the first time the cat does something, and only then', () => {
  const first = tellStory(noteCat(at({}), 'couch'));
  expect(first.story.log.at(-1)).toBe('that was your spot.');
  expect(tellStory(noteCat(first, 'couch'))).toBe(first);
});

describe('goals', () => {
  it('reaches the first one from petting alone', () => {
    let game = at({ jobLevels: { box_factory: 1 } }, 0);
    for (let i = 0; i < 400 && !canAskCat(game); i++) game = tellStory(countPet(game));
    expect(canAskCat(game)).toBe(true);
  });

  it('counts from where you stood, and pays once', () => {
    const chosen = choose({ ...askCat(ready()), love: 5000 }, 'promotions');
    expect(chosen.story).toMatchObject({ open: null, reviews: 1 });
    expect(goalProgress(chosen)).toBe(0);
    expect(canAskCat(chosen)).toBe(false);
    const { count } = chosen.story.goal;
    const reached = tellStory({ ...chosen, jobLevels: { box_factory: 4 + count } });
    expect(reached.story.merits).toBe(chosen.story.merits + chosen.story.goal.reward);
    expect(canAskCat(reached)).toBe(true);
    expect(tellStory(reached).story.merits).toBe(reached.story.merits);
  });

  // Testers sat at 1 of 6 with every promotion ten times what they had.
  it('never asks for more promotions than you can soon pay for', () => {
    const poor = { ...askCat(ready()), love: 0 };
    expect(goalChoices(poor).find(({ kind }) => kind === 'promotions')?.count).toBe(1);
  });

  // Testers: promotions kept draining the bar.
  it('is never undone by spending or selling', () => {
    const chosen = choose(askCat(ready()), 'things');
    const reached = tellStory({ ...chosen, thingQuantities: { cardboard_box: chosen.story.goal.count } });
    expect(canAskCat({ ...reached, love: 0, treats: 0, thingQuantities: {} })).toBe(true);
  });

  it('always leaves something to choose, whatever you own', () => {
    const levels = Object.fromEntries(jobData.map(({ id, levels: l }) => [id, l.length]));
    for (let reviews = 0; reviews < REVIEWS_BEFORE_LAST; reviews++)
      for (const jobLevels of [{ box_factory: 1 }, levels]) {
        const game = { ...ready(reviews), jobLevels, unlockedJobs: Object.keys(jobLevels) };
        const goals = goalChoices(game);
        expect(goals.length).toBeGreaterThan(0);
        for (const goal of goals) expect(goalProgress(game, goal)).toBeLessThan(goal.count);
      }
  });

  it('ignores a double click', () => {
    const after = choose(askCat(ready()), 'pets');
    expect(chooseGoal(after, after.story.goal)).toBe(after);
  });

  it('ends when you fill in box 1, and there is no more to ask', () => {
    const last = askCat(ready(REVIEWS_BEFORE_LAST));
    expect(last.story.open).toBe('ending');
    const after = finish(last);
    expect(after.story).toMatchObject({ open: null, finished: true });
    expect(canAskCat(after)).toBe(false);
  });
});
