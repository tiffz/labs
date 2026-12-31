import { act, renderHook } from '@testing-library/react';
import { useEffect, useMemo } from 'react';
import { vi } from 'vitest';
import { useWorld } from '../context/useWorld';
import WorldProvider from '../context/WorldProvider';
import { getAvailableMeritPoints, getMeritUpgradeCost, meritUpgradeData } from '../data/meritUpgradeData';
import { getThingPrice, thingsData } from '../data/thingsData';
import { spawnFurniture } from '../engine/spawn';
import { HOME } from '../engine/systems/CatChoiceSystem';
import { BOUGHT_FURNITURE } from '../furniture/room';
import { isRoomFull } from '../game/items';
import { newGame } from '../game/newGame';
import type { GameState } from '../game/types';
import { useAchievementSystem } from '../hooks/useAchievementSystem';
import { useCatLife, useCaughtFeather, usePetCat } from '../hooks/useCatLife';
import { useCatSystem } from '../hooks/useCatSystem';
import { useGameStateManager } from '../hooks/useGameStateManager';
import { useInitialSpawn } from '../hooks/useInitialSpawn';
import { useMouseTracking } from '../hooks/useMouseTracking';
import { useSleep } from '../hooks/useSleep';
import { useStableCallback } from '../hooks/useStableCallback';
import { GameEconomyService } from '../services/GameEconomyService';
import { goalChoices } from '../story/goals';
import { askCat, canAskCat, chooseGoal, countPet, finish, isRevealed, lastGoalOnOffer, takeLastGoal } from '../story/progress';
import { AFTER_CAT_REVIEW, BEATS } from '../story/script';
import type { Goal } from '../story/types';
import { useStory } from '../story/useStory';
import { calculateInterviewCost } from '../systems/interviewSystem';
import { getPromotionCost } from '../systems/jobTrainingSystem';
import { calculateFinalLoveGain, lovePerPet } from '../systems/lovePerInteractionSystem';

/**
 * Five people who play the real game: every rule, price, line and cat below is the one `App` uses,
 * wired the same way, with only the drawing left out. What is made up here is the people.
 */

const quiet = () => {};

/** `App` without the picture. */
function useGame() {
  const world = useWorld();
  const { gameState: game, ...manager } = useGameStateManager({ initialState: useMemo(() => newGame(), []) });
  const notice = useStory(game, manager.updateState);
  const { trackSpecialAction } = useAchievementSystem(game, manager.updateState, quiet);
  const { isSleeping, isDrowsy } = useSleep(useMouseTracking({ enableSmoothTracking: false }));
  const petCat = usePetCat(world);
  const onPounceComplete = useCaughtFeather(world);
  const love = useStableCallback((amount: number) => {
    petCat();
    manager.currency.addLove(amount);
    manager.updateState(countPet);
  });
  const economy = useMemo(() => GameEconomyService.calculateEconomy(game), [game]);
  const cat = useCatSystem({ economyData: economy, isSleeping, isDrowsy, onLoveGained: manager.currency.addLove, onPounceComplete });
  useInitialSpawn(world, { ...HOME, y: 0 });
  useEffect(() => {
    for (const [id, item] of Object.entries(BOUGHT_FURNITURE))
      if ((game.thingQuantities[id] ?? 0) > 0) spawnFurniture(world, item);
  }, [world, game.thingQuantities]);
  useCatLife({ world, items: game.items, free: !cat.isWandMode, isDrowsy, isSleeping });
  return { ...manager, game, economy, cat, love, notice, trackSpecialAction, isSleeping };
}
type Play = { readonly current: ReturnType<typeof useGame> };

/** A button on screen, and what it costs. */
interface Button {
  kind: 'thing' | 'upgrade' | 'promotion' | 'interview';
  id: string;
  price: number;
  isPaid: boolean;
}

