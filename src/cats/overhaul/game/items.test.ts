import { describe, expect, it } from 'vitest';
import { getThingPrice, thingsData } from '../data/thingsData';
import { kitLook } from '../furniture/look';
import { KITS } from '../furniture/kit/kits';
import { problems } from '../furniture/kit/rules';
import { getsAlong, isInTheWay, overlap, sizeOf, standAt } from '../furniture/placing';
import { BOUGHT_FURNITURE, CAT_X } from '../furniture/room';
import { buy, reroll, rerollPrice, sell, sellPrice, settleItems, takeBack } from './items';
import { newGame } from './newGame';
import type { GameState } from './types';

const rich = (): GameState => ({ ...newGame(), treats: 1e30 });
const buyMany = (game: GameState, thing: string, count: number, seed: number) => {
  let next = game;
  for (let i = 0; i < count; i++) next = buy(next, thing, seed * 1000 + i);
  return next;
};

describe('things you own one by one', () => {
  it('gives every box and bowl its own look and place', () => {
    const game = buyMany(buyMany(rich(), 'cardboard_box', 6, 1), 'ceramic_bowl', 3, 2);
    expect(game.items).toHaveLength(9);
    expect(game.thingQuantities).toEqual({ cardboard_box: 6, ceramic_bowl: 3 });
    expect(new Set(game.items.map(({ traits }) => JSON.stringify(traits))).size).toBe(9);
    for (const { thing, traits } of game.items) expect(problems(KITS[thing]!, traits)).toEqual([]);
  });

  it('makes the first box one the cat fits in, whatever the luck', () => {
    for (let seed = 0; seed < 200; seed++) {
      const [box] = buy(rich(), 'cardboard_box', seed).items;
      expect(kitLook(box.thing, box.traits).spots[0].use).toBe('in');
    }
  });

  it('puts the first box where you see all of it, and the cat in it, even on a phone', () => {
    // A phone shows 398 on each side, so the widest box may lose a pixel.
    for (let seed = 0; seed < 100; seed++) {
      const { at, thing, traits } = buy(rich(), 'cardboard_box', seed).items[0];
      const { left, right } = standAt(sizeOf(thing, traits), at!);
      expect(left).toBeGreaterThan(CAT_X - 400);
      expect(right).toBeLessThan(CAT_X + 400);
    }
  });

  it('cannot spend treats you do not have, even on a double click', () => {
    const poor = { ...newGame(), treats: 26 };
    const once = buy(poor, 'cardboard_box', 1);
    expect(once.treats).toBe(1);
    expect(buy(once, 'cardboard_box', 2)).toBe(once);
    expect(reroll(once, once.items[0].id, 2)).toBe(once);
    const sold = sell(once, once.items[0].id);
    expect(sell(sold, once.items[0].id)).toBe(sold);
  });

  it('sells one for half, and never at a profit', () => {
    for (const { id } of thingsData.filter((thing) => thing.id in KITS)) {
      let game = buyMany(rich(), id, 4, 3);
      const thing = thingsData.find((other) => other.id === id)!;
      const [first, second] = game.items;
      expect(sellPrice(game, id)).toBe(Math.floor(getThingPrice(thing, 3) / 2));
      game = sell(game, first.id);
      expect(game.thingQuantities[id]).toBe(3);
      expect(game.items.map((item) => item.id)).not.toContain(first.id);
      expect(game.items[0]).toEqual(second);
    }
  });

  it('swaps one for less than selling it and buying another, at every count', () => {
    for (const id of Object.keys(KITS)) {
      const thing = thingsData.find((other) => other.id === id)!;
      for (let count = 1; count <= 18; count++) {
        const game = { ...rich(), thingQuantities: { [id]: count } };
        const latest = getThingPrice(thing, count - 1);
        expect(rerollPrice(game, id)).toBeLessThan(latest - sellPrice(game, id));
      }
    }
  });

  it('never swaps a thing for the same look, and gives the old one back on request', () => {
    const game = buyMany(rich(), 'ceramic_bowl', 2, 5);
    const [bowl, other] = game.items;
    for (let seed = 0; seed < 300; seed++) {
      const next = reroll(game, bowl.id, seed);
      expect(next.items[0].traits.picks).not.toEqual(bowl.traits.picks);
      expect(next.items[0].id).toBe(bowl.id);
      expect(next.items[1]).toBe(other);
      expect(takeBack(next, bowl.id, bowl).items[0]).toEqual(bowl);
    }
  });
});

describe('where things stand', () => {
  it('shows all you can own, clear of the cat, with room to see and tap each one', () => {
    const wrong: string[] = [];
    let pairs = 0;
    let crowded = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const { items } = buyMany(buyMany(rich(), 'ceramic_bowl', 6, seed), 'cardboard_box', 15, seed + 500);
      for (const { id, at } of items) if (!at) wrong.push(`${id} has no place`);
      const standing = items.flatMap((item) =>
        item.at ? [{ id: item.id, ...standAt(sizeOf(item.thing, item.traits), item.at) }] : []
      );
      standing.forEach((a, i) => {
        if (a.right > CAT_X - 200 && a.left < CAT_X + 200) wrong.push(`${a.id} is in the cat's way`);
        for (const b of standing.slice(i + 1)) {
          pairs++;
          if (!getsAlong(a, b)) crowded++;
          const { covered } = overlap(a, b);
          if (covered > 0.5) wrong.push(`${a.id} and ${b.id}: ${covered.toFixed(2)} hidden`);
        }
      });
    }
    expect(wrong).toEqual([]);
    // Only a full room breaks the tidy rules, and then for few.
    expect(crowded / pairs).toBeLessThan(0.02);
  });
});

describe('reading saved items', () => {
  const { items } = buyMany(rich(), 'cardboard_box', 3, 9);

  it('keeps every one it can read exactly as it was', () => {
    expect(settleItems(JSON.parse(JSON.stringify(items)), { cardboard_box: 3 })).toEqual(items);
  });

  it('moves a box that an older room left standing on the bed, and no other', () => {
    const { x, z } = BOUGHT_FURNITURE.heated_bed;
    const saved = [{ ...items[0], at: { x: x + 40, z: z + 60 } }, items[1], items[2]];
    const [moved, ...others] = settleItems(saved, { cardboard_box: 3 });
    expect(moved.traits).toEqual(items[0].traits);
    expect(isInTheWay(moved.thing, moved.traits, moved.at!)).toBe(false);
    expect(others).toEqual([items[1], items[2]]);
  });

  it.each([
    ['nothing', undefined],
    ['text', 'x'],
    ['an unknown colour', [{ ...items[0], traits: { ...items[0].traits, picks: { ...items[0].traits.picks, colour: 'plaid' } } }, items[1], items[2]]],
    ['a lost place', [{ ...items[0], at: { x: null, z: 1 } }, items[1], items[2]]],
    ['the same one twice', [items[0], items[0], items[2]]],
    ['too many', [...items, { ...items[0], id: 'extra' }]],
  ])('still gives you as many as you own from %s', (_, saved) => {
    const read = settleItems(saved, { cardboard_box: 3 });
    expect(read).toHaveLength(3);
    expect(new Set(read.map(({ id }) => id)).size).toBe(3);
    if (Array.isArray(saved)) expect(read).toContainEqual(items[2]);
  });
});
