// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { removedDriveSongs } from './stanzaDriveTombstones';

const MAX_STANZA_DRIVE_TOMBSTONES = 500;

beforeEach(() => {
  window.localStorage.clear();
});

describe('stanzaDriveTombstones', () => {
  it('starts empty', () => {
    expect(removedDriveSongs.list()).toEqual([]);
    expect(removedDriveSongs.goneIds().size).toBe(0);
  });

  it('round-trips a single tombstone', () => {
    removedDriveSongs.record(['file-abc'], '2026-05-17T22:00:00.000Z');
    const list = removedDriveSongs.list();
    expect(list).toEqual([{ fileId: 'file-abc', removedAt: '2026-05-17T22:00:00.000Z' }]);
    expect(removedDriveSongs.goneIds()).toEqual(new Set(['file-abc']));
  });

  it('dedupes by fileId, keeping the latest removedAt', () => {
    removedDriveSongs.record(['file-abc'], '2026-05-17T22:00:00.000Z');
    removedDriveSongs.record(['file-abc'], '2026-05-18T08:00:00.000Z');
    const list = removedDriveSongs.list();
    expect(list).toHaveLength(1);
    expect(list[0]?.removedAt).toBe('2026-05-18T08:00:00.000Z');
  });

  it('keeps an older removedAt when a newly-added one is earlier', () => {
    removedDriveSongs.record(['file-abc'], '2026-05-18T08:00:00.000Z');
    removedDriveSongs.record(['file-abc'], '2026-05-17T22:00:00.000Z');
    const list = removedDriveSongs.list();
    expect(list).toHaveLength(1);
    expect(list[0]?.removedAt).toBe('2026-05-18T08:00:00.000Z');
  });

  it('sorts newest first', () => {
    removedDriveSongs.record(['older'], '2026-05-17T08:00:00.000Z');
    removedDriveSongs.record(['newer'], '2026-05-17T22:00:00.000Z');
    const list = removedDriveSongs.list();
    expect(list.map((t) => t.fileId)).toEqual(['newer', 'older']);
  });

  it('clears a single tombstone', () => {
    removedDriveSongs.record(['keep-me'], '2026-05-17T22:00:00.000Z');
    removedDriveSongs.record(['remove-me'], '2026-05-18T08:00:00.000Z');
    removedDriveSongs.forget(['remove-me']);
    expect(removedDriveSongs.list().map((t) => t.fileId)).toEqual(['keep-me']);
  });

  it('clear on a missing fileId is a no-op', () => {
    removedDriveSongs.record(['keep-me'], '2026-05-17T22:00:00.000Z');
    removedDriveSongs.forget(['not-here']);
    expect(removedDriveSongs.list().map((t) => t.fileId)).toEqual(['keep-me']);
  });

  it('ignores blank file ids', () => {
    removedDriveSongs.record(['   '], '2026-05-17T22:00:00.000Z');
    expect(removedDriveSongs.list()).toEqual([]);
  });

  it('caps the persisted store at the documented limit', () => {
    for (let i = 0; i < MAX_STANZA_DRIVE_TOMBSTONES + 10; i++) {
      const stamp = new Date(2026, 0, 1, 0, 0, i).toISOString();
      removedDriveSongs.record([`file-${i.toString().padStart(4, '0')}`], stamp);
    }
    const list = removedDriveSongs.list();
    expect(list.length).toBe(MAX_STANZA_DRIVE_TOMBSTONES);
    // Newest first: file-0509 down to file-0010 are retained, file-0009 ... file-0000 dropped.
    expect(list[0]?.fileId).toBe(`file-${(MAX_STANZA_DRIVE_TOMBSTONES + 9).toString().padStart(4, '0')}`);
  });

  it('unions remote tombstones into local without losing local-only ones', () => {
    removedDriveSongs.record(['local-only'], '2026-05-17T08:00:00.000Z');
    removedDriveSongs.record(['overlap'], '2026-05-17T09:00:00.000Z');
    removedDriveSongs.mergeEnvelope({ deletedDriveSourceFileIds: [
      { fileId: 'overlap', removedAt: '2026-05-17T11:00:00.000Z' },
      { fileId: 'remote-only', removedAt: '2026-05-17T10:00:00.000Z' },
    ] });
    const list = removedDriveSongs.list();
    const byId = new Map(list.map((t) => [t.fileId, t.removedAt]));
    expect(byId.get('local-only')).toBe('2026-05-17T08:00:00.000Z');
    expect(byId.get('overlap')).toBe('2026-05-17T11:00:00.000Z');
    expect(byId.get('remote-only')).toBe('2026-05-17T10:00:00.000Z');
  });

  it('union with no new content changes nothing', () => {
    removedDriveSongs.record(['only'], '2026-05-17T08:00:00.000Z');
    removedDriveSongs.mergeEnvelope({ deletedDriveSourceFileIds: removedDriveSongs.list() });
    expect(removedDriveSongs.list()).toEqual([{ fileId: 'only', removedAt: '2026-05-17T08:00:00.000Z' }]);
  });

  it('drops malformed persisted entries on read', () => {
    window.localStorage.setItem(
      'stanza_drive_file_tombstones_v1',
      JSON.stringify({
        schemaVersion: 1,
        tombstones: [
          { fileId: 'good', removedAt: '2026-05-17T08:00:00.000Z' },
          { fileId: '', removedAt: '2026-05-17T09:00:00.000Z' },
          { fileId: 'no-stamp' },
          null,
          'not-an-object',
        ],
      }),
    );
    const list = removedDriveSongs.list();
    expect(list).toEqual([{ fileId: 'good', removedAt: '2026-05-17T08:00:00.000Z' }]);
  });

  it('returns empty list when the persisted schema is unknown', () => {
    window.localStorage.setItem(
      'stanza_drive_file_tombstones_v1',
      JSON.stringify({ schemaVersion: 99, tombstones: [{ fileId: 'a', removedAt: 'b' }] }),
    );
    expect(removedDriveSongs.list()).toEqual([]);
  });
});
