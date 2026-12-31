import { jobData } from '../data/jobData';
import { getThingTotalEffect, thingsData } from '../data/thingsData';
import { FIRST_GOAL, isGoalKind } from '../story/goals';
import { settleItems } from './items';
import { newGame } from './newGame';
import { TRYING, isTrying } from './tries';
import type { GameState } from './types';

/** `?try=ending&from=last-form` starts at the last form. */
export const isFromLastForm =
  isTrying('ending') && new URLSearchParams(window.location.search).get('from') === 'last-form';

/** That game lasts as long as its tab, so a new tab starts at the form again. */
const storage = () => (isFromLastForm ? sessionStorage : localStorage);

const TODAY = 'cats:save:';
/** Every mix of proposals keeps a save of its own, so none can change today's. */
const OWN = TRYING ? `${TODAY}${TRYING}:` : TODAY;
export const SAVE_KEY = `${OWN}${isFromLastForm ? 'last-form' : 'v1'}`;
/** The last save that would not load, kept so it can be rescued. */
const BACKUP_KEY = `${OWN}unreadable`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** True when `saved` holds everything a new game has, with the same kinds of values. */
function matches(saved: unknown, fresh: unknown): boolean {
  if (typeof fresh === 'boolean') return typeof saved === 'boolean';
  if (typeof fresh === 'number')
    return typeof saved === 'number' && Number.isFinite(saved) && saved >= 0;
  if (Array.isArray(fresh))
    return Array.isArray(saved) && saved.every((s) => typeof s === 'string');
  if (isRecord(fresh))
    return (
      isRecord(saved) &&
      Object.entries(fresh).every(([key, value]) => matches(saved[key], value))
    );
  return saved === fresh || typeof saved === 'string';
}

const total = (counts: Record<string, unknown>) =>
  Object.values(counts).reduce<number>((sum, count) => sum + Number(count), 0);

const numbersOnly = (record: Record<string, unknown>) =>
  Object.values(record).every((value) => matches(value, 0));

/** Gives anything added since the save was written its new-game value. */
const fill = (saved: unknown, fresh: unknown): unknown =>
  isRecord(fresh) && (saved === undefined || isRecord(saved))
    ? {
        ...saved,
        ...Object.fromEntries(
          Object.entries(fresh).map(([key, value]) => [
            key,
            fill(saved?.[key], value),
          ])
        ),
      }
    : saved === undefined
      ? fresh
      : saved;

/** Whole levels that exist, so a shortened career cannot crash the game. */
const realLevels = (levels: Record<string, number>) =>
  Object.fromEntries(
    jobData
      .filter(({ id }) => id in levels)
      .map(({ id, levels: steps }) => [
        id,
        Math.min(Math.floor(levels[id]), steps.length),
      ])
  );

/**
 * Things used to come by the dozen, each worth little. Saves from then get as many of today's as do
 * about the same work, and never none.
 */
const fewerThings = (quantities: Record<string, number>) =>
  Object.fromEntries(
    Object.entries(quantities).map(([id, count]) => {
      const thing = thingsData.find((other) => other.id === id);
      if (!thing) return [id, count];
      const before = thing.baseEffect * count * 2 ** Math.floor(count / 25);
      let now = Math.min(count, 1);
      while (now < count && getThingTotalEffect(thing, now + 1) <= before) now++;
      return [id, now];
    })
  );

function read(text: string): GameState | null {
  try {
    const saved: unknown = JSON.parse(text);
    if (!isRecord(saved)) return null;
    const fresh = newGame();
    // Items are lists of objects, so they are checked one by one, and a bad one costs only itself.
    const filled = fill({ ...saved, items: [] }, fresh);
    if (!matches(filled, fresh)) return null;
    const game = filled as GameState;
    const open: unknown = game.story.open;
    const ok =
      [
        game.jobLevels,
        game.jobExperience,
        game.thingQuantities,
        game.spentMerits,
      ].every(numbersOnly) &&
      Object.values(game.jobInterviews).every(isRecord) &&
      (open === null || typeof open === 'string');
    if (!ok) return null;
    const isOlder = saved.items === undefined;
    const thingQuantities = isOlder ? fewerThings(game.thingQuantities) : game.thingQuantities;
    // Work used to review you too, on forms that no longer exist.
    const { theories, ...known } = game.story as typeof game.story & { theories?: unknown };
    const story: GameState['story'] = {
      ...known,
      // A goal that no longer exists counts as reached, for the merits it promised: you have long since
      // petted the cat enough for the first one.
      goal: isGoalKind(game.story.goal.kind)
        ? game.story.goal
        : { ...FIRST_GOAL, reward: game.story.goal.reward, done: game.story.goal.done },
      // Reviews once gave boosts of their own. Merits do that now.
      merits: game.story.merits + (isRecord(theories) && numbersOnly(theories) ? 3 * total(theories) : 0),
      open: open === 'cat' || open === 'ending' ? open : null,
    };
    return {
      ...game,
      story,
      jobLevels: realLevels(game.jobLevels),
      thingQuantities,
      items: settleItems(saved.items, thingQuantities),
    };
  } catch {
    return null;
  }
}

/**
 * What to carry on from. A proposal starts with a copy of today's game, so you see your own things.
 * New rules make another game, so they start from nothing.
 */
const savedText = () =>
  storage().getItem(SAVE_KEY) ??
  (isFromLastForm || isTrying('rules') ? null : localStorage.getItem(`${TODAY}v1`));

/** The saved game, or null when there is none to carry on from. */
export function loadGame(): GameState | null {
  try {
    const text = savedText();
    if (text === null) return null;
    const game = read(text);
    // The new game is about to be saved over it.
    if (!game) storage().setItem(BACKUP_KEY, text);
    return game;
  } catch {
    return null;
  }
}

export function saveGame(game: GameState): void {
  try {
    storage().setItem(SAVE_KEY, JSON.stringify(game));
  } catch {
    // Private windows can refuse storage. The game still plays; it just cannot be resumed.
  }
}
