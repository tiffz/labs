/** The copies of the library that this device keeps for "Recover lost data". The database is real. */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { labsDriveUndoRingDb } from '../../shared/drive/labsDriveUndoRingDb';
import type { RepertoireWirePayload } from '../types';
import { keepSafetyCopy, readEncoreDriveUndoSnapshots } from './encoreDriveUndoSnapshots';
import { parseRepertoireWire } from './repertoireWire';
import { testSong } from './test/encoreSyncTab';

const HOUR = 3_600_000;
const wait = (ms: number) => vi.setSystemTime(Date.now() + ms);
const library = (title: string): RepertoireWirePayload => ({
  version: 1,
  exportedAt: new Date().toISOString(),
  songs: [testSong('s1', title)],
  performances: [],
});
const copies = async () =>
  (await readEncoreDriveUndoSnapshots()).map(({ wireJson }) => parseRepertoireWire(wireJson).songs[0]?.title);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  await labsDriveUndoRingDb.snapshots.clear();
});

afterEach(() => vi.useRealTimers());

it('keeps the copy from before an evening with many merges, and adds one the next day', async () => {
  await keepSafetyCopy(library('Before the evening'));
  for (let i = 1; i <= 11; i++) {
    wait(HOUR / 4);
    await keepSafetyCopy(library(`Evening ${i}`));
  }
  expect(await copies()).toEqual(['Before the evening']);

  wait(24 * HOUR);
  await keepSafetyCopy(library('The next day'));
  expect(await copies()).toEqual(['The next day', 'Before the evening']);
});
