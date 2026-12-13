// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { liveQuery } from 'dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { stanzaDb, type StanzaSong } from './stanzaDb';

function song(overrides: Partial<StanzaSong> & { id: string }): StanzaSong {
  return { ytId: null, title: 'Song', markers: [], stats: {}, updatedAt: 1, ...overrides } as StanzaSong;
}

describe('stanzaDb live query', () => {
  beforeEach(async () => {
    await stanzaDb.songs.clear();
  });
  afterEach(async () => {
    await stanzaDb.songs.clear();
  });

  it('ends on what IndexedDB holds when two writes to one song overlap', async () => {
    await stanzaDb.songs.put(song({ id: 's', title: 'saved', updatedAt: 100 }));
    let shown: StanzaSong[] | undefined;
    const sub = liveQuery(() => stanzaDb.songs.orderBy('updatedAt').reverse().toArray()).subscribe((rows) => {
      shown = rows;
    });
    await expect.poll(() => shown?.[0]?.title).toBe('saved');

    // A background read-modify-write (Table.update) opens its transaction first; an undo's put
    // opens the next one but issues its request first. IndexedDB runs them in transaction order,
    // so the undo lands last.
    const background = stanzaDb.songs.update('s', { updatedAt: 150 });
    const undo = stanzaDb.songs.put(song({ id: 's', title: 'undone', updatedAt: 200 }));
    await Promise.all([background, undo]);

    const stored = await stanzaDb.songs.get('s');
    expect(stored?.title).toBe('undone');
    await new Promise((r) => setTimeout(r, 100));
    sub.unsubscribe();
    expect(shown?.[0]?.title).toBe(stored?.title);
  });
});
