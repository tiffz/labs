import 'fake-indexeddb/auto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  describeHistory,
  playHistory,
  randomHistory,
  shortHistories,
  shrinkHistory,
  type DeviceHistory,
  type TwoDeviceWorld,
} from '../../shared/drive/test/twoDeviceHistories';
import { openTwoDevices } from './test/encoreSyncTab';

/*
 * Two devices, one Drive, and Encore's real sync and database code. A song that one device adds must
 * reach the other, whatever saves in between. The rules are in `twoDeviceHistories.ts`.
 *
 * Each run plays 120 fixed histories in a few seconds. For every short history, and longer random
 * ones, which takes minutes: ENCORE_SYNC_SOAK=1 npx vitest run <this file>
 */
const SOAK = process.env.ENCORE_SYNC_SOAK === '1';

function histories(): DeviceHistory[] {
  const seeds = (count: number, length: number) =>
    Array.from({ length: count }, (_, seed) => randomHistory(seed + 1, length));
  return SOAK ? [...shortHistories(), ...seeds(1000, 6), ...seeds(1000, 9)] : seeds(120, 6);
}

/** The shortest history found that breaks a rule, in words. */
async function report(
  openWorld: () => Promise<TwoDeviceWorld>,
  failures: { history: DeviceHistory; broken: string[] }[],
  played: number,
): Promise<string> {
  const counts = new Map<string, number>();
  for (const { broken } of failures) for (const rule of broken) counts.set(rule, (counts.get(rule) ?? 0) + 1);
  const shortFirst = [...failures].sort((a, b) => a.history.steps.length - b.history.steps.length);
  let shortest = shortFirst[0]!.history;
  for (const { history } of shortFirst.slice(0, 5)) {
    const shrunk = await shrinkHistory(history, async (h) => (await playHistory(openWorld, h)).length > 0);
    if (shrunk.steps.length < shortest.steps.length) shortest = shrunk;
  }
  return [
    `${failures.length} of ${played} histories break a rule. The shortest:`,
    describeHistory(shortest),
    ...(await playHistory(openWorld, shortest)).map((rule) => `  -> ${rule}`),
    'How often each rule broke:',
    ...[...counts].sort((a, b) => b[1] - a[1]).map(([rule, n]) => `  ${n}  ${rule}`),
  ].join('\n');
}

describe('Encore sync, two devices', () => {
  // Real timers, a clock of our own: the merge decides by timestamps.
  beforeAll(() => void vi.useFakeTimers({ toFake: ['Date'] }));
  afterAll(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each([true, false])(
    'keeps every song and the newest edits (Drive ETag readable: %s)',
    async (etagReadable) => {
      const openWorld = await openTwoDevices(etagReadable);
      const failures: { history: DeviceHistory; broken: string[] }[] = [];
      const all = histories();
      for (const history of all) {
        const broken = await playHistory(openWorld, history);
        if (broken.length > 0) failures.push({ history, broken });
      }
      if (failures.length > 0) expect.fail(await report(openWorld, failures, all.length));
    },
    SOAK ? 60 * 60_000 : 30_000,
  );
});
