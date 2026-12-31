// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';

import { createLabsTombstoneStore, labsTombstoneFields } from './labsPortfolioDriveTombstones';

const store = createLabsTombstoneStore({ storageKey: 'removed', driveList: 'deletedIds', idKey: 'id', max: 3 });
const at = (minute: number) => `2026-12-01T00:0${minute}:00.000Z`;

beforeEach(() => localStorage.clear());

describe('labs tombstone store', () => {
  it('loads what older builds saved', () => {
    localStorage.setItem('removed', JSON.stringify({ schemaVersion: 1, tombstones: [{ id: 'x', removedAt: at(1) }] }));
    expect(store.goneIds()).toEqual(new Set(['x']));
  });

  it('keeps an item back when the device that removed it has a fast clock', () => {
    store.record(['x'], at(9));
    expect(store.restore(['x'], at(1))).toEqual(new Set(['x']));
    expect(store.goneIds()).toEqual(new Set());
  });

  it('lets a removal stick when the device that brought it back has a fast clock', () => {
    store.record(['x'], at(1));
    store.restore(['x'], at(9));
    store.record(['x'], at(2));
    expect(store.goneIds()).toEqual(new Set(['x']));
  });

  it('takes the newest removal and the newest return from two devices', () => {
    store.record(['x'], at(1));
    store.restore(['x'], at(3));
    store.mergeEnvelope({ deletedIds: [{ id: 'x', removedAt: at(2) }] });
    expect(store.goneIds()).toEqual(new Set());
    store.mergeEnvelope({ deletedIds: [{ id: 'x', removedAt: at(4) }] });
    expect(store.goneIds()).toEqual(new Set(['x']));
  });

  it('hides a returned item from the lists that older builds read', () => {
    store.record(['x', 'y'], at(1));
    store.restore(['x'], at(2));
    expect(labsTombstoneFields([store])).toEqual({
      deletedIds: [{ id: 'y', removedAt: at(1) }],
      broughtBack: { deletedIds: [{ id: 'x', removedAt: at(1), restoredAt: at(2) }] },
    });
    expect(JSON.parse(localStorage.getItem('removed')!).tombstones).toEqual([{ id: 'y', removedAt: at(1) }]);
  });

  it('does not remember bringing back something nobody removed', () => {
    expect(store.restore(['x'])).toEqual(new Set());
    expect(store.list()).toEqual([]);
  });

  it('counts a removal from another device while storage is full, and saves it later', () => {
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error('full');
    };
    try {
      store.mergeEnvelope({ deletedIds: [{ id: 'x', removedAt: at(1) }] });
      expect(store.goneIds()).toEqual(new Set(['x']));
      expect(labsTombstoneFields([store])).toEqual({ deletedIds: [{ id: 'x', removedAt: at(1) }] });
      store.restore(['x'], at(2));
      expect(store.goneIds()).toEqual(new Set());
    } finally {
      Storage.prototype.setItem = real;
    }
    store.record(['y'], at(3));
    expect(JSON.parse(localStorage.getItem('removed')!).tombstones).toEqual([{ id: 'y', removedAt: at(3) }]);
    expect(store.list().map((t) => t.id)).toEqual(['y', 'x']);
  });

  it('drops the entry that changed longest ago when it is full', () => {
    store.record(['old'], at(1));
    store.record(['b'], at(2));
    store.record(['c'], at(3));
    store.restore(['old'], at(4));
    store.record(['d'], at(5));
    expect(store.list().map((t) => t.id)).toEqual(['d', 'old', 'c']);
  });
});
