import type Dexie from 'dexie';

import { recordDeletedMarkerIds } from '../utils/stanzaMarkerTombstones';
import type { StanzaSong } from './stanzaDb';

/**
 * Song edits that have started saving but have not landed yet.
 *
 * A song row holds its recording, so every save writes the whole file again: about 50 ms for 50 MB
 * and 700 ms for 500 MB on an M1. Reloading or closing the tab in that time aborts the write, though
 * the screen already shows the edit. `localStorage` is synchronous, so a note made before the write
 * starts survives. The next open applies any note left behind (`stanzaDb`'s `ready` hook).
 *
 * One note per song, so edits queued behind a slow save merge into it.
 */

const KEY_PREFIX = 'stanza-pending-edit:';

export type StanzaSongPatch = Partial<StanzaSong> & Pick<StanzaSong, 'id'>;

interface PendingEdit {
  /** Which save wrote this note last; only that save may clear it. */
  token: string;
  at: number;
  touchUpdatedAt: boolean;
  patch: Partial<StanzaSong>;
  /** Fields the edit cleared. JSON drops `undefined`, so they need their own list. */
  cleared: string[];
  /**
   * Per field, as JSON: the value the edit started from, then each value noted since. Replay writes a
   * field only over one of these. Anything else came from elsewhere, such as a section synced from
   * another device, and writing over it would delete it everywhere on the next sync.
   */
  seen: Record<string, string[]>;
}

/** Notes whose save failed while the page stayed open. A later edit must not carry them along. */
const failedTokens = new Set<string>();

const asJson = (value: unknown): string => JSON.stringify(value) ?? 'undefined';

/** The row a patch produces. `patch.markers` must already be cleaned up and have ids. */
export function applyStanzaSongPatch(
  row: StanzaSong,
  patch: Partial<StanzaSong>,
  opts: { now: number; touchUpdatedAt: boolean }
): StanzaSong {
  return {
    ...row,
    ...patch,
    markers: patch.markers ?? row.markers,
    // Record section deletions HERE, at the one write every delete path funnels through
    // (per-marker delete, join-sections, the Delete key). Recording at each call site would
    // let a future delete path silently regress sync back to the count heuristic.
    deletedMarkerIds:
      patch.markers != null
        ? recordDeletedMarkerIds({
            previousMarkers: row.markers,
            nextMarkers: patch.markers,
            existing: row.deletedMarkerIds,
            now: opts.now,
          })
        : row.deletedMarkerIds,
    updatedAt: opts.touchUpdatedAt ? opts.now : row.updatedAt,
  };
}

/** False for a Blob or typed array anywhere inside: JSON would turn a recording into `{}`. */
function survivesJson(value: unknown): boolean {
  if (value === null || typeof value !== 'object')
    return typeof value !== 'bigint';
  if (Array.isArray(value)) return value.every(survivesJson);
  if (Object.prototype.toString.call(value) !== '[object Object]') return false;
  return Object.values(value).every(survivesJson);
}

function readNote(key: string): PendingEdit | null {
  try {
    const note = JSON.parse(
      localStorage.getItem(key) ?? 'null'
    ) as PendingEdit | null;
    return note &&
      typeof note.at === 'number' &&
      note.patch &&
      Array.isArray(note.cleared) &&
      note.seen
      ? note
      : null;
  } catch {
    return null;
  }
}

function clearNote(key: string, token: string): void {
  if (readNote(key)?.token === token) localStorage.removeItem(key);
}

/**
 * Note an edit before its save starts. `base` is the row the user was looking at. Call `landed` once
 * the save commits, or `failed` if it is refused.
 *
 * Patches that carry media (layers, a new recording) are too big to note and are skipped.
 */
export function notePendingStanzaEdit(
  { id, ...patch }: StanzaSongPatch,
  base: StanzaSong | undefined,
  opts: { now: number; touchUpdatedAt: boolean }
): { landed: () => void; failed: () => void } {
  const notNoted = { landed: () => {}, failed: () => {} };
  if (!base || !survivesJson(patch)) return notNoted;
  const key = KEY_PREFIX + id;
  const token = `${opts.now}-${Math.random()}`;
  try {
    const stored = readNote(key);
    const earlier = stored && !failedTokens.has(stored.token) ? stored : null;
    const seen = { ...earlier?.seen };
    for (const [field, value] of Object.entries(patch)) {
      seen[field] = [
        ...(seen[field] ?? [asJson(base[field as keyof StanzaSong])]),
        asJson(value),
      ];
    }
    const isCleared = (field: string) =>
      patch[field as keyof typeof patch] === undefined;
    const note: PendingEdit = {
      token,
      at: opts.now,
      touchUpdatedAt: opts.touchUpdatedAt || earlier?.touchUpdatedAt === true,
      patch: { ...earlier?.patch, ...patch },
      cleared: [
        ...(earlier?.cleared ?? []).filter((field) => !(field in patch)),
        ...Object.keys(patch).filter(isCleared),
      ],
      seen,
    };
    localStorage.setItem(key, JSON.stringify(note));
  } catch {
    // Storage full or blocked: the save itself still runs.
    return notNoted;
  }
  return {
    landed: () => clearNote(key, token),
    // Only in memory: a save aborted by the page closing may also report failure, and that note is
    // the one to keep.
    failed: () => failedTokens.add(token),
  };
}

/** Apply edits whose save the last page never finished. Runs before any other query. */
export async function replayPendingStanzaEdits(db: Dexie): Promise<void> {
  let keys: string[];
  try {
    keys = Object.keys(localStorage).filter((key) =>
      key.startsWith(KEY_PREFIX)
    );
  } catch {
    return;
  }
  for (const key of keys) {
    const note = readNote(key);
    if (!note) {
      localStorage.removeItem(key);
      continue;
    }
    const patch: Partial<StanzaSong> = {
      ...note.patch,
      ...Object.fromEntries(note.cleared.map((field) => [field, undefined])),
    };
    try {
      await db.transaction('rw', 'songs', async (tx) => {
        const songs = tx.table<StanzaSong, string>('songs');
        const row = await songs.get(key.slice(KEY_PREFIX.length));
        // Deleted since, already saved, or changed later (another tab, a sync): leave it alone.
        if (!row || row.updatedAt >= note.at) return;
        const untouched = Object.fromEntries(
          Object.entries(patch).filter(([field]) =>
            note.seen[field]?.includes(asJson(row[field as keyof StanzaSong]))
          )
        );
        if (Object.keys(untouched).length === 0) return;
        await songs.put(
          applyStanzaSongPatch(row, untouched, {
            now: note.at,
            touchUpdatedAt: note.touchUpdatedAt,
          })
        );
      });
      clearNote(key, note.token);
    } catch (error) {
      // Keep the note for the next open, and never stop the library from opening.
      console.warn('[stanza] could not restore an unsaved edit', error);
    }
  }
}
