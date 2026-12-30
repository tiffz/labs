import { getThingPrice, thingsData, type ThingData } from '../data/thingsData';
import { roll, type Kit, type Traits } from '../furniture/kit/kit';
import { ALL_KITS, KITS, isKitThing, type KitThing } from '../furniture/kit/kits';
import { findPlace, isBuried, isInTheWay, type Place, sizeOf } from '../furniture/placing';
import { TREE } from '../furniture/room';
import type { GameState } from './types';

/** One thing you own. The count of each kind is `thingQuantities`; this is how each of them looks. */
export interface OwnedItem {
  id: string;
  thing: KitThing;
  traits: Traits;
  /** Where it stands. Null when the room has no space for it: it still counts, unseen. */
  at: Place | null;
}

export const newSeed = () => Math.floor(Math.random() * 2 ** 32);

const samePicks = (a: Traits, b: Traits) => JSON.stringify(a.picks) === JSON.stringify(b.picks);

/** The first heated bed is the round pink one, which has a place of its own in every room. */
const countOfItems = (thing: string, owned: number) => Math.max(0, Math.floor(owned) - (thing === 'heated_bed' ? 1 : 0));

/** The first thing the seed leads to that is good enough. */
function rollUntil(kit: Kit, seed: number, isGood: (traits: Traits) => boolean): Traits {
  let traits = roll(kit, seed);
  for (let next = 1; next < 500 && !isGood(traits); next++) traits = roll(kit, seed + next);
  return traits;
}

/** The widest thing, flaps and all, that fits between the cat and the edge of a phone. */
const WIDEST_FIRST = 108;

const isGoodFirst = (thing: KitThing) => (traits: Traits) =>
  ALL_KITS[thing].spots(traits).some(({ use }) => use === 'in') && sizeOf(thing, traits).width <= WIDEST_FIRST;

/** Finds a look and a place for one more. */
export function create(items: OwnedItem[], thing: KitThing, seed: number): OwnedItem {
  const kit = ALL_KITS[thing];
  // The cat has to fit in the first box, and you have to see it, or it is a disappointment.
  const isFirstBox = thing === 'cardboard_box' && !items.some((item) => item.thing === thing);
  // One big tree, in the space kept for it. Later ones are small.
  const treeSize = items.some((item) => item.thing === 'cat_tree' && item.traits.picks.size === 'big') ? 'small' : 'big';
  const isRightTree = ({ picks }: Traits) => picks.size === treeSize;
  const isGood = isFirstBox ? isGoodFirst(thing) : thing === 'cat_tree' ? isRightTree : () => true;
  const traits = rollUntil(kit, seed, isGood);
  return { id: `${thing}-${seed}`, thing, traits, at: findPlace(thing, traits, items, seed) };
}

const thingFor = (id: string): ThingData | undefined => thingsData.find((thing) => thing.id === id);

const latestPrice = (game: GameState, thing: ThingData) =>
  getThingPrice(thing, Math.max(0, (game.thingQuantities[thing.id] ?? 0) - 1));

/** You get half back, and the next one costs what this one did. */
export function sellPrice(game: GameState, thingId: string): number {
  const thing = thingFor(thingId);
  return thing ? Math.floor(latestPrice(game, thing) / 2) : 0;
}

/** Always less than selling one and buying another, and a few seconds of pay at any stage. */
export function rerollPrice(game: GameState, thingId: string): number {
  const thing = thingFor(thingId);
  return thing
    ? Math.max(Math.round(thing.basePrice * 0.4), Math.round(latestPrice(game, thing) * 0.05))
    : Infinity;
}

/** Each of these returns the same game when it cannot be done, so a double click is harmless. */
export function buy(game: GameState, thingId: string, seed: number): GameState {
  const thing = thingFor(thingId);
  if (!thing) return game;
  const owned = game.thingQuantities[thingId] ?? 0;
  const price = getThingPrice(thing, owned);
  if (game.treats < price) return game;
  return {
    ...game,
    treats: game.treats - price,
    thingQuantities: { ...game.thingQuantities, [thingId]: owned + 1 },
    items: isKitThing(thingId) && countOfItems(thingId, owned + 1) > 0 ? [...game.items, create(game.items, thingId, seed)] : game.items,
  };
}

