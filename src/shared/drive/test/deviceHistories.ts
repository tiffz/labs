import { vi } from 'vitest';
import { createSeededRandom } from '../../test/deterministicRandom';
import { createInMemoryDriveFake, serveInMemoryDrive, type InMemoryDriveFake, type RequestFate } from './inMemoryDriveFake';

/*
 * Random histories of a few devices that share one library on Drive, played through an app's real sync.
 *
 * People add, type, take away, undo and answer. Editors stay open while the library moves on under them.
 * Syncs run side by side: every Drive request waits until the history lets it go, and then it may fail,
 * lose its answer or land late. Tabs close in the middle. At the end the trouble stops, and everybody
 * syncs and answers until nothing moves any more.
 *
 * The check needs no clock. Every text is typed only once, and the history remembers who replaced it
 * having seen it. So in the end:
 *
 * - what nobody has replaced or taken away, having seen it, is there;
 * - what somebody replaced is gone, and so is a thing that somebody took away. Such a thing comes back
 *   only when somebody else, who had not seen that, changed something in it. Then it may be an older one;
 * - all devices and Drive hold the same, and quiet devices write nothing.
 */

/** What a person sees, by place. `song:1/title` holds a text. `song:1/tag:4` is a thing, and holds its own name. */
export type View = ReadonlyMap<string, string>;

/** What a person can do with each kind of thing: type texts in it, and put other things in it. `''` is the library. */
export type Kinds = Readonly<
  Record<string, { texts: readonly string[]; holds: readonly string[]; /** Nobody adds a second one. */ single?: boolean }>
>;

export type Change =
  /** An empty text clears the place. */
  | { do: 'type'; place: string; text: string }
  /** `text` goes in the first text of the new thing, when its kind has any. */
  | { do: 'add'; place: string; text: string }
  | { do: 'remove'; place: string };

export type UndoStep = { undo: () => Promise<void>; redo: () => Promise<void> };

/** What the app asks: one side or the other. Usually that is one text each. */
export type Question = {
  here: readonly string[];
  onDrive: readonly string[];
  /** Texts that it asks about later. */
  waiting?: readonly string[];
};

export interface DeviceTab {
  view(): Promise<View>;
  /** Open a screen on the thing at `place`. What it saves later starts from what it shows now. */
  open(place: string): Promise<(change: Change) => Promise<UndoStep>>;
  /** `save` is the small one after an edit. Returns the error that a person would see. */
  sync(kind: 'save' | 'sync'): Promise<string | undefined>;
  questions(): Promise<Question[]>;
  /** False when the app asks again, because a text has changed since the question was shown. */
  answer(question: Question, keep: 'here' | 'onDrive'): Promise<boolean>;
  /** The tab closes and opens again: it forgets what it had in memory. */
  reopen(): void;
}

export interface LibraryApp {
  kinds: Kinds;
  /** The tabs of each device. Each tab asks Drive with a token of its own: `token(device, tab)`. */
  devices: DeviceTab[][];
  /** Forget everything on every device, and put a small library on Drive. */
  startOver(drive: InMemoryDriveFake): Promise<void>;
  viewOfDrive(drive: InMemoryDriveFake): View;
  /** All devices go on with a new version of the app. */
  update?(): Promise<void>;
}

export const token = (device: number, tab: number): string => `device-${device}-tab-${tab}`;

export interface World {
  /** How far a device's clock can be off, in milliseconds. */
  clocksOff: number;
  /** True when Drive lets the page read the version tag, so that it refuses a write over another version. */
  etagReadable: boolean;
  /** Requests fail, lose their answer or land late, and tabs close in the middle of a sync. */
  trouble: boolean;
  /** No device has synced before the history starts. */
  devicesAreNew?: boolean;
  /** After how many things that happen the app gets its new version. Until then, each sync runs alone. */
  updatesAfter?: number;
}