/** Every button that would do something, whether or not you can pay for it yet. */
function buttons(game: GameState): Button[] {
  const button = (kind: Button['kind'], id: string, price: number, budget: number): Button => ({
    kind,
    id,
    price,
    isPaid: budget >= price,
  });
  const { isCatFull } = GameEconomyService.calculateEconomy(game);
  const hasBowl = (game.thingQuantities.ceramic_bowl ?? 0) > 0;
  const points = getAvailableMeritPoints(game.earnedMerits, game.spentMerits, game.story.merits);
  return [
    ...[...game.unlockedJobs].reverse().flatMap((id) => {
      const level = game.jobLevels[id] ?? 0;
      if (level === 0) return [button('interview', id, calculateInterviewCost(id, game.jobInterviews[id]?.rejections), game.love)];
      const price = getPromotionCost(id, level);
      return price === null ? [] : [button('promotion', id, price, game.love)];
    }),
    ...(isRevealed.things(game) ? thingsData : [])
      // `ThingsPanel` greys these out.
      .filter(({ effectType }) => effectType === 'auto_love_rate' || (effectType === 'love_per_treat' ? hasBowl : !isCatFull))
      .filter(({ id }) => !isRoomFull(game, id))
      .map((thing) => button('thing', thing.id, getThingPrice(thing, game.thingQuantities[thing.id] ?? 0), game.treats)),
    ...(isRevealed.merits(game) ? meritUpgradeData : [])
      .filter(({ id, maxLevel }) => (game.spentMerits[id] ?? 0) < maxLevel)
      .map(({ id }) => button('upgrade', id, getMeritUpgradeCost(game.spentMerits[id] ?? 0), points)),
  ];
}

function press({ jobs, purchases }: ReturnType<typeof useGame>, { kind, id }: Button) {
  if (kind === 'thing') purchases.buyThing(id);
  else if (kind === 'upgrade') purchases.buyUpgrade(id);
  else if (kind === 'promotion') jobs.promoteJob(id);
  else jobs.interviewForJob(id);
}

export interface Player {
  name: string;
  /** Taps on the cat each second. */
  taps: number;
  /** Seconds between two presses of a button. */
  every: number;
  goal: (goals: Goal[], game: GameState, player: Player, tried: Set<string>) => Goal;
  /** What to press, of what you can see. Null to go on petting. */
  next: (all: Button[], game: GameState, player: Player) => Button | null | undefined;
  /** Takes the hand off the cat, in some seconds. */
  isWatching?: (second: number) => boolean;
  /** Where to touch when the goal does not say. */
  touches?: (second: number) => Touch;
  /** Plays for a while, then leaves the tab open and goes. */
  comesAndGoes?: { plays: number; away: number };
}
type Touch = 'body' | 'nose' | 'cheeks' | 'ear' | 'feather';

const NOTICE_SECONDS = 15;
/** The cat needs about this long between two leaps at the feather. */
const LEAP_SECONDS = 3;
/** A nose is small. This share of taps at it lands, and the rest pet the cat. */
const HITS = 0.5;

/** What comes in each second, with a hand on the cat. */
function income(game: GameState, { taps }: Player) {
  const economy = GameEconomyService.calculateEconomy(game);
  return {
    love: economy.lovePerSecond + taps * lovePerPet(economy.baseLovePerInteraction, economy.meritMultipliers),
    treats: economy.treatsPerSecond - economy.treatsEaten,
  };
}

/** The total for this many, always taking the cheapest. */
function bill(count: number, all: Button[], priceOf: (id: string, bought: number) => number | null) {
  const bought = new Map(all.map(({ id }) => [id, 0]));
  let total = 0;
  for (let i = 0; i < count; i++) {
    const [next] = [...bought]
      .flatMap(([id, n]) => {
        const price = priceOf(id, n);
        return price === null ? [] : [{ id, n, price }];
      })
      .sort((a, b) => a.price - b.price);
    if (!next) return total;
    total += next.price;
    bought.set(next.id, next.n + 1);
  }
  return total;
}

/** A person's guess at how long a goal takes, if they do nothing else. */
function secondsToReach(game: GameState, { kind, count }: Goal, player: Player): number {
  const { taps, every } = player;
  const { love, treats } = income(game, player);
  const all = buttons(game);
  const wait = (price: number, have: number, rate: number) => Math.max(count * every, (price - have) / rate);
  const things = (only: Button[]) =>
    wait(
      bill(count, only, (id, n) =>
        getThingPrice(thingsData.find((thing) => thing.id === id)!, (game.thingQuantities[id] ?? 0) + n)
      ),
      game.treats,
      treats
    );
  switch (kind) {
    case 'first':
    case 'pets':
      return count / taps;
    case 'nose':
    case 'cheeks':
      return count / (taps * HITS);
    case 'feather':
      return count * LEAP_SECONDS;
    case 'treats':
      return (count - game.treats) / treats;
    case 'boxes':
      return things(all.filter(({ id }) => id === 'cardboard_box'));
    case 'things':
      return things(all.filter((button) => button.kind === 'thing'));
    case 'job':
      return wait(Math.min(...all.filter((b) => b.kind === 'interview').map((b) => b.price)), game.love, love);
    case 'promotions':
      return wait(
        bill(count, all.filter((b) => b.kind === 'promotion'), (id, n) => getPromotionCost(id, game.jobLevels[id] + n)),
        game.love,
        love
      );
  }
}

