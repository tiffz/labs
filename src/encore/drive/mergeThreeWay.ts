import { sameJson } from '../utils/sameJson';

/** One thing that both sides changed, each in its own way. */
export interface Clash {
  /** The keys that lead to it in the merged value. An item of a list goes by its id, or else by its text or its place. */
  path: string[];
  mine: unknown;
  theirs: unknown;
}

type Side = 'mine' | 'theirs';

export interface MergeRules {
  /** Whose value stands where both sides changed the same thing. The caller can still ask about it. */
  stands: Side | ((path: string[]) => Side);
  /** Undo sets this: there, an emptied field is a change like any other. Elsewhere the filled one wins. */
  emptyCounts?: boolean;
  /** One side took an item away: does the other side's change to it count, so that it stays? Always, by default. */
  counts?: (path: string[], was: unknown, is: unknown) => boolean;
}

type PlainObject = Record<string, unknown>;

const isMissing = (value: unknown): value is undefined | null => value === undefined || value === null;
const isObject = (value: unknown): value is PlainObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A map of items, such as the milestones of a song. A row or an item has at least one value of its own. */
const isMapOfItems = (value: unknown) => isObject(value) && Object.values(value).every(isObject);

/** A rich text field saves tags and spaces around nothing. */
const BLANK_TEXT = /^(?:\s|&nbsp;|<[^>]*>)*$/i;

/** True when a value holds nothing that a person put there. */
export function isEmpty(value: unknown): boolean {
  if (typeof value === 'string') return BLANK_TEXT.test(value);
  if (typeof value === 'object' && value !== null) return Object.keys(value).length === 0;
  return isMissing(value);
}

/** The one list of texts in which the place says what a text means. In all others the text is a name. */
const TEXTS_WITH_A_PLACE = 'answers';

/** How a table is sorted: the entries mean nothing one by one, so one side's list stands whole. */
const LIST_AS_ONE_VALUE = 'sorting';

const firstText = (...values: unknown[]) =>
  values.find((value): value is string => typeof value === 'string' && value.trim() !== '');

function idOf(item: unknown, listKey: string): string | undefined {
  if (isObject(item)) return firstText(item.id, item.driveFileId, item.url);
  return listKey === TEXTS_WITH_A_PLACE ? undefined : firstText(item);
}

/** A part of the lyrics has no id. The app knows it by its title, and a line by its words. */
const idOrWords = (item: unknown, listKey: string) =>
  idOf(item, listKey) ?? (isObject(item) ? firstText(item.title, item.original) : undefined) ?? '';

/** What to call each item of a list. The second of two items with the same name is `name#2`. */
function namesIn(list: unknown[], listKey: string): string[] {
  const count = new Map<string, number>();
  return list.map((item) => {
    const name = idOrWords(item, listKey);
    const n = (count.get(name) ?? 0) + 1;
    count.set(name, n);
    return name !== '' && n === 1 ? name : `${name}#${n}`;
  });
}

/** The items of a list or a map, by the names that a clash's path uses. */
export function itemsByName(items: unknown, listKey: string): Map<string, unknown> {
  if (!Array.isArray(items)) return new Map(Object.entries(items ?? {}));
  const names = namesIn(items, listKey);
  return new Map(items.map((item, i) => [names[i]!, item]));
}

/** True when every line kept its place: where the two differ, somebody corrected words, and moved nothing. */
function samePlaces(before: string[], after: string[]): boolean {
  const old = before.filter((words, at) => words !== after[at]);
  const corrected = after.filter((words, at) => words !== before[at]);
  return before.length === after.length && !old.some((words) => corrected.includes(words));
}

/** The same lists, with one name for each item that they share. */
function byName(lists: unknown[][], listKey: string): Map<string, unknown>[] {
  const names = lists.map((list) => namesIn(list, listKey));
  const [first, ...others] = lists.filter((list) => list.length > 0).map((list) => list.map((item) => idOrWords(item, listKey)));
  // Going by the place keeps an answer with its line when the other side corrected a word of that line.
  const placesHold =
    lists.flat().every((item) => idOf(item, listKey) === undefined) && others.every((words) => samePlaces(first!, words));
  const shared = names.filter((of) => of.length > 0).at(-1);
  return lists.map((list, i) => new Map(list.map((item, at) => [(placesHold ? shared : names[i])![at]!, item])));
}

/** True when a side put things in another order. Adding and taking away does not count. */
function movedThings(before: Map<string, unknown>, after: Map<string, unknown>): boolean {
  const kept = [...after.keys()].filter((name) => before.has(name));
  return [...before.keys()].filter((name) => after.has(name)).some((name, at) => name !== kept[at]);
}

/** The order of `first`. What only `second` has goes right after the item that it follows there. */
function inOrder(first: string[], second: string[]): string[] {
  const names: (string | undefined)[] = [...first];
  second.forEach((name, at) => {
    if (!names.includes(name)) names.splice(names.indexOf(second[at - 1]) + 1, 0, name);
  });
  return names as string[];
}

/**
 * Merge two versions of one value, given the version that both started from. A change that only one side
 * made is taken. Where both changed the same thing differently, that is a clash.
 */