/** Four random numbers make one thing that happens. What they mean depends on what is possible then. */
type Happening = readonly [who: number, what: number, which: number, luck: number];
export type History = { world: World; clocks: readonly number[]; happenings: readonly Happening[] };

export function randomHistory(seed: number, world: World, length: number): History {
  const random = createSeededRandom(seed);
  return {
    world,
    clocks: Array.from({ length: 8 }, () => Math.round((random() * 2 - 1) * world.clocksOff)),
    happenings: Array.from({ length }, () => [random(), random(), random(), random()] as const),
  };
}

const START = Date.parse('2026-01-01T00:00:00.000Z');
const isIn = (place: string, thing: string) => thing === '' || place === thing || place.startsWith(`${thing}/`);
const kindAt = (place: string) => /(?:^|\/)([^/:]+):[^/]*$/.exec(place)?.[1];
const pickFrom = <T,>(items: readonly T[], number: number): T | undefined => items[Math.floor(number * items.length)];

type At = [place: string, text: string];

/** Whoever empties a place, or undoes something there, leaves a mark that no view shows. */
const EMPTY = 'empty since ';
const AS_BEFORE = 'as before ';
const isMark = (text: string) => text.startsWith(EMPTY) || text.startsWith(AS_BEFORE);

type Step = UndoStep & { name: string; made: At[]; replaced: At[] };

interface OpenTab {
  name: string;
  device: number;
  app: DeviceTab;
  /** The sync or answer that is under way. */
  running?: Promise<void>;
  /** Decides about the request that the tab waits for. */
  letGo?: (fate: RequestFate) => void;
  arrivedAtDrive: () => void;
  done: Step[];
  undone: Step[];
  /** A screen left open: what it showed at each place when it was opened. */
  editor?: { thing: string; shows: Map<string, string>; save: (change: Change) => Promise<UndoStep> };
  /** The questions as the open dialog shows them. */
  dialog: Question[];
}

