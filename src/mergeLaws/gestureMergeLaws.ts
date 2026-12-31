import { mergeGestureSyncPayload } from '../gesture/drive/gestureDriveMerge';
import type { GestureDrawRecord, GesturePack, GesturePackFile } from '../gesture/types';
import {
  FIXED,
  f,
  req,
  type Reasons,
  type Table,
  table,
  KEPT,
  UNION,
  TIE,
  iso,
  T0,
  ONE_CLOCK,
} from './mergeLawKit';

const pack: GesturePack = { id: 'p', driveFolderId: 'folder', name: 'Hands', linkedAt: T0, lastIndexedAt: T0 };
const photo: GesturePackFile = { driveFileId: 'x', packId: 'p', name: 'a.jpg', mimeType: 'image/jpeg' };
const draw: GestureDrawRecord = {
  driveFileId: 'x',
  packId: 'p',
  firstDrawnAt: T0,
  lastDrawnAt: T0,
  totalMs: 60_000,
  sessionCount: 1,
};
const packOnly = (p: GesturePack) => ({ packs: [p], packFiles: [], drawHistory: [] });
const uploadState = 'upload or folder-merge state on this device, stripped from the backup';
const gestureDeleteReturns = (options: Parameters<typeof mergeGestureSyncPayload>[2]) => (deletedOnLocal: boolean) => {
  const full = { packs: [pack], packFiles: [photo], drawHistory: [draw] };
  const gone = options?.tombstonedFolderIds ? { packs: [], packFiles: [], drawHistory: [] } : { ...full, packFiles: [], drawHistory: [] };
  const { payload } = deletedOnLocal ? mergeGestureSyncPayload(gone, full, options) : mergeGestureSyncPayload(full, gone, options);
  return payload.packs.length > gone.packs.length || payload.packFiles.length > 0;
};

const LARGER = 'The larger count wins: draws only add up, and each device counts its own.';
const DRAWS: Reasons = { newer: LARGER, other: LARGER };

export const GESTURE: Table[] = [
  table<GesturePack>({
    name: 'Gesture collection',
    covers: ['gesture/drive/gestureDriveMerge.ts'],
    base: pack,
    at: (row, clock) => ({ ...row, lastIndexedAt: iso(clock) }),
    merge: (a, b) => mergeGestureSyncPayload(packOnly(a), packOnly(b)).payload.packs[0],
    tie: TIE,
    oneClock: ONE_CLOCK,
    fields: {
      id: 'each device keeps its own id; the Drive folder is the key',
      driveFolderId: 'row key',
      linkedAt: FIXED,
      lastIndexedAt: 'the clock',
      uploadStatus: uploadState,
      expectedFileCount: uploadState,
      uploadedFileCount: uploadState,
      uploadSourceFolderName: uploadState,
      mergeStatus: uploadState,
      mergeSourcePackIds: uploadState,
      mergeCompletedSourcePackIds: uploadState,
      mergeSubfolderBySourceId: uploadState,
      name: req('a', 'b'),
      source: f('link', 'upload', KEPT),
      sourceUrl: f('https://a', 'https://b', KEPT),
      coverFileIds: f(['a'], ['b'], KEPT),
      photoIndexCount: f(1, 2, { newer: 'The larger count wins; the next Drive listing sets the real one.', ...KEPT }),
      subject: f('a', 'b', KEPT),
      notes: f('a', 'b', KEPT),
      tags: f(['a'], ['b'], UNION),
    },
    deletes: [
      { what: 'a collection', comesBack: gestureDeleteReturns({ tombstonedFolderIds: new Set(['folder']) }) },
      { what: 'a photo', comesBack: gestureDeleteReturns({ tombstonedFileIds: new Set(['x']) }) },
    ],
  }),
  table<GesturePackFile>({
    name: 'Gesture photo',
    covers: ['gesture/drive/gestureDriveMerge.ts'],
    base: photo,
    at: (row, clock) => ({ ...row, modifiedTime: iso(clock) }),
    merge: (a, b) =>
      mergeGestureSyncPayload(
        { packs: [pack], packFiles: [a], drawHistory: [] },
        { packs: [pack], packFiles: [b], drawHistory: [] },
      ).payload.packFiles[0],
    tie: TIE,
    oneClock: ONE_CLOCK,
    fields: {
      driveFileId: 'row key',
      packId: 'mapped to the collection on this device, checked by the merge tests',
      modifiedTime: 'the clock',
      name: req('a.jpg', 'b.jpg'),
      mimeType: req('image/png', 'image/jpeg'),
    },
  }),
  table<GestureDrawRecord>({
    name: 'Gesture draw count',
    covers: ['gesture/drive/gestureDriveMerge.ts'],
    base: draw,
    at: (row, clock) => ({ ...row, lastDrawnAt: iso(clock) }),
    merge: (a, b) =>
      mergeGestureSyncPayload({ packs: [], packFiles: [], drawHistory: [a] }, { packs: [], packFiles: [], drawHistory: [b] })
        .payload.drawHistory[0],
    fields: {
      driveFileId: 'row key',
      packId: 'mapped to the collection on this device',
      firstDrawnAt: 'the earliest wins',
      lastDrawnAt: 'the clock',
      totalMs: req(60_000, 90_000, DRAWS),
      sessionCount: req(1, 2, DRAWS),
      byDevice: 'the shares behind the totals, checked by gestureDrawCounts.test.ts',
    },
  }),
];
