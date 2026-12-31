import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createSeededRandom } from '../../shared/test/deterministicRandom';
import {
  playHistory,
  randomHistory,
  shrinkHistory,
  type LibraryApp,
  type World,
} from '../../shared/drive/test/deviceHistories';
import type { DirtySyncRow, RepertoireExtrasRow } from '../db/encoreDb';
import { latest } from '../db/rowClock';
import type { EncoreSong } from '../types';
import { defaultRepertoireExtrasRow } from './repertoireWire';
import {
  FOLDERS,
  LIBRARY_FILE_ID,
  openEncoreDevices,
  openEncoreTab,
  openOlderDatabase,
  openTestDrive,
  testSong,
  TOKEN,
  type EncoreTab,
} from './test/encoreSyncTab';

/*
 * A few devices, one Drive, and Encore's real sync and database code. What must hold after any history is
 * in `deviceHistories.ts`.
 *
 * Each run plays the same few histories in some seconds. Thousands of them, which takes minutes:
 * ENCORE_SYNC_SOAK=1 npx vitest run <this file>
 */
const SOAK = process.env.ENCORE_SYNC_SOAK === '1';
const HOUR = 3_600_000;
const TIMEOUT = SOAK ? 60 * 60_000 : 60_000;

const worlds = [
  ['equal clocks', { clocksOff: 0, trouble: false }],
  ['clocks off by up to 26 hours', { clocksOff: 26 * HOUR, trouble: false }],
  ['clocks off, requests that fail or land late, tabs that close', { clocksOff: 26 * HOUR, trouble: true }],
] as const;
const everyWorld = [true, false].flatMap((etagReadable) =>
  worlds.map(([name, world]): [string, World] => [
    `${name}, version tag ${etagReadable ? 'readable' : 'hidden'}`,
    { ...world, etagReadable },
  ]),
);

/** Play `count` histories. Returns the first that breaks a rule, made as short as it gets, in words. */
async function firstBroken(app: LibraryApp, world: World, count: number, length: number): Promise<string | undefined> {
  const failing: { rule: string; seed: number; history: ReturnType<typeof randomHistory> }[] = [];
  for (let seed = 1; seed <= count; seed++) {
    const history = randomHistory(seed, { ...world, devicesAreNew: seed % 4 === 0 }, length);
    const [rule] = await playHistory(app, history);
    if (rule) failing.push({ rule, seed, history });
  }
  const [first] = failing;
  if (!first) return undefined;
  const shortest = await shrinkHistory(first.history, async (h) => (await playHistory(app, h)).includes(first.rule));
  const lines: string[] = [];
  const broken = await playHistory(app, shortest, (line) => lines.push(line));
  return [
    `${failing.length} of ${count} histories break a rule: ${failing.map(({ seed }) => seed).join()}. The first, made short:`,
    ...lines,
    ...broken.map((rule) => `-> ${rule}`),
  ].join('\n');
}

beforeAll(() => void vi.useFakeTimers({ toFake: ['Date'] }));
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('no words are lost and nothing taken away comes back', () => {
  let twoDevices: LibraryApp;
  let threeDevices: LibraryApp;
  beforeAll(async () => {
    twoDevices = await openEncoreDevices(2, 2);
    threeDevices = await openEncoreDevices(3, 1);
  });

  it.each(everyWorld)('two devices with two tabs each: %s', async (_name, world) => {
    expect(await firstBroken(twoDevices, world, SOAK ? 1000 : 16, 90)).toBeUndefined();
  }, TIMEOUT);

  it.each(everyWorld.filter(([, world]) => world.etagReadable))('three devices: %s', async (_name, world) => {
    expect(await firstBroken(threeDevices, world, SOAK ? 1000 : 8, 90)).toBeUndefined();
  }, TIMEOUT);
});

/**
 * A device that runs the code from before version 8, on the tables of that code. Row by row, the copy with the
 * newest clock wins. That code asks for the time of the file only after it has read or sent it.
 */
