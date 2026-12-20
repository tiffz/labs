import { stanzaDb, type StanzaSong } from './stanzaDb';

/**
 * Read a song, build its next version and write it, as one transaction.
 *
 * A bare `get` then `put` lets two quick edits both read the old row. The later `put` then drops
 * the earlier edit, and its undo skips a step. `build` must be synchronous: awaiting anything but
 * this database would end the transaction early.
 *
 * Returns the row as read and as written, or `null` when the song no longer exists.
 */
export async function updateStanzaSongRow(
  id: string,
  build: (row: StanzaSong) => StanzaSong
): Promise<{ prev: StanzaSong; next: StanzaSong } | null> {
  return stanzaDb.transaction('rw', stanzaDb.songs, async () => {
    const prev = await stanzaDb.songs.get(id);
    if (!prev) return null;
    const next = build(prev);
    await stanzaDb.songs.put(next);
    return { prev, next };
  });
}

/**
 * Replace the `YouTube · <id>` placeholder once YouTube answers with the real title. A song the user
 * has already renamed keeps that name.
 */
export async function fillYoutubePlaceholderTitle(id: string, title: string): Promise<void> {
  await updateStanzaSongRow(id, (row) =>
    row.title === `YouTube · ${row.ytId}` ? { ...row, title, updatedAt: Date.now() } : row,
  );
}
