import { jobData } from '../data/jobData';
import { isRoomFull, mostOf } from '../game/items';
import { isTrying } from '../game/tries';
import type { GameState } from '../game/types';
import { GameEconomyService } from '../services/GameEconomyService';
import { getThingPrice, thingsData, type ThingData } from '../data/thingsData';
import { getPromotionCost } from '../systems/jobTrainingSystem';
import type { Goal, GoalKind } from './types';

const sum = (counts: Record<string, number>) => Object.values(counts).reduce((a, b) => a + b, 0);
const times = (count: number) => (count === 1 ? 'once' : `${count} times`);
/** Only new ones count, so the words say "more" once you own some. */
const newOnes = (count: number, from: number, one: string, many: string) =>
  `${count} ${from > 0 ? 'more ' : ''}${count === 1 ? one : many}`;

interface GoalRule {
  /** `from` is how many you had when you chose it. */
  label: (count: number, from: number) => string;
  /** Where the game stands. A goal counts from where it stood when you chose it. */
  now: (game: GameState) => number;
  /** You can go no further, so the goal counts as reached. Without this it could never end. */
  isSpent?: (game: GameState) => boolean;
}

/**
 * Every goal says exactly what to do. Testers never worked out "Share 6 nice moments", and a goal that
 * fills by itself is only waiting. Nothing you buy may put a goal out of reach: one that counted merit
 * upgrades stuck when a dear one ate your merits, and one that saved up treats punished buying.
 */
const GOALS: Record<GoalKind, GoalRule> = {
  first: { label: () => 'Make a good impression', now: ({ story }) => story.pets },
  promotions: { label: (n) => `Get promoted ${times(n)}`, now: ({ jobLevels }) => sum(jobLevels) },
  job: { label: () => 'Start a new job', now: ({ jobLevels }) => Object.keys(jobLevels).length, isSpent: ({ jobLevels }) => jobData.every(({ id }) => jobLevels[id]) },
  pets: { label: (n) => `Pet the cat ${times(n)}`, now: ({ story }) => story.pets },
  feather: { label: (n) => `Let the cat catch the feather ${times(n)}`, now: ({ story }) => story.plays },
  nose: { label: (n) => `Touch its nose ${times(n)}`, now: ({ specialActions }) => specialActions.noseClicks },
  cheeks: { label: (n) => `Pet its cheeks ${times(n)}`, now: ({ specialActions }) => specialActions.cheekPets },
  things: { label: (n, from) => (from === 0 && n === 1 ? 'Get something for the cat' : `Get ${newOnes(n, from, 'thing', 'things')} for the cat`), now: ({ thingQuantities }) => sum(thingQuantities), isSpent: (game) => !fits(game, NOT_BOWLS) },
  boxes: { label: (n, from) => (n === 1 ? (from === 0 ? 'Get a box' : 'Get another box') : `Get ${newOnes(n, from, 'box', 'boxes')}`), now: ({ thingQuantities }) => thingQuantities.cardboard_box ?? 0, isSpent: (game) => !fits(game, BOXES) },
  treats: { label: () => 'Own every treat on Earth', now: ({ treats, treatsEarned }) => treatsEarned ?? treats },
};

export const isGoalKind = (kind: string): kind is GoalKind => Object.hasOwn(GOALS, kind);

/** Reviews before the goal gets out of hand. */
export const REVIEWS_BEFORE_LAST = 14;
/** Every treat on Earth. */
const EVERY_TREAT = 1e7;

/**
 * A proposal, see `TRY.md`: the last goal comes with the ninth job, not after a count of forms. It asks
 * for three minutes of your own pay as it stands then, which takes 40 seconds to two minutes as pay grows,
 * and counts what you earn, so spending never sets it back.
 */
const LAST_JOB = isTrying('rules') ? 'entrepreneur' : null;
const LAST_SECONDS = 3 * 60;

/** No more than one goal is left to choose. */
export const isLastGoalNext = ({ jobLevels, story }: GameState) =>
  LAST_JOB ? (jobLevels[LAST_JOB] ?? 0) > 0 : story.reviews + 1 >= REVIEWS_BEFORE_LAST;

/** You reached the last goal, so the next form is the last. */
export const isLastGoalDone = ({ story }: GameState) =>
  LAST_JOB ? story.goal.kind === 'treats' && story.goal.done : story.reviews >= REVIEWS_BEFORE_LAST;

/** Every treat on Earth is more than anyone counts. */
export const isBeyondCounting = ({ kind }: Goal) => LAST_JOB !== null && kind === 'treats';

export const FIRST_GOAL: Goal = { kind: 'first', from: 0, count: 60, reward: 1, done: false };

export const goalLabel = ({ kind, count, from }: Goal) => GOALS[kind].label(count, from);

/** Said beside the count, where the name alone does not say what to do. */
export const goalUnit = ({ kind }: Goal) => (kind === 'first' ? 'pets' : '');