async function openOlderDevice(browser: IDBFactory, drive: ReturnType<typeof openTestDrive>) {
  const db = await openOlderDatabase(browser);
  const songs = db.table<EncoreSong, string>('songs');
  const settings = db.table<RepertoireExtrasRow, string>('repertoireExtras');
  const marks = db.table<DirtySyncRow, string>('dirtySync');
  const at = () => new Date().toISOString();
  const settingsNow = async () => (await settings.get('default')) ?? defaultRepertoireExtrasRow('');
  const noteChange = (rowId: string, op: DirtySyncRow['op']) =>
    marks.put({ id: `song:${rowId}`, kind: 'song', rowId, op, markedAt: at() });
  const noteSync = async (when: 'lastSuccessfulPullAt' | 'lastSuccessfulPushAt') =>
    db.table('syncMeta').put({
      ...(await db.table('syncMeta').get('default')),
      ...FOLDERS,
      id: 'default',
      repertoireFileId: LIBRARY_FILE_ID,
      lastRemoteModified: drive.libraryFile().modifiedTime,
      lastSyncedLocalMaxUpdatedAt: latest(...[...(await songs.toArray()), await settingsNow()].map((row) => row.updatedAt)),
      [when]: at(),
    });
  /** `meanwhile` happens after it has read the file, and before it asks for the time of it. */
  async function pull(meanwhile = async () => {}) {
    const file = drive.readLibrary();
    const now = await settingsNow();
    const deletedSongIds = { ...file.deletedSongIds, ...now.deletedSongIds };
    const rows = new Map((await songs.toArray()).map((song) => [song.id, song]));
    for (const song of file.songs) if (song.updatedAt > (rows.get(song.id)?.updatedAt ?? '')) rows.set(song.id, song);
    await songs.clear();
    await songs.bulkPut([...rows.values()].filter(({ id, updatedAt }) => updatedAt > (deletedSongIds[id] ?? '')));
    await settings.put({ ...now, deletedSongIds, updatedAt: latest(now.updatedAt, file.exportedAt) });
    await marks.clear();
    await meanwhile();
    await noteSync('lastSuccessfulPullAt');
  }
  /** A small save: it sends all that it has, without a look at the file. */
  async function send() {
    drive.writeLibrary(await songs.toArray(), [], { deletedSongIds: (await settingsNow()).deletedSongIds });
    await marks.clear();
    await noteSync('lastSuccessfulPushAt');
  }
  return {
    close: () => db.close(),
    song: (id: string) => songs.get(id),
    songs: () => songs.toArray(),
    async save(song: EncoreSong) {
      await songs.put({ ...song, updatedAt: at() });
      await noteChange(song.id, 'upsert');
    },
    async delete(id: string) {
      await songs.delete(id);
      const now = await settingsNow();
      await settings.put({ ...now, deletedSongIds: { ...now.deletedSongIds, [id]: at() }, updatedAt: at() });
      await noteChange(id, 'delete');
    },
    pull,
    send,
    async sync() {
      const hasUnsent = (await marks.count()) > 0;
      await pull();
      if (hasUnsent) await send();
    },
  };
}

/**
 * Three devices that run older code get the new one at different moments, with unsent changes or none. An old
 * tab stays open beside the new one. A device goes back to the older code and gets the new one again. Other
 * devices save at any moment, also while older code asks Drive for the time of the file.
 *
 * Each code on each device works on songs of its own, so each song must end up as it was left there.
 */
