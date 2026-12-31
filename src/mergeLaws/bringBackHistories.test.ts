/**
 * Something removed and brought back stays back, and a later removal sticks.
 *
 * Two devices share one Drive file and one item. The test plays every history of up to five steps
 * (remove, bring back, pull, save) through each app's own merge, envelope and removal lists, then lets
 * both devices sync until they are quiet. The newest action must win everywhere.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { restoreGesturePacks, removedFolders, removedPhotos } from '../gesture/drive/gestureDriveTombstones';
import { gesturePortfolioDriveBackupConfig as gesture } from '../gesture/drive/gesturePortfolioDriveBackupConfig';
import type { GesturePack, GesturePackFile, GestureSyncPayload } from '../gesture/types';
import { removedLyreflyProjects } from '../lyrefly/drive/lyreflyDriveTombstones';
import type { LyreflySyncPayload } from '../lyrefly/drive/lyreflyDriveEnvelope';
import { lyreflyPortfolioDriveBackupConfig as lyrefly } from '../lyrefly/drive/lyreflyPortfolioDriveBackupConfig';
import { createBlankComicProject, projectToSummary } from '../lyrefly/types';
import { labsTombstoneFields } from '../shared/drive/labsPortfolioDriveTombstones';
import type { StanzaSong } from '../stanza/db/stanzaDb';
import { mergeDriveRowsIntoLocalLibrary } from '../stanza/drive/stanzaDriveMerge';
import {
  recordStanzaSongRemoved,
  removedDriveSongs,
  removedSongRows,
  restoreStanzaSong,
  STANZA_TOMBSTONES,
  stanzaGoneIds,
} from '../stanza/drive/stanzaDriveTombstones';
import {
  removedComics,
  removedStackMemberships,
  removedStacks,
  restoreZineboxPayload,
  restoreZineboxStacks,
} from '../zinebox/drive/zineboxDriveTombstones';
import type { ZineboxSyncPayload } from '../zinebox/drive/zineboxDriveEnvelope';
import { zineboxPortfolioDriveBackupConfig as zinebox } from '../zinebox/drive/zineboxPortfolioDriveBackupConfig';
import type { ZineboxComic } from '../zinebox/types';
import { T0 } from './mergeLawKit';

interface Thing<P> {
  name: string;
  /** What both devices start with. */
  start: P;
  has: (payload: P) => boolean;
  remove: (payload: P) => P;
  bringBack: (payload: P) => P;
  save: (payload: P) => string;
  pull: (payload: P, saved: string) => P;
  saved: (saved: string) => P;
  /** A device that did not remove it keeps its own copy (ADR 0006). */
  staysOnOtherDevices?: true;
}

/** The parts of a portfolio app's Drive config that decide what a sync keeps. */
interface Sync<P, E> {
  buildEnvelope: (local: P) => E;
  serializeEnvelope: (envelope: E) => string;
  parseEnvelope: (json: string) => E;
  envelopeToPayload: (envelope: E) => P;
  mergePayload: (local: P, remote: P, options: { remoteEnvelope: E }) => { payload: P };
}
const synced = <P, E>(app: Sync<P, E>): Pick<Thing<P>, 'save' | 'pull' | 'saved'> => ({
  save: (payload) => app.serializeEnvelope(app.buildEnvelope(payload)),
  pull: (payload, json) => {
    const remoteEnvelope = app.parseEnvelope(json);
    return app.mergePayload(payload, app.envelopeToPayload(remoteEnvelope), { remoteEnvelope }).payload;
  },
  saved: (json) => app.envelopeToPayload(app.parseEnvelope(json)),
});

const comic = (id: string): ZineboxComic => ({
  id,
  title: id,
  source: 'Local',
  fileId: id,
  coverThumbnailBase64: '',
  readStatus: 'unread',
  progressPercentage: 0,
});
const stack = { id: 's', name: 'Stack', itemIds: ['x', 'y', 'z'] };
const library: ZineboxSyncPayload = { comics: ['x', 'y', 'z'].map(comic), collections: [stack] };

const pack = (id: string): GesturePack => ({ id, driveFolderId: 'folder', name: 'Hands', linkedAt: T0, lastIndexedAt: T0 });
const photos = (packId: string): GesturePackFile[] =>
  ['f1', 'f2'].map((driveFileId) => ({ driveFileId, packId, name: driveFileId, mimeType: 'image/jpeg' }));
const collection = (id: string): GestureSyncPayload => ({ packs: [pack(id)], packFiles: photos(id), drawHistory: [] });
const gestureThing = (name: string, bringBack: () => GestureSyncPayload): Thing<GestureSyncPayload> => ({
  ...synced(gesture),
  name,
  start: collection('p'),
  has: (p) => p.packs.length === 1 && p.packFiles.length === 2,
  remove: () => {
    removedFolders.record(['folder']);
    removedPhotos.record(['f1', 'f2']);
    return { packs: [], packFiles: [], drawHistory: [] };
  },
  bringBack,
});

const project = projectToSummary({ ...createBlankComicProject(T0), id: 'x' });