/** Merits a minute, with ten seconds for the form. */
const worth = (game: GameState, goal: Goal, player: Player) =>
  (60 * goal.reward) / (10 + secondsToReach(game, goal, player));

/** A real choice: the second best goal pays at least half as many merits a minute as the best. */
const isRealChoice = (game: GameState, goals: Goal[], player: Player) => {
  const [best, second = 0] = goals.map((goal) => worth(game, goal, player)).sort((a, b) => b - a);
  return second >= best / 2;
};

const least = <T,>(items: T[], by: (item: T) => number): T | undefined =>
  items.reduce<T | undefined>((best, item) => (best === undefined || by(item) < by(best) ? item : best), undefined);

/** With `treatsEarned` the last goal counts what comes in, and spending does it no harm. */
const isSaving = ({ story: { goal }, treatsEarned }: GameState) =>
  !goal.done && goal.kind === 'treats' && treatsEarned === undefined;
/** Someone saving up only buys what barely dents it. */
const isFine = (game: GameState) => (button: Button) =>
  button.isPaid && (button.kind !== 'thing' || !isSaving(game) || button.price * 10 <= game.treats);
/** Spends as soon as it can, cheapest first. Merits go to the first in the list that it can pay for. */
const cheapest = (all: Button[], game: GameState) => {
  const now = all.filter(isFine(game));
  return now.find(({ kind }) => kind === 'upgrade') ?? least(now, ({ price }) => price);
};

/** The share a button adds to what comes in, love and treats alike. */
function gain(game: GameState, { kind, id }: Button, player: Player): number {
  const plus = (counts: Record<string, number>) => ({ ...counts, [id]: (counts[id] ?? 0) + 1 });
  const before = income(game, player);
  const changed = {
    ...game,
    ...(kind === 'thing'
      ? { thingQuantities: plus(game.thingQuantities) }
      : kind === 'upgrade'
        ? { spentMerits: plus(game.spentMerits) }
        : { jobLevels: plus(game.jobLevels) }),
  };
  const after = income(changed, player);
  // Without a job there are no treats at all, so any job is the best deal there is.
  return after.love / before.love + after.treats / Math.max(before.treats, 0.01) - 2;
}

export const PLAYERS: Player[] = [
  {
    name: 'fast tapper',
    taps: 5,
    every: 3,
    goal: (goals, game, player) => least(goals, (goal) => secondsToReach(game, goal, player))!,
    next: cheapest,
  },
  {
    name: 'slow explorer',
    taps: 1.5,
    every: 4,
    // Something it has not tried, or else the next in turn.
    goal: (goals, { story }, _, tried) => goals.find(({ kind }) => !tried.has(kind)) ?? goals[story.reviews % goals.length],
    next: (all, game) => {
      const now = all.filter(isFine(game));
      return now.find(({ kind, id }) => kind === 'interview' || (kind === 'thing' && !game.thingQuantities[id])) ?? cheapest(all, game);
    },
    isWatching: (second) => second % 40 >= 25,
    touches: (second) => (['body', 'cheeks', 'body', 'ear', 'body', 'nose'] as const)[Math.floor(second / 10) % 6],
  },
  {
    name: 'comes and goes',
    taps: 3,
    every: 2,
    // The biggest reward on the form.
    goal: (goals) => least(goals, ({ reward }) => -reward)!,
    next: cheapest,
    comesAndGoes: { plays: 4 * 60, away: 30 * 60 },
  },
  {
    name: 'best deal',
    taps: 4,
    every: 2,
    goal: (goals, game, player) => least(goals, (goal) => -worth(game, goal, player))!,
    // Buys for the goal first, then waits for the best deal within two minutes, in each kind of money.
    next: (all, game, player) => {
      const { kind: goal } = game.story.goal;
      const { love, treats } = income(game, player);
      const isNear = ({ kind, price }: Button) =>
        kind === 'upgrade' || (kind === 'thing' ? price - game.treats < 120 * treats : price - game.love < 120 * love);
      const deal = (kinds: Button['kind'][]) =>
        least(
          all.filter((button) => kinds.includes(button.kind) && isNear(button)),
          (button) => -gain(game, button, player) / button.price
        );
      const isForGoal = ({ kind, id }: Button) => (goal === 'boxes' ? id === 'cardboard_box' : goal === 'things' && kind === 'thing');
      const forGoal = game.story.goal.done ? undefined : least(all.filter(isForGoal), ({ price }) => price);
      return [forGoal, deal(['upgrade']), deal(['promotion', 'interview']), forGoal ? undefined : deal(['thing'])].find(
        (button) => button && isFine(game)(button)
      );
    },
  },
  {
    name: 'first-timer',
    taps: 2.5,
    every: 3,
    // The top one.
    goal: (goals) => goals[0],
    // Does what the goal says, presses the job button when it is full, and buys what lights up.
    next: (all, game) => {
      const { kind: goal } = game.story.goal;
      const now = all.filter(isFine(game));
      // At the top of one ladder, presses the icon of the next job that can still go up.
      const onCard = all.find(({ kind }) => kind === 'promotion');
      return (
        now.find((button) => button === onCard || (button.kind === 'interview' && (goal === 'job' || goal === 'first'))) ??
        now.find(({ kind }) => kind === 'upgrade') ??
        least(
          now.filter(({ kind, id }) =>
            kind === 'thing' && (goal === 'boxes' ? id === 'cardboard_box' : !isSaving(game))
          ),
          ({ price }) => price
        )
      );
    },
  },
];