export async function playHistory(app: LibraryApp, history: History, log?: (line: string) => void): Promise<string[]> {
  const { world, clocks, happenings } = history;
  let now = START;
  let trouble = world.trouble;
  const broken = new Set<string>();
  const tabs = app.devices.flatMap((device, d) =>
    device.map((tab, t): OpenTab => ({
      name: token(d, t), device: d, app: tab, arrivedAtDrive: () => {}, done: [], undone: [], dialog: [],
    })),
  );

  const files = createInMemoryDriveFake({ now: () => now });
  vi.setSystemTime(now);
  await app.startOver(files);
  const served = serveInMemoryDrive(files, {
    etagReadable: world.etagReadable,
    decide: ({ accessToken }) =>
      new Promise((letGo) => {
        const tab = tabs.find(({ name }) => name === accessToken)!;
        tab.letGo = letGo;
        tab.arrivedAtDrive();
      }),
  });
  vi.stubGlobal('fetch', served.fetch);

  /** Where each text was typed or each mark left, and who has replaced it or taken it away, having seen it. */
  const typed = new Map<string, string>();
  const replacedBy = new Map<string, Set<string>>();
  const isAlive = (text: string) => !replacedBy.get(text)?.size;
  const replace = (text: string, by: string) => void replacedBy.set(text, (replacedBy.get(text) ?? new Set()).add(by));
  /** What an undo or an answer brought back. It may stand, though somebody else had replaced it. */
  const chosenAgain = new Set<string>();
  /** Every text that a device has shown so far, and the marks that it left or can know of. */
  const known = app.devices.map(() => new Set<string>());
  /** The things that somebody took away, and what that device knew by then. */
  const removals: { thing: string; known: Set<string> }[] = [];
  const remove = (thing: string, { device }: OpenTab) => void removals.push({ thing, known: new Set(known[device]) });

  const shows = (view: View, at: string, text: string) => (text.startsWith(EMPTY) ? !view.has(at) : view.get(at) === text);
  /** What a tab shows in a thing. A mark of another device shows as a text that is gone. */
  function shownIn(view: View, thing: string, { device }: OpenTab): At[] {
    const lastAt = (at: string) => [...known[device]!].filter((text) => typed.get(text) === at).at(-1) ?? EMPTY;
    const isKnown = (text: string, at: string) => known[device]!.has(text) || !isMark(lastAt(at));
    return [...typed].flatMap(([text, at]): At[] =>
      isIn(at, thing) && shows(view, at, text) && (!isMark(text) || (isAlive(text) && isKnown(text, at))) ? [[at, text]] : [],
    );
  }
  for (const [place, text] of app.viewOfDrive(files)) typed.set(text, place);
  let count = 100;

  async function look(tab: OpenTab): Promise<View> {
    const view = await tab.app.view();
    for (const [, text] of shownIn(view, '', tab)) known[tab.device]!.add(text);
    return view;
  }

  const setClockOf = (tab: OpenTab) => vi.setSystemTime(now + (clocks[tab.device] ?? 0));

  /** Do `event`, and let the tab go on until it waits for Drive again or is done. */
  async function goOn(tab: OpenTab, event: () => void): Promise<void> {
    setClockOf(tab);
    const atDrive = new Promise<void>((resolve) => void (tab.arrivedAtDrive = resolve));
    event();
    await Promise.race([atDrive, tab.running]);
  }

  function start(tab: OpenTab, what: string, run: () => Promise<void>): Promise<void> {
    log?.(`${tab.name} ${what}`);
    return goOn(tab, () => {
      const running = run().finally(() => {
        if (tab.running === running) tab.running = undefined;
      });
      tab.running = running;
    });
  }

  const startSync = (tab: OpenTab, kind: 'save' | 'sync') =>
    start(tab, `starts a ${kind}`, async () => {
      const error = await tab.app.sync(kind);
      if (error) log?.(`${tab.name} ends its ${kind}: ${error}`);
      if (error && !world.trouble) broken.add(`a sync ended in an error: ${error}`);
    });

  function letGo(tab: OpenTab, fate: RequestFate): Promise<void> {
    log?.(`${tab.name}'s request: ${fate}`);
    return goOn(tab, () => {
      const decide = tab.letGo!;
      tab.letGo = undefined;
      decide(fate);
    });
  }

  function leave(tab: OpenTab, at: string, text: string) {
    typed.set(text, at);
    known[tab.device]!.add(text);
  }

  async function save(tab: OpenTab, change: Change, seen: View, save?: (change: Change) => Promise<UndoStep>) {
    setClockOf(tab);
    const name = `step ${++count}`;
    const { place } = change;
    const made: At[] = [];
    const replaced: At[] = [];
    if (change.do === 'type') {
      replaced.push(...shownIn(seen, place, tab));
      made.push([place, change.text || `${EMPTY}${name}`]);
    } else if (change.do === 'add') {
      made.push([place, place.split('/').at(-1)!]);
      const [first] = app.kinds[kindAt(place)!]!.texts;
      if (first) made.push([`${place}/${first}`, change.text]);
    } else {
      made.push([place, `${EMPTY}${name}`]);
      replaced.push(...shownIn(seen, place, tab));
      // Whoever takes a thing away has been asked about it.
      for (const { here, onDrive, waiting = [] } of await tab.app.questions()) {
        if (here.some((text) => replaced.some(([, gone]) => gone === text))) {
          for (const text of [...onDrive, ...waiting]) replaced.push([typed.get(text)!, text]);
        }
      }
    }
    log?.(`${tab.name} ${name}: ${change.do} ${place}${'text' in change ? ` "${change.text}"` : ''}${save ? ' in an editor left open' : ''}`);
    const step = await (save ?? (await tab.app.open(place)))(change);
    if (change.do === 'remove') remove(place, tab);
    for (const [, text] of replaced) replace(text, name);
    for (const [at, text] of made) leave(tab, at, text);
    // Another device's text can come up in a place that somebody empties. To undo that is to replace it.
    made.push(...shownIn(await look(tab), place, tab).filter(([at, text]) => at === place && !made.some(([, own]) => own === text)));
    tab.done.push({ ...step, name, made, replaced });
    tab.undone = [];
  }

  async function changeSomething(tab: OpenTab, what: number, which: number, luck: number): Promise<void> {
    const seen = await look(tab);
    const things = ['', ...[...seen.keys()].filter((place) => kindAt(place))];
    if (what < 0.5) {
      const places = things.flatMap((thing) =>
        app.kinds[kindAt(thing) ?? '']!.texts.map((text) => (thing ? `${thing}/${text}` : text)),
      );
      await save(tab, { do: 'type', place: pickFrom(places, which)!, text: luck < 0.1 ? '' : `text ${++count}` }, seen);
    } else if (what < 0.8) {
      const lists = things
        .flatMap((thing) => app.kinds[kindAt(thing) ?? '']!.holds.map((kind) => (thing ? `${thing}/${kind}` : kind)))
        .filter((list) => !app.kinds[list.split('/').at(-1)!]!.single || !things.some((thing) => thing.startsWith(`${list}:`)));
      await save(tab, { do: 'add', place: `${pickFrom(lists, which)}:${++count}`, text: `text ${count}` }, seen);
    } else if (things.length > 1) {
      await save(tab, { do: 'remove', place: pickFrom(things.slice(1), which)! }, seen);
    }
  }

  async function typeInEditor(tab: OpenTab, which: number, luck: number): Promise<void> {
    if (!tab.editor || luck < 0.2) {
      const shows = new Map(await look(tab));
      const thing = pickFrom([...shows.keys()].filter((place) => app.kinds[kindAt(place)!]?.texts.length), which);
      if (!thing) return;
      log?.(`${tab.name} opens an editor on ${thing}`);
      tab.editor = { thing, shows, save: await tab.app.open(thing) };
      return;
    }
    const { thing, shows } = tab.editor;
    const place = `${thing}/${pickFrom(app.kinds[kindAt(thing)!]!.texts, which)!}`;
    const text = `text ${++count}`;
    await save(tab, { do: 'type', place, text }, shows, tab.editor.save);
    shows.set(place, text);
  }

  /** Undo the last step, or make the one just undone again. */
  async function swapLast(tab: OpenTab, what: 'undo' | 'redo'): Promise<void> {
    const [from, to] = what === 'undo' ? [tab.done, tab.undone] : [tab.undone, tab.done];
    const step = from.pop();
    if (!step) return;
    log?.(`${tab.name} ${what} of ${step.name}`);
    setClockOf(tab);
    const before = await look(tab);
    await step[what]();
    const after = await look(tab);
    to.push(step);
    const [goes, comes] = what === 'undo' ? [step.made, step.replaced] : [step.replaced, step.made];
    const [by, notBy] = what === 'undo' ? [`undo of ${step.name}`, step.name] : [step.name, `undo of ${step.name}`];
    // Only what the step itself did can be taken back. If anything else goes, it is lost.
    for (const [at, text] of goes) {
      if (!shows(before, at, text) || shows(after, at, text)) continue;
      if (kindAt(at) && !isMark(text)) remove(at, tab);
      replace(text, by);
      leave(tab, at, `${AS_BEFORE}${++count}`);
    }
    for (const [at, text] of comes) {
      if (shows(before, at, text) || !shows(after, at, text)) continue;
      replacedBy.get(text)?.delete(notBy);
      chosenAgain.add(text);
    }
    // Who undoes a step sees what was under it. To redo it is to replace that.
    if (what === 'undo') step.replaced = step.made.flatMap(([at]) => shownIn(after, at, tab)).concat(step.replaced);
  }

  async function answer(tab: OpenTab, question: Question, keep: 'here' | 'onDrive'): Promise<void> {
    const name = `answer ${++count}`;
    await start(tab, `${name}: keeps "${question[keep]}", not "${question[keep === 'here' ? 'onDrive' : 'here']}"`, async () => {
      if (!(await tab.app.answer(question, keep))) return;
      const { here, onDrive, waiting = [] } = question;
      const places = [...here, ...onDrive].map((text) => typed.get(text));
      // Whoever answers says what stands there, over all that this device has shown there before.
      for (const [text, at] of typed) {
        const isKnown = known[tab.device]!.has(text) || here.includes(text) || onDrive.includes(text);
        if (places.includes(at) && isKnown && !question[keep].includes(text) && !waiting.includes(text)) replace(text, name);
      }
      for (const text of question[keep]) chosenAgain.add(text);
      // To keep the text of this device is to change what Drive holds.
      if (keep === 'here') for (const at of new Set(places)) if (at) leave(tab, at, `${AS_BEFORE}${++count}`);
    });
  }

  function fateFor(luck: number): RequestFate {
    if (!trouble || luck > 0.2) return 'answered';
    return luck < 0.06 ? 'lost' : luck < 0.12 ? 'lands late' : 'landed, answer lost';
  }

  const finish = async (tab: OpenTab) => {
    while (tab.letGo) await letGo(tab, 'answered');
    await tab.running;
  };
  for (const tab of world.devicesAreNew ? [] : tabs.filter((t, i) => t.device !== tabs[i - 1]?.device)) {
    await startSync(tab, 'sync');
    await finish(tab);
  }

  const { updatesAfter = 0 } = world;
  for (const [i, [who, what, which, luck]] of happenings.entries()) {
    now += 1 + Math.floor(luck * 60_000);
    if (i === updatesAfter && app.update) {
      await app.update();
      for (const tab of tabs) Object.assign(tab, { done: [], undone: [] });
    }
    if (i < updatesAfter) {
      const tab = pickFrom(tabs, who)!;
      if (what < 0.7) await changeSomething(tab, what / 0.7, which, luck);
      else await startSync(tab, luck < 0.5 ? 'save' : 'sync');
      await finish(tab);
      continue;
    }
    if (served.late.length > 0 && which < 0.1) served.landLate();
    const tab = pickFrom(tabs, who)!;
    const waiting = tabs.filter((t) => t.letGo);
    if (what < 0.26) {
      await changeSomething(tab, what / 0.26, which, luck);
      // Online, a small save follows every change.
      if (luck < 0.4 && !tab.running) await startSync(tab, 'save');
    } else if (what < 0.36) await typeInEditor(tab, which, luck);
    else if (what < 0.43) await swapLast(tab, luck < 0.7 ? 'undo' : 'redo');
    else if (what < 0.47) {
      if (tab.dialog.length === 0 || luck < 0.2) tab.dialog = await tab.app.questions();
      else if (!tab.running) await answer(tab, tab.dialog.shift()!, luck < 0.6 ? 'here' : 'onDrive');
    } else if (what < 0.6) {
      if (!tab.running) await startSync(tab, luck < 0.5 ? 'save' : 'sync');
    } else if (what < 0.63 && trouble) {
      // The tab closes. What it sent may still arrive.
      if (tab.letGo && luck < 0.5) tab.letGo('lands late, nobody waits');
      if (tab.running) log?.(`${tab.name} closes in the middle of a sync`);
      Object.assign(tab, { running: undefined, letGo: undefined, editor: undefined, dialog: [], done: [], undone: [] });
      tab.app.reopen();
    } else if (waiting.length > 0) await letGo(pickFrom(waiting, which)!, fateFor(luck));
  }

  // The trouble is over: what is under way arrives, and everybody syncs and answers until nothing moves.
  trouble = false;
  while (served.late.length > 0) served.landLate();
  for (const tab of tabs) await finish(tab);
  const versionOnDrive = () => [...files.files.values()].map(({ version }) => version).join();
  let stillMoves = true;
  for (let round = 0; round < 12 && stillMoves; round++) {
    stillMoves = false;
    for (const tab of tabs) {
      now += 60_000;
      const before = versionOnDrive();
      for (let i = 0; i < 20; i++) {
        const [question] = await tab.app.questions();
        if (!question) break;
        stillMoves = true;
        await answer(tab, question, (round + i) % 2 ? 'here' : 'onDrive');
        await finish(tab);
      }
      await startSync(tab, 'sync');
      await finish(tab);
      if (versionOnDrive() !== before || (await tab.app.questions()).length > 0) stillMoves = true;
    }
  }
  if (stillMoves) broken.add('quiet devices keep writing or asking');

  const onDrive = app.viewOfDrive(files);
  const asText = (view: View) => JSON.stringify([...view].sort());
  for (const tab of tabs) {
    const here = await tab.app.view();
    if (asText(here) === asText(onDrive)) continue;
    broken.add('a device and Drive end up different');
    for (const [at, text] of here) if (onDrive.get(at) !== text) log?.(`only on ${tab.name}: ${at} "${text}"`);
    for (const [at, text] of onDrive) if (here.get(at) !== text) log?.(`not on ${tab.name}: ${at} "${text}"`);
  }
  const alive = [...typed].filter(([text]) => isAlive(text));
  /** Settings never ask: of two changes, one stands. */
  const oneStands = (at: string) =>
    !at.includes('/') &&
    !kindAt(at) &&
    [...alive.map(([text]) => text), ...chosenAgain].some((text) => typed.get(text) === at && shows(onDrive, at, text));
  for (const [text, at] of alive) {
    if (isMark(text) || onDrive.get(at) === text || oneStands(at)) continue;
    broken.add(kindAt(at) ? 'something that somebody added is gone' : 'something that somebody typed is gone');
    log?.(`GONE: ${at} "${text}", now "${onDrive.get(at)}"`);
  }
  // A thing is back for whoever changed something in it, when those who took it away did not know of that.
  const isBack = (gone: string) =>
    removals.every(
      ({ thing, known: then }) =>
        thing !== gone || [...typed].some(([text, at]) => at !== gone && isIn(at, gone) && !then.has(text)),
    );
  for (const [at, text] of onDrive) {
    if (typed.get(text) !== at) broken.add(`something is there that nobody made: ${at}`);
    // What was only ever on one device can be gone for good. What somebody then typed in it stays without it.
    const [around = ''] = at.split('/');
    if (kindAt(around) && !onDrive.has(around) && known.filter((texts) => texts.has(around)).length > 1) {
      broken.add('something is there without the thing around it');
      log?.(`ALONE: ${at} "${text}"`);
    }
    if (!isAlive(text) && !chosenAgain.has(text) && !removals.some(({ thing }) => isIn(at, thing) && isBack(thing))) {
      broken.add('something that somebody replaced or took away is back');
      log?.(`BACK: ${at} "${text}", replaced by ${[...replacedBy.get(text)!].join()}`);
    }
  }
  return [...broken];
}

/** Drop what happens, piece by piece, for as long as the history still fails. */
export async function shrinkHistory(history: History, stillFails: (h: History) => Promise<boolean>): Promise<History> {
  let shortest = history;
  for (let size = Math.ceil(history.happenings.length / 2); size >= 1; size = size === 1 ? 0 : Math.ceil(size / 2)) {
    for (let at = 0; at < shortest.happenings.length; ) {
      const happenings = shortest.happenings.filter((_, i) => i < at || i >= at + size);
      const shorter = { ...shortest, happenings };
      if (await stillFails(shorter)) shortest = shorter;
      else at += size;
    }
  }
  return shortest;
}