const song: StanzaSong = { id: 'x', ytId: null, title: 'Song', markers: [{ id: 'm', time: 1, label: 'Verse' }], stats: {}, updatedAt: 1 };
const stanzaThing = (name: string, start: StanzaSong, again: (at: number) => StanzaSong): Thing<StanzaSong[]> => ({
  name,
  start: [start],
  has: (songs) => songs.length === 1,
  remove: ([row]) => {
    recordStanzaSongRemoved(row);
    return [];
  },
  bringBack: () => {
    const row = again(Date.now());
    restoreStanzaSong(row);
    return [row];
  },
  save: (songs) => JSON.stringify({ songs, ...labsTombstoneFields(STANZA_TOMBSTONES) }),
  pull: (songs, json) => {
    const envelope = JSON.parse(json);
    const merged = mergeDriveRowsIntoLocalLibrary(songs, envelope.songs, stanzaGoneIds(envelope));
    removedDriveSongs.forget(merged.staleTombstoneFileIds);
    removedSongRows.forget(merged.staleLocalSongTombstoneIds);
    return merged.nextRows;
  },
  saved: (json) => JSON.parse(json).songs,
  staysOnOtherDevices: true,
});

const zineboxThings: Thing<ZineboxSyncPayload>[] = [
  {
    ...synced(zinebox),
    name: 'a Zine Box comic, after an undo',
    start: library,
    has: (p) => p.comics.some((c) => c.id === 'x'),
    remove: (p) => {
      removedComics.record(['x']);
      return { ...p, comics: p.comics.filter((c) => c.id !== 'x') };
    },
    bringBack: () => {
      restoreZineboxPayload(library);
      return library;
    },
  },
  {
    ...synced(zinebox),
    name: 'an issue in a Zine Box stack, after an undo',
    start: library,
    has: (p) => p.collections.some((c) => c.itemIds.includes('x')),
    remove: (p) => {
      removedStackMemberships.record(['s::x']);
      return { ...p, collections: p.collections.map((c) => ({ ...c, itemIds: c.itemIds.filter((id) => id !== 'x') })) };
    },
    bringBack: (p) => {
      restoreZineboxStacks([stack]);
      return { ...p, collections: [stack] };
    },
  },
  {
    ...synced(zinebox),
    name: 'a Zine Box stack, after an undo',
    start: library,
    has: (p) => p.collections.length === 1,
    remove: (p) => {
      removedStacks.record(['s']);
      return { ...p, collections: [] };
    },
    bringBack: (p) => {
      restoreZineboxStacks([stack]);
      return { ...p, collections: [stack] };
    },
  },
];
const gestureThings: Thing<GestureSyncPayload>[] = [
  gestureThing('a Gesture collection, after an undo', () => {
    restoreGesturePacks([pack('p')], photos('p'));
    return collection('p');
  }),
  gestureThing('a Gesture collection, after linking its folder again', () => {
    removedFolders.restore(['folder']);
    removedPhotos.restore(['f1', 'f2']);
    return collection('again');
  }),
];
const lyreflyThings: Thing<LyreflySyncPayload>[] = [
  {
    ...synced(lyrefly),
    name: 'a Lyrefly comic, after making it again',
    start: { projects: [project] },
    has: (p) => p.projects.length === 1,
    remove: (p) => {
      removedLyreflyProjects.record(['x']);
      return { ...p, projects: [] };
    },
    bringBack: (p) => {
      removedLyreflyProjects.restore(['x']);
      return { ...p, projects: [project] };
    },
  },
];
const video = { ...song, ytId: 'video' };
const driveSong = { ...song, driveSourceFileId: 'file' };
const stanzaThings: Thing<StanzaSong[]>[] = [
  stanzaThing('a Stanza video, after an undo', video, (updatedAt) => ({ ...video, updatedAt })),
  stanzaThing('a Stanza video, after adding it again', video, (updatedAt) => ({ ...video, id: `again-${updatedAt}`, updatedAt })),
  stanzaThing('a Stanza Drive song, after adding it again', driveSong, (updatedAt) => ({ ...driveSong, id: `again-${updatedAt}`, updatedAt })),
  stanzaThing('a Stanza upload, after an undo', { ...song, localMediaFingerprint: '1:1' }, (updatedAt) => ({
    ...song,
    localMediaFingerprint: '1:1',
    updatedAt,
  })),
];

interface Device<P> {
  storage: Map<string, string>;
  local: P;
  /** The Drive version this device has merged. */
  base: number;
  removed: boolean;
  /** Runs a build from before `restoredAt`. */
  old: boolean;
}
interface World<P> {
  time: number;
  drive: { version: number; saved: string };
  devices: [Device<P>, Device<P>];
  present: boolean;
  lastRemovedBy: number;
}

let storage = new Map<string, string>();
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** What a build from before `restoredAt` sees: no `broughtBack`, and no `restoredAt` in the lists. */
const asOldBuildReads = (json: string) =>
  JSON.stringify(JSON.parse(json), (key, value) => (key === 'broughtBack' || key === 'restoredAt' ? undefined : value));

