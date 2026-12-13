import { describe, expect, it, vi } from 'vitest';
import { DriveHttpError } from './driveFetch';
import {
  labsDriveBaselineAt,
  LabsDriveRemoteChangedError,
  LabsDriveRemoteNeedsReviewError,
  labsDriveRemoteMovedSinceBaseline,
  runLabsDriveWriteWithReconcile,
} from './labsDriveWriteBaseline';

describe('labsDriveRemoteMovedSinceBaseline', () => {
  it('says Drive moved when this session has no baseline yet', () => {
    expect(labsDriveRemoteMovedSinceBaseline(null, { modifiedTime: 't-1' })).toBe(true);
  });

  it('compares the version this device last reconciled with the one on Drive now', () => {
    expect(labsDriveRemoteMovedSinceBaseline({ modifiedTime: 't-1' }, { modifiedTime: 't-1' })).toBe(false);
    expect(labsDriveRemoteMovedSinceBaseline({ modifiedTime: 't-1' }, { modifiedTime: 't-2' })).toBe(true);
  });

  it('treats two spellings of the same instant as the same version', () => {
    expect(
      labsDriveRemoteMovedSinceBaseline(
        { modifiedTime: '2026-12-07T10:00:00.000Z' },
        { modifiedTime: '2026-12-07T10:00:00Z' },
      ),
    ).toBe(false);
    expect(
      labsDriveRemoteMovedSinceBaseline(
        { modifiedTime: '2026-12-07T10:00:00.000Z' },
        { modifiedTime: '2026-12-07T10:00:00.001Z' },
      ),
    ).toBe(true);
  });

  it('lets the fresh-etag If-Match decide when either modifiedTime is unknown', () => {
    expect(labsDriveRemoteMovedSinceBaseline({ modifiedTime: undefined }, { modifiedTime: 't-2' })).toBe(false);
    expect(labsDriveRemoteMovedSinceBaseline({ modifiedTime: 't-1' }, {})).toBe(false);
  });
});

describe('labsDriveBaselineAt', () => {
  it('pins the baseline to a known version', () => {
    expect(labsDriveBaselineAt('2026-12-01T10:00:00.000Z')).toEqual({ modifiedTime: '2026-12-01T10:00:00.000Z' });
  });

  it('gives no baseline for an unknown version, so the next write pulls instead of skipping the check', () => {
    expect(labsDriveBaselineAt(undefined)).toBeNull();
    // Conflict states store a missing time as ''.
    expect(labsDriveBaselineAt('')).toBeNull();
    expect(labsDriveRemoteMovedSinceBaseline(labsDriveBaselineAt(undefined), { modifiedTime: 't-1' })).toBe(true);
  });
});

describe('runLabsDriveWriteWithReconcile', () => {
  const precondition = new DriveHttpError('PATCH failed (412)', 412, '');

  it('writes once when Drive has not moved', async () => {
    const writeOnce = vi.fn(async () => {});
    const reconcile = vi.fn(async () => true);
    await runLabsDriveWriteWithReconcile({ appFolderName: 'App', writeOnce, reconcile });
    expect(writeOnce).toHaveBeenCalledTimes(1);
    expect(reconcile).not.toHaveBeenCalled();
  });

  it.each([
    ['a stale baseline', new LabsDriveRemoteChangedError('App')],
    ['a 412', precondition],
  ])('pulls and merges, then writes again, after %s', async (_label, first) => {
    const writeOnce = vi.fn<() => Promise<void>>().mockRejectedValueOnce(first).mockResolvedValueOnce();
    const reconcile = vi.fn(async () => true);
    await runLabsDriveWriteWithReconcile({ appFolderName: 'App', writeOnce, reconcile });
    expect(reconcile).toHaveBeenCalledTimes(1);
    expect(writeOnce).toHaveBeenCalledTimes(2);
  });

  it('refuses the second write when the pull stopped for a conflict', async () => {
    const writeOnce = vi.fn<() => Promise<void>>().mockRejectedValueOnce(precondition);
    const reconcile = vi.fn(async () => false);
    await expect(
      runLabsDriveWriteWithReconcile({ appFolderName: 'App', writeOnce, reconcile }),
    ).rejects.toBeInstanceOf(LabsDriveRemoteNeedsReviewError);
    expect(writeOnce).toHaveBeenCalledTimes(1);
  });

  it('passes other failures through without pulling', async () => {
    const boom = new DriveHttpError('PATCH failed (500)', 500, '');
    const writeOnce = vi.fn<() => Promise<void>>().mockRejectedValueOnce(boom);
    const reconcile = vi.fn(async () => true);
    await expect(
      runLabsDriveWriteWithReconcile({ appFolderName: 'App', writeOnce, reconcile }),
    ).rejects.toBe(boom);
    expect(reconcile).not.toHaveBeenCalled();
  });
});