describe('devices that get this code one after the other', () => {
  const installed: { browser: IDBFactory; tab: EncoreTab }[] = [];
  beforeAll(async () => {
    for (let i = 0; i < 3; i++) {
      const browser = new IDBFactory();
      installed.push({ browser, tab: await openEncoreTab(browser) });
    }
  });

  async function play(seed: number, etagReadable: boolean): Promise<string[]> {
    const random = createSeededRandom(seed);
    const pick = <T,>(items: readonly T[]): T | undefined => items[Math.floor(random() * items.length)];
    let now = Date.parse('2026-01-01T00:00:00.000Z');
    vi.setSystemTime(now);
    const drive = openTestDrive(etagReadable, () => now);
    const left = new Map<string, string>();
    const lines: string[] = [];

    interface Device {
      name: string;
      clock: number;
      browser: IDBFactory;
      tab: EncoreTab;
      isNew: boolean;
      wasNew: boolean;
      older?: Awaited<ReturnType<typeof openOlderDevice>>;
    }
    const devices: Device[] = [];
    for (const [i, { browser, tab }] of installed.entries()) {
      await tab.encoreDb.delete();
      const older = await openOlderDevice(browser, drive);
      devices.push({ name: `${i}`, clock: Math.round((random() * 2 - 1) * 26 * HOUR), browser, tab, isNew: false, wasNew: false, older });
      left.set(`${i} older:0`, 'first title');
    }
    drive.writeLibrary([...left].map(([id, title]) => testSong(id, title, { updatedAt: '2025-12-01T00:00:00.000Z' })));

    async function on<T>({ clock }: Device, run: () => Promise<T>): Promise<T> {
      now += 1 + Math.floor(random() * 60_000);
      vi.setSystemTime(now + clock);
      return run();
    }
    async function change(device: Device, isOlder: boolean) {
      const { name, tab, older, wasNew } = device;
      const hand = `${name} ${isOlder ? 'older' : 'newer'}:`;
      const id = pick([...left.keys()].filter((key) => key.startsWith(hand)));
      const what = random();
      const title = `title ${lines.length}`;
      await on(device, async () => {
        const song = id && (isOlder ? await older!.song(id) : await tab.song(id));
        if (!id || !song || what < 0.3) {
          const added = `${hand}${lines.length}`;
          await (isOlder ? older!.save(testSong(added, title)) : tab.addSong(testSong(added, title)));
          left.set(added, title);
          lines.push(`${added} is added: ${title}`);
        } else if (what < 0.8 || (isOlder && wasNew)) {
          // After a roll-back older code deletes nothing here: a delete that it could not send may come back.
          await (isOlder ? older!.save({ ...song, title }) : tab.editSong(id, { title }));
          left.set(id, title);
          lines.push(`${id} is changed: ${title}`);
        } else {
          await (isOlder ? older!.delete(id) : tab.deleteLibraryRows({ songIds: [id] }));
          left.delete(id);
          lines.push(`${id} is deleted`);
        }
      });
    }
    async function sync(device: Device, isOlder: boolean) {
      lines.push(`${device.name} syncs with the ${isOlder ? 'older' : 'new'} code`);
      if (isOlder) return on(device, () => device.older!.sync());
      const result = await on(device, () => device.tab.syncRepertoire(TOKEN));
      if (!result.ok) lines.push(`BROKEN: ${JSON.stringify(result)}`);
    }
    /** A question may come, but only one that has the last words of whoever works on the song. */
    async function syncNew(device: Device) {
      const { tab } = device;
      await sync(device, false);
      for (let asked = await tab.questions(); asked.length > 0; asked = await tab.questions()) {
        for (const { question, here } of asked) {
          const last = left.get(question.rowId);
          const isKnown = [here, ...question.others].includes(last);
          lines.push(`${isKnown ? 'asks' : 'BROKEN: asks'} about ${question.rowId}: ${here} or ${question.others.join(' or ')}`);
          await on(device, () => tab.answerQuestions([{ question, here, keep: here === last ? 'here' : 'drive' }]));
        }
        await sync(device, false);
      }
    }
    async function openNew(device: Device) {
      lines.push(`${device.name} starts the new code`);
      Object.assign(device, { isNew: true, wasNew: true });
      await on(device, () => device.tab.encoreDb.open());
      await syncNew(device);
    }
    async function update(device: Device) {
      const other = pick(devices.filter((d) => d !== device))!;
      if (random() < 0.6) {
        await sync(device, true);
        lines.push(`${device.name} reads the file with the older code, and before it asks for the time:`);
        await on(device, () =>
          device.older!.pull(async () => {
            const isOlder = !other.isNew;
            await change(other, isOlder);
            await sync(other, isOlder);
            vi.setSystemTime(now + device.clock);
          }),
        );
        // Older code would now write over what the other device saved. So it sends nothing more.
        if (random() < 0.5) await change(device, true);
      }
      if (random() < 0.5) closeOlder(device);
      await openNew(device);
    }
    function closeOlder(device: Device) {
      lines.push(`${device.name} closes the older code`);
      device.older?.close();
      device.older = undefined;
    }

    for (const device of devices) {
      await sync(device, true);
    }
    for (let i = 0; i < 40; i++) {
      const device = pick(devices)!;
      const isOlder = !device.isNew || (device.older !== undefined && random() < 0.5);
      const what = random();
      if (what < 0.5) await change(device, isOlder);
      else if (what < 0.8) await sync(device, isOlder);
      else if (!device.isNew) await update(device);
      else {
        lines.push(`${device.name} closes the new code`);
        device.tab.encoreDb.close();
        if (device.older) closeOlder(device);
        if (random() < 0.5) await openNew(device);
        else {
          lines.push(`${device.name} goes back to the older code`);
          device.isNew = false;
          device.older = await openOlderDevice(device.browser, drive);
        }
      }
    }

    // In the end some devices still run the older code, and must hold the same. Those that went back to it get
    // the new one again, because older code cannot read what the new one had not sent.
    for (const device of devices) {
      if (device.isNew && device.older) {
        closeOlder(device);
        device.tab.encoreDb.close();
        await openNew(device);
      } else if (!device.isNew && (device.wasNew || random() < 0.7)) await update(device);
    }
    for (let round = 0; round < 3; round++) {
      for (const device of devices) {
        if (device.isNew) await syncNew(device);
        else await sync(device, true);
      }
    }
    const isWhole = (where: string, songs: readonly EncoreSong[]) => {
      const now = new Map(songs.map(({ id, title }) => [id, title]));
      for (const id of new Set([...left.keys(), ...now.keys()])) {
        if (left.get(id) !== now.get(id)) lines.push(`BROKEN: ${id} should be ${left.get(id)}, and ${where} has ${now.get(id)}`);
      }
    };
    isWhole('Drive', drive.readLibrary().songs);
    for (const { name, isNew, tab, older } of devices) {
      isWhole(name, isNew ? await tab.encoreDb.songs.toArray() : await older!.songs());
      older?.close();
    }
    return lines;
  }

  /**
   * All work on one song, each in a field of its own. The title belongs to the one place that still runs older
   * code: a phone, or an old tab beside the new one. It sends the whole song as it last read it. So Encore may
   * have to ask. The last words can be on their way still, and then neither answer is right yet.
   */
  async function playOneSong(seed: number, etagReadable: boolean): Promise<string[]> {
    const random = createSeededRandom(seed);
    const lines: string[] = [];
    let now = Date.parse('2026-01-01T00:00:00.000Z');
    vi.setSystemTime(now);
    const drive = openTestDrive(etagReadable, () => now);
    const left: Record<string, string> = { title: 'first title', journalMarkdown: 'first notes', performanceKey: 'C' };
    drive.writeLibrary([testSong('s1', left.title!, { ...left, updatedAt: '2025-12-01T00:00:00.000Z' })]);

    for (const { tab } of installed) await tab.encoreDb.delete();
    const older = await openOlderDevice(installed[random() < 0.5 ? 0 : 2]!.browser, drive);
    const clocks = installed.map(() => Math.round((random() * 2 - 1) * 26 * HOUR));
    async function on(device: number, what: string, run: () => Promise<unknown>) {
      now += 1 + Math.floor(random() * 60_000);
      vi.setSystemTime(now + clocks[device]!);
      lines.push(what);
      await run();
    }
    const newer = [['laptop', 'journalMarkdown'], ['tablet', 'performanceKey']] as const;
    async function sync(device: 0 | 1) {
      const { tab } = installed[device]!;
      const [name] = newer[device];
      await on(device, `${name} syncs`, () => tab.syncRepertoire(TOKEN));
      const asked = await tab.questions();
      for (const { question, here } of asked) {
        const keep = here === left[question.path[0]!] ? 'here' : 'drive';
        await on(device, `${name} picks "${keep}" of ${here} or ${question.others.join(' or ')}`, () =>
          tab.answerQuestions([{ question, here, keep }]),
        );
      }
      if (asked.length > 0) await on(device, `${name} syncs`, () => tab.syncRepertoire(TOKEN));
    }

    await on(2, 'older code syncs', () => older.sync());
    await installed[0]!.tab.encoreDb.open();
    await sync(0);
    // The tablet comes later. The first file that it reads can be one that the new code has written.
    const tabletComes = Math.floor(random() * 15);
    for (let i = 0; i < 30; i++) {
      if (i === tabletComes) {
        await installed[1]!.tab.encoreDb.open();
        await sync(1);
      }
      const device = i < tabletComes || random() < 0.5 ? 0 : 1;
      const [name, field] = newer[device];
      const what = random();
      if (what < 0.35) {
        left[field] = `${field} ${i}`;
        await on(device, `${name} writes ${left[field]}`, () => installed[device]!.tab.editSong('s1', { [field]: left[field] }));
      } else if (what < 0.7) await sync(device);
      else if (what < 0.8) await on(2, 'older code reads', () => older.pull());
      else {
        left.title = `title ${i}`;
        await on(2, `older code writes ${left.title} and sends`, async () => {
          await older.save({ ...(await older.song('s1'))!, title: left.title! });
          await older.send();
        });
      }
    }
    for (let round = 0; round < 3; round++) for (const device of [0, 1] as const) await sync(device);
    older.close();
    for (const [where, song] of [
      ['Drive', drive.readLibrary().songs[0]],
      ['the laptop', await installed[0]!.tab.song('s1')],
      ['the tablet', await installed[1]!.tab.song('s1')],
    ] as const) {
      for (const [field, value] of Object.entries(left)) {
        const has = (song as Record<string, unknown> | undefined)?.[field];
        if (has !== value) lines.push(`BROKEN: ${field} should be ${value}, and ${where} has ${has}`);
      }
    }
    return lines;
  }

  it.each(
    [true, false].flatMap((etagReadable) => [
      { name: 'each song ends up as it was left', run: play, etagReadable },
      { name: 'each field of one song ends up as it was left', run: playOneSong, etagReadable },
    ]),
  )('$name (version tag readable: $etagReadable)', async ({ run, etagReadable }) => {
    for (let seed = 1; seed <= (SOAK ? 1000 : 15); seed++) {
      const lines = await run(seed, etagReadable);
      if (lines.some((line) => line.startsWith('BROKEN'))) expect.fail([`seed ${seed}`, ...lines].join('\n'));
    }
  }, TIMEOUT);
});
