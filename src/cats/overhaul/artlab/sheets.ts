import { everyPair, everyPick, everySize, roll, type Kit, type Traits } from '../furniture/kit/kit';
import { broken, measure, sizeShown, slack, type Reading } from '../furniture/kit/rules';

export interface Item {
  traits: Traits;
  /** Why it is on the page, when that is not obvious. */
  note?: string;
}

export const VIEWS = {
  extremes: 'Extremes',
  closest: 'Closest to breaking',
  pairs: 'Every pair of options',
  random: 'Random',
  room: 'In the room',
} as const;
export type View = keyof typeof VIEWS;

/** The options that change the outline most, for each kit. */
const SHAPERS: Record<string, string[]> = {
  box: ['size', 'lid'],
  bowl: ['size', 'food'],
  'catnip pot': ['size', 'leaves'],
  'slow feeder': ['size', 'maze'],
  'treat dispenser': ['size', 'lid', 'window'],
  'cat tree': ['size', 'shape', 'high', 'top'],
  bed: ['size', 'back'],
  'window perch': ['size', 'seat'],
};
const CLOSEST_PER_RULE = 6;

/** Smallest and largest of every size, in every outline. Colours take turns. */
function extremes(kit: Kit): Item[] {
  const shapers = SHAPERS[kit.name];
  const seen = new Set<string>();
  const colours = Object.keys(kit.options.colour);
  const base = everyPick(kit).filter((picks) => {
    const key = shapers.map((name) => picks[name]).join();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return base.flatMap((picks, i) =>
    everySize(kit, picks.size)
      .slice(0, 4)
      .map((size) => ({ traits: { picks: { ...picks, colour: colours[i % colours.length] }, ...size } }))
  );
}

/** For each rule, the things that only just keep it. Different kinds, not one thing six times. */
function closest(kit: Kit): Item[] {
  const byRule = new Map<string, { traits: Traits; reading: Reading; room: number }[]>();
  for (const picks of everyPick(kit))
    for (const size of everySize(kit, picks.size)) {
      const traits = { picks, ...size };
      for (const reading of measure(kit.draw(traits), sizeShown(kit))) {
        const room = slack(reading);
        if (room === null) continue;
        const list = byRule.get(reading.rule) ?? [];
        if (list.length === CLOSEST_PER_RULE && room >= list[list.length - 1].room) continue;
        const same = list.findIndex(
          ({ traits: other }) => other.picks.size === picks.size && other.picks.colour === picks.colour
        );
        if (same >= 0) {
          if (list[same].room <= room) continue;
          list.splice(same, 1);
        }
        list.push({ traits, reading, room });
        list.sort((a, b) => a.room - b.room);
        byRule.set(reading.rule, list.slice(0, CLOSEST_PER_RULE));
      }
    }
  return [...byRule.values()].flatMap((list) =>
    list.map(({ traits, reading }) => ({
      traits,
      note: `${reading.rule}: ${reading.value.toFixed(reading.value < 1 ? 2 : 0)}`,
    }))
  );
}

const cache = new Map<string, Item[]>();

export function sheet(kit: Kit, view: View, seed: number, count: number): Item[] {
  if (view === 'random' || view === 'room')
    return Array.from({ length: count }, (_, i) => ({ traits: roll(kit, seed * 1000 + i) }));
  const key = `${kit.name}:${view}`;
  const items =
    cache.get(key) ??
    (view === 'extremes'
      ? extremes(kit)
      : view === 'closest'
        ? closest(kit)
        : everyPair(kit).map((traits) => ({ traits })));
  cache.set(key, items);
  return items;
}

export const faults = (kit: Kit, traits: Traits): Reading[] =>
  measure(kit.draw(traits), sizeShown(kit)).filter(broken);