export function mergeThreeWay<T>(
  base: unknown,
  mine: T,
  theirs: T,
  { stands, emptyCounts = false, counts = () => true }: MergeRules,
): { merged: T; clashes: Clash[] } {
  const clashes: Clash[] = [];
  const mineStands = (path: string[]) => (typeof stands === 'function' ? stands(path) : stands) === 'mine';

  const merge = (path: string[], was: unknown, left: unknown, right: unknown): unknown => {
    if (sameJson(left, right) || sameJson(right, was)) return left;
    if (sameJson(left, was)) return right;

    // A list or a map of items that became empty is often saved as missing, so the two mean the same.
    const sides = [was, left, right];
    const allAre = (is: (value: unknown) => boolean) => sides.every((value) => isMissing(value) || is(value));

    if ((isObject(left) && isObject(right)) || allAre(isMapOfItems)) {
      const [before, l, r] = sides.map((value) => (isObject(value) ? value : {})) as [PlainObject, PlainObject, PlainObject];
      return Object.fromEntries(
        [...new Set([...Object.keys(r), ...Object.keys(l)])]
          .map((key) => [key, merge([...path, key], before[key], l[key], r[key])] as const)
          .filter(([, value]) => value !== undefined),
      );
    }

    const key = path.at(-1) ?? '';
    if (key !== LIST_AS_ONE_VALUE && allAre(Array.isArray)) {
      const lists = sides.map((value) => (Array.isArray(value) ? value : []));
      const [before, l, r] = byName(lists, key) as [Map<string, unknown>, Map<string, unknown>, Map<string, unknown>];
      const leftMoved = movedThings(before, l);
      const leftFirst = leftMoved === movedThings(before, r) ? mineStands(path) : leftMoved;
      const [first, second] = leftFirst ? [l, r] : [r, l];
      const items = inOrder([...first.keys()], [...second.keys()]).flatMap((name) => {
        const known = clashes.length;
        const item = merge([...path, name], before.get(name), l.get(name), r.get(name));
        return item === undefined ? [] : [{ item, inside: clashes.slice(known) }];
      });
      // A line that one side corrected goes by its new words from here on, and so do the clashes in it.
      const merged = items.map(({ item }) => item);
      const names = namesIn(merged, key);
      items.forEach(({ inside }, at) => inside.forEach((clash) => (clash.path[path.length] = names[at]!)));
      return merged;
    }

    if (isObject(was) && left === undefined && !counts(path, was, right)) return left;
    if (isObject(was) && right === undefined && !counts(path, was, left)) return right;
    const standing = mineStands(path) ? left : right;
    if (isEmpty(left) && isEmpty(right)) return standing;
    if (!emptyCounts && isEmpty(left)) return right;
    if (!emptyCounts && isEmpty(right)) return left;
    clashes.push({ path, mine: left, theirs: right });
    return standing;
  };

  return { merged: merge([], base, mine, theirs) as T, clashes };
}

/** The value at the end of a clash's path. `undefined` when an item on the way is gone. */
export function valueAt(value: unknown, [key, ...rest]: string[], listKey = ''): unknown {
  if (key === undefined) return value;
  if (Array.isArray(value)) return valueAt(value[namesIn(value, listKey).indexOf(key)], rest, key);
  return isObject(value) ? valueAt(value[key], rest, key) : undefined;
}

/**
 * Where a path of `from` leads in `to`, another version of it. A line of the lyrics goes by its words, and
 * those can be others there. Undefined when an item on the way is gone.
 */
export function pathIn(from: unknown, to: unknown, [key, ...rest]: string[], listKey = ''): string[] | undefined {
  if (key === undefined) return [];
  let [was, is, name]: [unknown, unknown, string] = [undefined, undefined, key];
  if (Array.isArray(from) && Array.isArray(to)) {
    const at = namesIn(from, listKey).indexOf(key);
    const [before, after] = byName([from, to], listKey).map((items) => [...items.keys()]) as [string[], string[]];
    const place = after.indexOf(before[at] ?? key);
    [was, is, name] = [from[at], to[place], namesIn(to, listKey)[place] ?? key];
  } else if (isObject(from) && isObject(to)) {
    [was, is] = [from[key], to[key]];
  }
  if (rest.length > 0 && is === undefined) return undefined;
  const next = pathIn(was, is, rest, key);
  return next && [name, ...next];
}

/** A copy with another value at the end of a clash's path. The same value when an item on the way is gone. */
export function replaceAt<T>(value: T, [key, ...rest]: string[], next: unknown, listKey = ''): T {
  if (key === undefined) return next as T;
  if (Array.isArray(value)) {
    const at = namesIn(value, listKey).indexOf(key);
    return value.map((item: unknown, i) => (i === at ? replaceAt(item, rest, next, key) : item)) as T;
  }
  if (!isObject(value)) return value;
  const { [key]: now, ...others } = value;
  const replaced = replaceAt(now, rest, next, key);
  return (replaced === undefined ? others : { ...value, [key]: replaced }) as T;
}