/**
 * What a player sees now that could be new. A fifth box is not. Neither are a comment on the form or
 * a small observation in passing, though they are pleasant: counting them would hide a dull stretch.
 */
function sights(game: GameState): string[] {
  const { told, reviews, open, finished } = game.story;
  return [
    ...game.unlockedJobs.map((id) => `job offer: ${id}`),
    ...Object.entries(game.jobLevels).map(([id, level]) => `title: ${id} ${level}`),
    ...Object.entries(game.thingQuantities).flatMap(([id, count]) => (count > 0 ? [`thing: ${id}`] : [])),
    ...(isRevealed.merits(game) ? ['merits panel'] : []),
    ...BEATS.flatMap(({ id, say }) => (say && told.includes(id) ? [`line: ${id}`] : [])),
    ...AFTER_CAT_REVIEW.slice(0, reviews).map(([line]) => `line: ${line}`),
    ...(open === 'cat' ? goalChoices(game).map(({ kind }) => `goal: ${kind}`) : []),
    ...(open === 'ending' ? ['the last form'] : []),
    ...(finished ? ['the end'] : []),
  ];
}

interface Stretch {
  from: number;
  to: number;
}

/** Every time is in seconds played. Time away does not count. */
export interface Report {
  name: string;
  /** When each new thing came. */
  firsts: Record<string, number>;
  /** Stretches with nothing new, longest first. */
  dull: Stretch[];
  /** Nothing to press, and nothing to do with the cat for the goal: in all, and the longest run. */
  idle: { total: number; longest: Stretch };
  goals: (Stretch & { kind: Goal['kind']; isDone: boolean; realChoice: boolean })[];
  /** When the story ended, or null if this player got stuck. */
  end: number | null;
}

export const lengthOf = ({ from, to }: Stretch) => to - from;

const HANDS_ON: Goal['kind'][] = ['first', 'pets', 'feather', 'nose', 'cheeks'];