/** How far along, never past the end. Selling a box can put it back a little. */
export const goalProgress = (game: GameState, { kind, from, count, done }: Goal = game.story.goal) =>
  done || GOALS[kind].isSpent?.(game) ? count : Math.max(0, Math.min(count, GOALS[kind].now(game) - from));

/** How long a goal should take, at what you make when you choose it. Each asks a little more. */
const secondsFor = ({ story }: GameState) => 60 + 40 * story.reviews;

/** Buys the cheapest thing again and again, and counts how many fit the budget. */
function countInReach<Id extends string>(
  budget: number,
  max: number,
  owned: Record<Id, number>,
  price: (id: Id, count: number) => number | null
): number {
  const counts = { ...owned };
  for (let bought = 0; bought < max; bought++) {
    const [next] = (Object.keys(counts) as Id[])
      .flatMap((id) => {
        const cost = price(id, counts[id]);
        return cost === null ? [] : [{ id, cost }];
      })
      .sort((a, b) => a.cost - b.cost);
    if (!next || next.cost > budget) return bought;
    budget -= next.cost;
    counts[next.id]++;
  }
  return max;
}

/**
 * Promotions you can pay for in good time. Testers got stuck on "Get promoted 6 times" when each one
 * cost ten times what they had. There is always at least one, unless you are at the top of everything.
 */
function promotionsInReach(game: GameState): number {
  const { lovePerSecond } = GameEconomyService.calculateEconomy(game);
  const isAnyLeft = Object.entries(game.jobLevels).some(([id, level]) => getPromotionCost(id, level) !== null);
  const count = countInReach(game.love + lovePerSecond * secondsFor(game), 8, game.jobLevels, getPromotionCost);
  return isAnyLeft ? Math.max(1, count) : 0;
}

/** Treats left over after the cat has eaten. */
const savings = (game: GameState) => {
  const { treatsPerSecond, treatsEaten } = GameEconomyService.calculateEconomy(game);
  return game.treats + (treatsPerSecond - treatsEaten) * secondsFor(game);
};

/** How many of these the shop would sell you in good time. */
const thingsInReach = (game: GameState, things: ThingData[], max: number): number =>
  Math.max(
    1,
    countInReach(
      savings(game),
      max,
      Object.fromEntries(things.map(({ id }) => [id, game.thingQuantities[id] ?? 0])),
      (id, count) => (isRoomFull(game, id) || count >= mostOf(id) ? null : getThingPrice(things.find((thing) => thing.id === id)!, count))
    )
  );
/** A full cat cannot use another bowl. */
const NOT_BOWLS = thingsData.filter(({ effectType }) => effectType !== 'treat_consumption_rate');
const BOXES = thingsData.filter(({ id }) => id === 'cardboard_box');
/** Whether the room can show another of any of these. */
const fits = (game: GameState, things: ThingData[]) => things.some(({ id }) => !isRoomFull(game, id));

const WITH_THE_CAT: [GoalKind, number][] = [
  ['pets', 100],
  ['feather', 6],
  ['nose', 20],
  ['cheeks', 40],
  ['feather', 12],
  ['pets', 200],
  ['nose', 50],
  ['feather', 20],
  ['cheeks', 100],
  ['pets', 300],
  ['feather', 30],
];

/** What you could aim for next: one about work while there is any left, one about the cat, one about the home. */
export function goalChoices(game: GameState): Goal[] {
  const { reviews } = game.story;
  /** Upgrades cost more as you go, so goals pay more. Slow goals pay the most. */
  const start = (kind: GoalKind, count: number, effort: number): Goal => ({
    kind,
    count,
    from: kind === 'treats' ? 0 : GOALS[kind].now(game),
    reward: Math.ceil((2 + reviews) * effort),
    done: false,
  });
  if (isLastGoalNext(game)) {
    if (!LAST_JOB) return [start('treats', EVERY_TREAT, 3)];
    const { treatsPerSecond } = GameEconomyService.calculateEconomy(game);
    return [{ ...start('treats', treatsPerSecond * LAST_SECONDS, 3), from: GOALS.treats.now(game) }];
  }

  const [withCat, count] = WITH_THE_CAT[reviews % WITH_THE_CAT.length];
  const promotions = promotionsInReach(game);
  const work = game.unlockedJobs.some((id) => !game.jobLevels[id])
    ? [start('job', 1, 1)]
    : promotions > 0
      ? [start('promotions', promotions, 1.5)]
      : [];
  const home =
    reviews % 3 === 2 && fits(game, BOXES)
      ? [start('boxes', thingsInReach(game, BOXES, 4), 0.75)]
      : fits(game, NOT_BOWLS)
        ? [start('things', thingsInReach(game, NOT_BOWLS, 8), 1)]
        : [];
  return [...work, start(withCat, count, 1), ...home];
}