/** An old build brings something back by dropping its entry, so nothing records the choice. */
const asOldBuildStores = (device: Map<string, string>) => {
  for (const [key, value] of device) {
    if (key.endsWith(':broughtBack')) device.delete(key);
    else device.set(key, asOldBuildReads(value));
  }
};

function player<P>(thing: Thing<P>, oldBuilds: [boolean, boolean]) {
  const as = <T,>(world: World<P>, i: number, act: (device: Device<P>) => T): T => {
    const device = world.devices[i];
    storage = device.storage;
    vi.setSystemTime(Date.parse(T0) + world.time * 60_000);
    const result = act(device);
    if (device.old) asOldBuildStores(device.storage);
    return result;
  };
  const pull = (world: World<P>, i: number) =>
    as(world, i, (device) => {
      const { saved, version } = world.drive;
      device.local = thing.pull(device.local, device.old ? asOldBuildReads(saved) : saved);
      device.base = version;
    });
  const save = (world: World<P>, i: number) => {
    // A save over a version this device has not merged pulls first (labsDriveWriteBaseline.ts).
    if (world.devices[i].base !== world.drive.version) pull(world, i);
    as(world, i, (device) => {
      world.drive = { version: world.drive.version + 1, saved: thing.save(device.local) };
      device.base = world.drive.version;
    });
  };
  const steps: Record<string, (world: World<P>, i: number) => boolean | void> = {
    remove: (world, i) =>
      as(world, i, (device) => {
        if (!thing.has(device.local)) return false;
        device.local = thing.remove(device.local);
        device.removed = true;
        world.present = false;
        world.lastRemovedBy = i;
      }),
    'bring back': (world, i) =>
      as(world, i, (device) => {
        if (!device.removed || thing.has(device.local)) return false;
        device.local = thing.bringBack(device.local);
        world.present = true;
      }),
    pull,
    save,
  };
  const copy = (world: World<P>): World<P> => ({
    ...world,
    devices: world.devices.map((d) => ({ ...d, storage: new Map(d.storage) })) as World<P>['devices'],
  });
  const device = (old: boolean): Device<P> => ({ storage: new Map(), local: thing.start, base: 1, removed: false, old });
  const start = (): World<P> => {
    storage = new Map();
    const saved = thing.save(thing.start);
    return { time: 1, drive: { version: 1, saved }, devices: [device(oldBuilds[0]), device(oldBuilds[1])], present: true, lastRemovedBy: -1 };
  };
  /** Sync both devices until quiet, then say where the newest action did not win. */
  const wrongPlaces = (ended: World<P>): string[] => {
    const world = copy(ended);
    for (const i of [0, 1, 0, 1]) save(world, i);
    for (const i of [0, 1]) pull(world, i);
    const [a, b] = world.devices.map((d) => thing.has(d.local));
    const places: [string, boolean][] = [
      ['A', a],
      ['B', b],
      ['Drive', thing.has(thing.saved(world.drive.saved))],
    ];
    if (!world.present && thing.staysOnOtherDevices) return places[world.lastRemovedBy][1] ? [places[world.lastRemovedBy][0]] : [];
    return places.filter(([, has]) => has !== world.present).map(([place]) => place);
  };
  /** Every history of up to `depth` steps that ends with a wrong place. */
  return (depth: number) => {
    const wrong = new Map<string, string[]>();
    let histories = 0;
    const walk = (world: World<P>, path: string) => {
      histories += 1;
      const places = wrongPlaces(world);
      if (places.length > 0) wrong.set(path, places);
      if (path.split(', ').filter(Boolean).length === depth) return;
      for (const i of [0, 1]) {
        for (const [name, step] of Object.entries(steps)) {
          const next = copy(world);
          if (step(next, i) === false) continue;
          next.time += 1;
          walk(next, `${path}${path && ', '}${'AB'[i]} ${name}`);
        }
      }
    };
    walk(start(), '');
    return { wrong, histories };
  };
}

function suite<P>(things: Thing<P>[]) {
  it.each(things.map((thing, i) => ({ thing, name: thing.name, depth: i === 0 ? 5 : 4 })))(
    'the newest action wins for $name',
    ({ thing, depth }) => {
      const { wrong, histories } = player(thing, [false, false])(depth);
      expect(histories).toBeGreaterThan(1000);
      expect([...wrong].slice(0, 5)).toEqual([]);
    },
  );

  it.each(things.map((thing, i) => ({ thing, name: thing.name, depth: i === 0 ? 4 : 3 })))(
    'a device on an older build makes nothing worse for $name',
    ({ thing, depth }) => {
      const today = player(thing, [true, true])(depth);
      expect(today.wrong.size, 'the bug this repairs').toBeGreaterThan(0);
      for (const oldBuilds of [[false, true], [true, false]] as [boolean, boolean][]) {
        const mixed = player(thing, oldBuilds)(depth);
        expect([...mixed.wrong].filter(([path, places]) => places.some((p) => !today.wrong.get(path)?.includes(p))).slice(0, 5)).toEqual([]);
      }
    },
  );
}

describe('bringing something back', () => {
  suite(zineboxThings);
  suite(gestureThings);
  suite(lyreflyThings);
  suite(stanzaThings);
});