/** Plays until the story ends, or for this long. Needs fake timers. */
export function play(player: Player, minutes: number): Report {
  const { result, unmount }: { result: Play; unmount: () => void } = renderHook(useGame, { wrapper: WorldProvider });
  const { taps, every, comesAndGoes } = player;
  const firsts: Report['firsts'] = {};
  const goals: Report['goals'] = [{ kind: 'first', from: 0, to: 0, isDone: false, realChoice: false }];
  const tried = new Set<string>();
  const idle = { total: 0, longest: { from: 0, to: 0 } };
  let idleSince = 0;
  let second = 0;
  /** When the last goal showed up on the goal card. A person takes it a little later. */
  let offeredAt: number | null = null;

  /** A press of one button, or false when there is nothing to press. */
  const pressSomething = (): boolean => {
    const { game, updateState } = result.current;
    if (game.story.open === 'ending') updateState(finish);
    else if (game.story.open === 'cat') {
      const choices = goalChoices(game);
      const goal = player.goal(choices, game, player, tried);
      tried.add(goal.kind);
      goals.push({ kind: goal.kind, from: second, to: second, isDone: false, realChoice: isRealChoice(game, choices, player) });
      updateState((now) => chooseGoal(now, goal));
    } else if (canAskCat(game)) updateState(askCat);
    else if (offeredAt !== null && second - offeredAt >= NOTICE_SECONDS && lastGoalOnOffer(game)) {
      goals.push({ kind: 'treats', from: second, to: second, isDone: false, realChoice: false });
      updateState(takeLastGoal);
    } else {
      const button = player.next(buttons(game), game, player);
      if (!button) return false;
      press(result.current, button);
    }
    return true;
  };

  /** One second with a hand on the cat, as `CatInteractionManager` does it. */
  const touch = (where: Touch) => {
    const { cat, economy, love, notice, trackSpecialAction, isSleeping } = result.current;
    document.dispatchEvent(new MouseEvent('mousedown'));
    if (cat.isWandMode !== (where === 'feather')) cat.actions.toggleWandMode();
    if (where === 'feather') {
      // A leap counts only if it meets the feather. Nothing is drawn here, and these two are in one place.
      if (!document.querySelector('.wand-toy'))
        document.body.insertAdjacentHTML('beforeend', '<i class="wand-toy"></i><i data-testid="cat-body"></i>');
      for (let i = 0; i < 4; i++) {
        cat.actions.handleWandMovement({ x: 200 + 90 * (i % 2), y: 200 });
        cat.actions.handleWandClick();
        vi.advanceTimersByTime(250);
      }
      return;
    }
    // The first tap only wakes it.
    if (isSleeping) return;
    const { baseLovePerInteraction: base, meritMultipliers } = economy;
    const from = Math.floor(second * taps);
    for (let tap = from; tap < Math.floor((second + 1) * taps); tap++) {
      const isHit = where !== 'body' && (tap * HITS) % 1 === 0;
      love(isHit && where === 'nose' ? calculateFinalLoveGain(base, 'petting', 1, meritMultipliers) : lovePerPet(base, meritMultipliers));
      if (isHit) trackSpecialAction(({ nose: 'noseClicks', ear: 'earClicks', cheeks: 'cheekPets' } as const)[where]);
      notice(isHit ? ({ nose: 'noseClick', ear: 'earClick', cheeks: 'cheekPet' } as const)[where] : 'petting');
    }
  };

  const look = () => {
    const { game } = result.current;
    for (const sight of sights(game)) firsts[sight] ??= second;
    if (lastGoalOnOffer(game)) offeredAt ??= second;
    const { goal, open } = game.story;
    const latest = goals[goals.length - 1];
    if (!latest.isDone) Object.assign(latest, { to: second, isDone: goal.done });
    const isBusy =
      open !== null || goal.done || HANDS_ON.includes(goal.kind) || buttons(game).some(({ isPaid }) => isPaid);
    if (isBusy) idleSince = second;
    else {
      idle.total++;
      const run = { from: idleSince, to: second };
      if (lengthOf(run) > lengthOf(idle.longest)) idle.longest = run;
    }
  };

  look();
  while (second < minutes * 60 && !result.current.game.story.finished) {
    second++;
    let pressed = false;
    if (second % every === 0) act(() => { pressed = pressSomething(); });
    const { goal, open } = result.current.game.story;
    const isHandsOn = !goal.done && ['nose', 'cheeks', 'feather'].includes(goal.kind);
    act(() => {
      const isAway = pressed || open !== null || player.isWatching?.(second);
      if (!isAway) touch(isHandsOn ? (goal.kind as Touch) : (player.touches?.(second) ?? 'body'));
      if (isAway || !isHandsOn || goal.kind !== 'feather') vi.advanceTimersByTime(1000);
      result.current.currency.applyPassiveIncome(1);
      // The hidden tab goes on paying, up to an hour.
      if (comesAndGoes && second % comesAndGoes.plays === 0) result.current.currency.applyPassiveIncome(comesAndGoes.away);
    });
    look();
  }

  unmount();
  const moments = [...new Set([0, ...Object.values(firsts), second])].sort((a, b) => a - b);
  return {
    name: player.name,
    firsts,
    dull: moments.slice(1).map((to, i) => ({ from: moments[i], to })).sort((a, b) => lengthOf(b) - lengthOf(a)),
    idle,
    goals,
    end: firsts['the end'] ?? null,
  };
}
