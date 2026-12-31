import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appendLabsCrashLogEntry } from '../utils/labsCrashLog';
import { keepEveryRow, reportRowsPutBack } from './labsDriveKeepEveryRow';

vi.mock('../utils/labsCrashLog', () => ({ appendLabsCrashLogEntry: vi.fn(async () => undefined) }));

const row = (id: string, updatedAt = '1', title = id) => ({ id, updatedAt, title });
const nobodyDeleted = () => false;

describe('keepEveryRow', () => {
  it('leaves a merge that kept every row as it is', () => {
    const merged = [row('a', '2'), row('b')];
    expect(keepEveryRow(merged, [row('a'), row('b')], nobodyDeleted)).toEqual({ rows: merged, putBack: 0 });
  });

  it('puts back a row that the merge lost, and counts it once when both sides had it', () => {
    const { rows, putBack } = keepEveryRow(
      [row('a')],
      [row('a'), row('lost', '1', 'older'), row('lost', '2', 'newer'), row('lost', '1', 'older')],
      nobodyDeleted,
    );
    expect(rows).toEqual([row('a'), row('lost', '2', 'newer')]);
    expect(putBack).toBe(1);
  });

  it('lets a deleted row go, but not a copy that was changed after the delete', () => {
    const deletedAt: Record<string, string> = { gone: '5', restored: '5' };
    const { rows, putBack } = keepEveryRow(
      [],
      [row('gone', '4'), row('restored', '4', 'stale copy'), row('restored', '6', 'restored copy')],
      (r) => deletedAt[r.id]! >= r.updatedAt,
    );
    expect(rows).toEqual([row('restored', '6', 'restored copy')]);
    expect(putBack).toBe(1);
  });
});

describe('reportRowsPutBack', () => {
  beforeEach(() => void vi.mocked(appendLabsCrashLogEntry).mockClear());

  it('sends the count, and nothing about the rows or the page', () => {
    reportRowsPutBack('encore', 3);
    expect(appendLabsCrashLogEntry).toHaveBeenCalledExactlyOnceWith({
      appId: 'encore',
      route: '/encore/',
      message: 'A Drive merge dropped 3 rows that nobody deleted. They were kept.',
      source: 'window-error',
    });
  });

  it('says nothing when no row was lost', () => {
    reportRowsPutBack('encore', 0);
    expect(appendLabsCrashLogEntry).not.toHaveBeenCalled();
  });
});
