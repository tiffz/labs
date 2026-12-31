// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useSongProfiles } from './useSongProfiles';

const SAMPLE_PROFILE_DATA = {
  bpm: 120,
  timeSignature: { numerator: 4, denominator: 4 },
  volumes: { accent: 1, quarter: 0.8, eighth: 0.6, sixteenth: 0 },
  subdivisionLevel: 2 as const,
};

function mockBrokenIndexedDb(mode: 'onerror' | 'throw') {
  const err = new DOMException(
    'Internal error opening backing store for indexedDB.open.',
    'UnknownError',
  );
  return vi.spyOn(globalThis.indexedDB, 'open').mockImplementation(() => {
    if (mode === 'throw') {
      throw err;
    }
    const req = {
      error: err,
      onerror: null as ((ev: Event) => void) | null,
      onsuccess: null as ((ev: Event) => void) | null,
      onupgradeneeded: null as ((ev: Event) => void) | null,
    };
    queueMicrotask(() => {
      req.onerror?.(new Event('error'));
    });
    return req as unknown as IDBOpenDBRequest;
  });
}

describe('useSongProfiles', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not leak an unhandled rejection when indexedDB.open fails on load, save, or delete', async () => {
    const rejections: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      rejections.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    mockBrokenIndexedDb('onerror');

    try {
      const { result } = renderHook(() => useSongProfiles());
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });
      expect(result.current.profiles).toEqual([]);

      await act(async () => {
        expect(await result.current.save('Broken storage test', SAMPLE_PROFILE_DATA)).toBe(false);
        result.current.remove(1);
        await new Promise((r) => setTimeout(r, 20));
      });

      expect(rejections).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('does not leak an unhandled rejection when indexedDB.open throws synchronously', async () => {
    const rejections: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      rejections.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    mockBrokenIndexedDb('throw');

    try {
      const { result } = renderHook(() => useSongProfiles());
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });
      expect(result.current.profiles).toEqual([]);
      expect(rejections).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});
