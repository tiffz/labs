// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';

import type { ZineboxComic } from '../types';
import {
  removedComics,
  removedStackMemberships,
  removedStacks,
  stackMembershipTombstoneId,
  zineboxGoneIds,
} from './zineboxDriveTombstones';
import { zineboxPortfolioDriveBackupConfig as backup } from './zineboxPortfolioDriveBackupConfig';

afterEach(() => localStorage.clear());

describe('zineboxDriveTombstones', () => {
  it('records and clears stack membership removals', () => {
    removedStackMemberships.record([stackMembershipTombstoneId('stack-1', 'comic-a')]);
    expect(removedStackMemberships.list()).toHaveLength(1);
    expect(stackMembershipTombstoneId('stack-1', 'comic-a')).toBe('stack-1::comic-a');

    removedStackMemberships.restore([stackMembershipTombstoneId('stack-1', 'comic-a')]);
    expect(removedStackMemberships.goneIds().size).toBe(0);
  });

  it('merges remote stack tombstones into local storage', () => {
    removedStackMemberships.record([stackMembershipTombstoneId('stack-1', 'comic-a')]);
    removedStackMemberships.mergeEnvelope({
      removedStackMemberships: [{ id: 'stack-1::comic-b', removedAt: '2026-01-02T00:00:00.000Z' }],
    });
    const ids = zineboxGoneIds().removedStackMemberships;
    expect(ids.has('stack-1::comic-a')).toBe(true);
    expect(ids.has('stack-1::comic-b')).toBe(true);
    expect(removedStackMemberships.list()).toHaveLength(2);
  });

  it('records dissolved stack ids', () => {
    removedStacks.record(['stack-1']);
    expect(removedStacks.list()).toEqual([
      expect.objectContaining({ id: 'stack-1' }),
    ]);
    const ids = zineboxGoneIds().deletedStackIds;
    expect(ids.has('stack-1')).toBe(true);
  });
});

describe('restoring an older version', () => {
  const comic: ZineboxComic = {
    id: 'x',
    title: 'X',
    source: 'Local',
    fileId: 'x',
    coverThumbnailBase64: '',
    readStatus: 'unread',
    progressPercentage: 0,
  };
  const before = { comics: [comic], collections: [{ id: 's', name: 'Stack', itemIds: ['x'] }] };
  const empty = { comics: [], collections: [] };

  it.each([
    { from: 'a snapshot', options: { remoteEnvelope: backup.buildEnvelope(before), restoring: true } },
    { from: 'the Drive history', options: { restoring: true } },
  ])('brings a deleted comic back from $from, and the next pull keeps it', ({ options }) => {
    removedComics.record(['x']);
    removedStacks.record(['s']);
    const onDrive = backup.buildEnvelope(empty);

    const { payload } = backup.mergePayload(empty, before, options);
    expect(payload).toEqual(before);
    const pulled = backup.mergePayload(payload, empty, { remoteEnvelope: onDrive });
    expect(pulled.payload).toEqual(before);
  });
});
