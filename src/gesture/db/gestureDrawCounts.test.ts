// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  parseGestureDriveEnvelope,
  serializeGestureDriveEnvelope,
} from '../drive/gestureDriveEnvelope';
import { removePackFromAppWithoutTombstones } from '../drive/gestureDeleteCollection';
import { gesturePortfolioDriveBackupConfig as backup } from '../drive/gesturePortfolioDriveBackupConfig';
import type { GestureDrawRecord, GestureSyncPayload } from '../types';
import { gestureDb } from './gestureDb';
import { applyGestureMergedPayload, readGestureLocalPayload, recordGestureDraw } from './gestureLocalData';

/**
 * How often a photo was drawn, across syncs. Each device keeps its own database and storage; Drive is
 * the JSON text between them. The steps are the ones the backup hook takes on a pull and a push.
 */
let drive = '';
const storages = new Map<string, [string, string][]>();
const databases = new Map<string, GestureSyncPayload>();

async function on<T>(device: string, act: () => Promise<T>): Promise<T> {
  window.localStorage.clear();
  for (const [key, value] of storages.get(device) ?? []) window.localStorage.setItem(key, value);
  const rows = databases.get(device)?.drawHistory ?? [];
  await gestureDb.drawHistory.clear();
  await gestureDb.drawHistory.bulkPut(rows);
  const result = await act();
  databases.set(device, await readGestureLocalPayload());
  storages.set(device, Object.entries(window.localStorage));
  return result;
}

const drawPhoto = (device: string) =>
  on(device, () => recordGestureDraw({ driveFileId: 'x', packId: 'p', durationMs: 60_000 }));
const push = (device: string) =>
  on(device, async () => {
    drive = serializeGestureDriveEnvelope(backup.buildEnvelope(await readGestureLocalPayload()));
  });
const pull = (device: string) =>
  on(device, async () => {
    const remoteEnvelope = parseGestureDriveEnvelope(drive);
    const { payload } = backup.mergePayload(await readGestureLocalPayload(), backup.envelopeToPayload(remoteEnvelope), {
      remoteEnvelope,
    });
    await applyGestureMergedPayload(payload);
  });
const photo = (device: string): GestureDrawRecord => databases.get(device)!.drawHistory[0];

beforeEach(() => {
  drive = '';
  storages.clear();
  databases.clear();
});

describe('draw counts across syncs', () => {
  it('a photo drawn once still counts once after twelve pulls', async () => {
    await drawPhoto('laptop');
    await push('laptop');
    for (let i = 0; i < 12; i += 1) await pull('laptop');

    expect(photo('laptop').sessionCount).toBe(1);
    expect(photo('laptop').totalMs).toBe(60_000);
  });

  it('counts draws made on two devices between syncs', async () => {
    await drawPhoto('laptop');
    await push('laptop');
    await pull('tablet');
    await drawPhoto('laptop');
    await drawPhoto('tablet');
    await drawPhoto('tablet');
    for (const device of ['laptop', 'tablet', 'laptop', 'tablet']) {
      await pull(device);
      await push(device);
    }

    expect(photo('laptop').sessionCount).toBe(4);
    expect(photo('tablet')).toEqual(photo('laptop'));
  });

  it('counts new draws of a photo whose collection was removed and added again', async () => {
    for (let i = 0; i < 5; i += 1) await drawPhoto('laptop');
    await push('laptop');
    await on('laptop', () => removePackFromAppWithoutTombstones('p'));
    await drawPhoto('laptop');
    await drawPhoto('laptop');
    await pull('laptop');

    expect(photo('laptop').sessionCount).toBe(7);
  });

  it('keeps a count saved before devices were told apart, and adds to it', async () => {
    const saved: GestureDrawRecord = {
      driveFileId: 'x',
      packId: 'p',
      firstDrawnAt: '2026-01-01T00:00:00.000Z',
      lastDrawnAt: '2026-01-02T00:00:00.000Z',
      totalMs: 780_000,
      sessionCount: 13,
    };
    databases.set('laptop', { packs: [], packFiles: [], drawHistory: [saved] });
    await push('laptop');
    await pull('laptop');
    expect(photo('laptop').sessionCount).toBe(13);

    await pull('tablet');
    await drawPhoto('laptop');
    await drawPhoto('tablet');
    await push('laptop');
    await pull('tablet');
    expect(photo('tablet').sessionCount).toBe(15);
    expect(photo('tablet').totalMs).toBe(900_000);
  });
});