export function sell(game: GameState, id: string): GameState {
  const item = game.items.find((other) => other.id === id);
  if (!item) return game;
  const items = game.items.filter((other) => other !== item);
  return {
    ...game,
    treats: game.treats + sellPrice(game, item.thing),
    thingQuantities: {
      ...game.thingQuantities,
      [item.thing]: Math.max(0, (game.thingQuantities[item.thing] ?? 0) - 1),
    },
    items: placeWaiting(items),
  };
}

/** Puts a new look on an item, in the same place if it fits there. */
function change(game: GameState, item: OwnedItem, traits: Traits, seed: number): GameState {
  const others = game.items.filter((other) => other !== item);
  const at = findPlace(item.thing, traits, others, seed, item.at);
  return { ...game, items: game.items.map((other) => (other === item ? { ...item, traits, at } : other)) };
}

/** Trades one for another of its kind. The one you gave up never comes straight back. */
export function reroll(game: GameState, id: string, seed: number): GameState {
  const item = game.items.find((other) => other.id === id);
  if (!item) return game;
  const price = rerollPrice(game, item.thing);
  if (game.treats < price) return game;
  // The big cat tree stays big: it has a space of its own.
  const isNew = (next: Traits) =>
    !samePicks(next, item.traits) && (item.thing !== 'cat_tree' || next.picks.size === item.traits.picks.size);
  const traits = rollUntil(ALL_KITS[item.thing], seed, isNew);
  return change({ ...game, treats: game.treats - price }, item, traits, seed);
}

/** Takes back the one you had before a roll. The roll stays paid. */
export function takeBack(game: GameState, id: string, before: Pick<OwnedItem, 'traits' | 'at'>): GameState {
  const item = game.items.find((other) => other.id === id);
  if (!item) return game;
  return {
    ...game,
    items: game.items.map((other) => (other === item ? { ...item, ...before } : other)),
  };
}

/** Finds a place for anything that had none. */
function placeWaiting(items: OwnedItem[]): OwnedItem[] {
  let next = items;
  for (const item of items) {
    if (item.at) continue;
    const at = findPlace(item.thing, item.traits, next, 1);
    if (at) next = next.map((other) => (other === item ? { ...item, at } : other));
  }
  return next;
}

/** Remembers what the cat has done, for the story. */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function isItem(value: unknown): value is OwnedItem {
  if (!isRecord(value) || typeof value.id !== 'string') return false;
  if (typeof value.thing !== 'string' || !Object.hasOwn(ALL_KITS, value.thing)) return false;
  const kit = ALL_KITS[value.thing as KitThing];
  const { traits, at } = value;
  if (at !== null && !(isRecord(at) && isNumber(at.x) && isNumber(at.z) && (at.y === undefined || isNumber(at.y)))) return false;
  if (!isRecord(traits) || !isNumber(traits.w) || !isNumber(traits.h) || !isRecord(traits.picks)) return false;
  if (traits.w <= 0 || traits.w > TREE.width || traits.h <= 0 || traits.h > 300) return false;
  const { picks } = traits;
  return Object.entries(kit.options).every(
    ([name, options]) => typeof picks[name] === 'string' && (picks[name] as string) in options
  );
}

/** Saved things that this version of the game does not show. */
export const notInPlay = (saved: unknown[]): OwnedItem[] => saved.filter(isItem).filter(({ thing }) => !isKitThing(thing));

/**
 * Makes a list of items agree with how many you own. Saves from before items existed get a look for
 * each, and one that cannot be read any more is replaced instead of losing the whole game.
 */
export function settleItems(saved: unknown, quantities: GameState['thingQuantities']): OwnedItem[] {
  const seen = new Set<string>();
  const readable = (Array.isArray(saved) ? saved : []).filter(isItem).filter(({ id }) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  let items: OwnedItem[] = [];
  for (const thing of Object.keys(KITS) as KitThing[]) {
    const count = countOfItems(thing, quantities[thing] ?? 0);
    items = [...items, ...readable.filter((item) => item.thing === thing).slice(0, count)];
    while (items.filter((item) => item.thing === thing).length < count)
      items = [...items, create(items, thing, newSeed())];
  }
  // The room has changed since: the bed grew, and stood under somebody's box.
  for (const item of items) {
    const others = items.filter((other) => other.id !== item.id);
    if (item.at && !isInTheWay(item.thing, item.traits, item.at) && !isBuried(item, others)) continue;
    const at = findPlace(item.thing, item.traits, others, newSeed());
    items = items.map((other) => (other.id === item.id ? { ...item, at } : other));
  }
  return items;
}
