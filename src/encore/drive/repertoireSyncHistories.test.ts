import 'fake-indexeddb/auto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createSeededRandom } from '../../shared/test/deterministicRandom';
import {
  playHistory,
  randomHistory,
  shrinkHistory,
  type LibraryApp,
  type World,
} from '../../shared/drive/test/deviceHistories';
import type { EncoreSong } from '../types';
import {
  openEncoreDevices,
  openEncoreTab,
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

/** A device that still runs the code from before `saves`: row by row, the copy with the newest clock wins. */
function openOlderDevice(drive: ReturnType<typeof openTestDrive>) {
  let songs = new Map<string, EncoreSong>();
  let deletedSongIds: Record<string, string> = {};
  let isSent = true;
  return {
    titles: () => [...songs.values()].map((song) => song.title).sort(),
    save(song: EncoreSong) {
      songs.set(song.id, { ...song, updatedAt: new Date().toISOString() });
      isSent = false;
    },
    delete(id: string) {
      songs.delete(id);
      deletedSongIds[id] = new Date().toISOString();
      isSent = false;
    },
    sync() {
      const file = drive.readLibrary();
      for (const song of file.songs) {
        const mine = songs.get(song.id);
        if (!mine || song.updatedAt > mine.updatedAt) songs.set(song.id, song);
      }
      deletedSongIds = { ...file.deletedSongIds, ...deletedSongIds };
      songs = new Map([...songs].filter(([id, song]) => song.updatedAt > (deletedSongIds[id] ?? '')));
      if (!isSent) drive.writeLibrary([...songs.values()], [], { deletedSongIds });
      isSent = true;
    },
  };
}

describe('with a device on the older code', () => {
  let laptop: EncoreTab;
  beforeAll(async () => void (laptop = await openEncoreTab()));

  it.each([true, false])('each song ends up as the one device that works on it left it (version tag readable: %s)', async (etagReadable) => {
    for (let seed = 1; seed <= (SOAK ? 1000 : 20); seed++) {
      const random = createSeededRandom(seed);
      const laptopIsOff = Math.round((random() * 2 - 1) * 26 * HOUR);
      let now = Date.parse('2026-01-01T00:00:00.000Z');
      const playOnLaptop = () => vi.setSystemTime(now + laptopIsOff);
      const playOnPhone = () => vi.setSystemTime(now);
      playOnPhone();
      const drive = openTestDrive(etagReadable);
      drive.writeLibrary([testSong('laptop:0', 'first'), testSong('phone:0', 'second')]);
      await laptop.forgetEverything();
      const phone = openOlderDevice(drive);
      const left = new Map([['laptop:0', 'first'], ['phone:0', 'second']]);

      for (let i = 1; i <= 25; i++) {
        now += 1 + Math.floor(random() * 60_000);
        const [who, what, which] = [random() < 0.5 ? 'laptop' : 'phone', random(), random()];
        const own = [...left.keys()].filter((id) => id.startsWith(who));
        const id = own[Math.floor(which * own.length)];
        const title = `title ${i}`;
        if (who === 'laptop') {
          playOnLaptop();
          if (what < 0.4) await laptop.syncRepertoire(TOKEN);
          else if (what < 0.6) await laptop.addSong(testSong(`laptop:${i}`, title));
          else if (!id || !(await laptop.song(id))) continue;
          else if (what < 0.85) await laptop.editSong(id, { title });
          else await laptop.deleteLibraryRows({ songIds: [id] });
        } else {
          playOnPhone();
          if (what < 0.4) phone.sync();
          else if (what < 0.6) phone.save(testSong(`phone:${i}`, title));
          else if (!id) continue;
          else if (what < 0.85) phone.save(testSong(id, title));
          else phone.delete(id);
        }
        if (what < 0.4) continue;
        if (what < 0.6) left.set(`${who}:${i}`, title);
        else if (what < 0.85) left.set(id!, title);
        else left.delete(id!);
      }

      for (let round = 0; round < 3; round++) {
        now += 60_000;
        playOnLaptop();
        expect((await laptop.syncRepertoire(TOKEN)).ok).toBe(true);
        playOnPhone();
        phone.sync();
      }
      const expected = [...left.values()].sort();
      expect(drive.readLibrary().songs.map((song) => song.title).sort(), `seed ${seed}, Drive`).toEqual(expected);
      expect((await laptop.encoreDb.songs.toArray()).map((song) => song.title).sort(), `seed ${seed}, laptop`).toEqual(expected);
      expect(phone.titles(), `seed ${seed}, phone`).toEqual(expected);
      expect(await laptop.questions()).toEqual([]);
    }
  }, TIMEOUT);
});
