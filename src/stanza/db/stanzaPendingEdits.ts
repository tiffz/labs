import type Dexie from 'dexie';

import { recordDeletedMarkerIds } from '../utils/stanzaMarkerTombstones';
import type { StanzaSong, StanzaStemTrack } from './stanzaDb';

/**
 * Song edits that have started saving but have not landed yet.
 *
 * A song row holds its recording, so every save writes the whole file again: about 50 ms for 50 MB
 * and 700 ms for 500 MB on an M1. Reloading or closing the tab in that time aborts the write, though
 * the screen already shows the edit. `localStorage` is synchronous, so a note made before the write
 * starts survives. The next open applies any note left behind (`stanzaDb`'s `ready` hook).
 *
 * One note per song, so edits queued behind a slow save merge into it. Each field belongs to the last
 * edit that set it, so one save landing never clears an edit that is still waiting.
 */

const KEY_PREFIX = 'stanza-pending-edit:';

export type StanzaSongPatch = Partial<StanzaSong> & Pick<StanzaSong, 'id'>;

interface PendingEdit {
  /** Per field: the last edit that set it. Only that edit may clear it. */
  owners: Record<string, string>;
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
  /**
   * Per field: the fields saved in the same edit. They depend on each other (moving a section start
   * also moves its beat offset), so replay applies all of them or none.
   */
  savedWith?: Record<string, string[]>;
}

/** An edit that could not be restored, because something newer had changed the same song. */
export interface DroppedStanzaEdit {
  title: string;
  /** What the edit changed, in the words the screen uses. */
  changed: string;
}

const FIELD_NAMES: Partial<Record<keyof StanzaSong, string>> = {
  drumPattern: 'drum pattern',
  drumPatternBySegmentId: 'drum pattern',
  localTransposeSemitones: 'pitch',
  markers: 'section',
  metronomeBySegmentId: 'tempo or Beat 1',
  metronomeSongCalibration: 'tempo or Beat 1',
  stems: 'layer',
  title: 'title',
};

let droppedEdits: DroppedStanzaEdit[] = [];

/** Edits dropped when the library opened. Each is returned once, so the user hears of it once. */
export function takeDroppedStanzaEdits(): DroppedStanzaEdit[] {
  const taken = droppedEdits;
  droppedEdits = [];
  return taken;
}

/** Notes whose save failed while the page stayed open. A later edit must not carry them along. */
const failedTokens = new Set<string>();

const asJson = (value: unknown): string => JSON.stringify(value) ?? 'undefined';

/** Too big to note, and only ever written with the recording itself. */
const MEDIA_FIELDS = ['localAudioBlob', 'localVideoThumbnailBlob'];

/** A field as it goes into a note: layers without their audio, which stays in the stored row. */
function withoutLayerAudio(field: string, value: unknown): unknown {
  if (field !== 'stems' || !Array.isArray(value)) return value;
  // JSON drops `undefined`.
  return (value as StanzaStemTrack[]).map((layer) => ({
    ...layer,
    localBlob: undefined,
  }));
}

/** Noted layers with the row's audio put back, or `null` when the row does not have it. */
function withLayerAudio(
  layers: Omit<StanzaStemTrack, 'localBlob'>[],
  row: StanzaSong
): StanzaStemTrack[] | null {
  const stored = new Map(
    row.stems?.map((layer) => [layer.id, layer.localBlob])
  );
  if (!layers.every((layer) => stored.has(layer.id))) return null;
  return layers.map((layer) => ({
    ...layer,
    localBlob: stored.get(layer.id)!,
  }));
}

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

/** Take fields out of a note. */
function dropFields(
  note: PendingEdit,
  drop: (field: string) => boolean
): PendingEdit {
  const keep = <T>(fields: Record<string, T>) =>
    Object.fromEntries(
      Object.entries(fields).filter(([field]) => !drop(field))
    );
  return {
    ...note,
    patch: keep(note.patch),
    cleared: note.cleared.filter((field) => !drop(field)),
    seen: keep(note.seen),
    owners: keep(note.owners ?? {}),
    savedWith: keep(note.savedWith ?? {}),
  };
}

/** Remove one edit from the note, and the note itself once nothing is left in it. */
function clearEdit(key: string, token: string, now: number): void {
  const note = readNote(key);
  if (!note) return;
  const rest = dropFields(note, (field) => {
    const owner = note.owners?.[field];
    return owner === token || (owner != null && failedTokens.has(owner));
  });
  try {
    if (Object.keys(rest.seen).length === 0) {
      localStorage.removeItem(key);
      return;
    }
    // What is left has still not been saved, so it stays newer than the row this save wrote.
    const next = { ...rest, at: Math.max(rest.at, now + 1) };
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // The save landed, so this must not fail it. Replay skips a leftover note once the row is newer.
  }
}

/**
 * Note an edit before its save starts. `base` is the row the user was looking at. Call `clear` once
 * the save commits or a newer edit replaces this one, or `failed` if the save is refused.
 *
 * Skipped when the edit brings audio the stored row does not have: a new recording or layer, or
 * undoing the removal of one.
 */
export function notePendingStanzaEdit(
  { id, ...rawPatch }: StanzaSongPatch,
  base: StanzaSong | undefined,
  opts: { now: number; touchUpdatedAt: boolean }
): { clear: () => void; failed: () => void } {
  const notNoted = { clear: () => {}, failed: () => {} };
  if (!base || MEDIA_FIELDS.some((field) => field in rawPatch)) return notNoted;
  const storedLayers = new Set(base.stems?.map((layer) => layer.id));
  if (rawPatch.stems?.some((layer) => !storedLayers.has(layer.id)))
    return notNoted;
  const patch = Object.fromEntries(
    Object.entries(rawPatch).map(([field, value]) => [
      field,
      withoutLayerAudio(field, value),
    ])
  );
  if (!survivesJson(patch)) return notNoted;
  const key = KEY_PREFIX + id;
  const token = `${opts.now}-${Math.random()}`;
  try {
    const stored = readNote(key);
    const earlier =
      stored &&
      dropFields(stored, (field) =>
        failedTokens.has(stored.owners?.[field] ?? '')
      );
    const seen = { ...earlier?.seen };
    const owners = { ...earlier?.owners };
    const savedWith = { ...earlier?.savedWith };
    const fields = Object.keys(patch);
    for (const [field, value] of Object.entries(patch)) {
      const start = withoutLayerAudio(field, base[field as keyof StanzaSong]);
      // The start again each time: a sync may have changed the row since the edit was first noted.
      seen[field] = [
        ...new Set([...(seen[field] ?? []), asJson(start), asJson(value)]),
      ];
      savedWith[field] = [...new Set([...(savedWith[field] ?? []), ...fields])];
      owners[field] = token;
    }
    const note: PendingEdit = {
      owners,
      at: Math.max(opts.now, earlier?.at ?? 0),
      touchUpdatedAt: opts.touchUpdatedAt || earlier?.touchUpdatedAt === true,
      patch: { ...earlier?.patch, ...patch },
      cleared: [
        ...(earlier?.cleared ?? []).filter((field) => !(field in patch)),
        ...Object.keys(patch).filter((field) => patch[field] === undefined),
      ],
      seen,
      savedWith,
    };
    localStorage.setItem(key, JSON.stringify(note));
  } catch {
    // Storage full or blocked: the save itself still runs.
    return notNoted;
  }
  return {
    clear: () => clearEdit(key, token, opts.now),
    // Only in memory: a save aborted by the page closing may also report failure, and that note is
    // the one to keep.
    failed: () => failedTokens.add(token),
  };
}

/** True while an edit whose save failed is still waiting: no later save has replaced it. */
export function hasFailedStanzaEdit(): boolean {
  try {
    return Object.keys(localStorage).some(
      (key) =>
        key.startsWith(KEY_PREFIX) &&
        Object.values(readNote(key)?.owners ?? {}).some((owner) =>
          failedTokens.has(owner)
        )
    );
  } catch {
    return false;
  }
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
    try {
      const raw = localStorage.getItem(key);
      const note = readNote(key);
      if (!note) {
        localStorage.removeItem(key);
        continue;
      }
      const patch: Partial<StanzaSong> = {
        ...note.patch,
        ...Object.fromEntries(note.cleared.map((field) => [field, undefined])),
      };
      let dropped = null as DroppedStanzaEdit | null;
      await db.transaction('rw', 'songs', async (tx) => {
        const songs = tx.table<StanzaSong, string>('songs');
        const row = await songs.get(key.slice(KEY_PREFIX.length));
        // Deleted, or changed later (another tab, a sync): leave it alone. An equal time is not proof
        // that this edit landed, since two saves can start in the same millisecond.
        if (!row) return;
        /** Remember what the user loses. A field already holding the edit's value is no loss. */
        const drop = (fields: string[], title = row.title) => {
          const lost = fields.filter(
            (field) =>
              asJson(withoutLayerAudio(field, row[field as keyof StanzaSong])) !==
              asJson(withoutLayerAudio(field, patch[field as keyof StanzaSong]))
          );
          if (lost.length === 0) return;
          const names = new Set(
            lost.map((field) => FIELD_NAMES[field as keyof StanzaSong])
          );
          const [only] = names;
          dropped = {
            title,
            changed: names.size === 1 && only ? `${only} change` : 'changes',
          };
        };
        if (row.updatedAt > note.at) {
          drop(Object.keys(patch));
          return;
        }
        const layers = patch.stems && withLayerAudio(patch.stems, row);
        const canApply = (field: string) =>
          !(field === 'stems' && layers === null) &&
          note.seen[field]?.includes(
            asJson(withoutLayerAudio(field, row[field as keyof StanzaSong]))
          );
        const untouched: Partial<StanzaSong> = Object.fromEntries(
          Object.entries(patch).filter(([field]) =>
            [field, ...(note.savedWith?.[field] ?? [])].every(
              (other) => !(other in patch) || canApply(other)
            )
          )
        );
        drop(
          Object.keys(patch).filter((field) => !(field in untouched)),
          untouched.title
        );
        if (untouched.stems && layers) untouched.stems = layers;
        if (Object.keys(untouched).length === 0) return;
        await songs.put(
          applyStanzaSongPatch(row, untouched, {
            now: note.at,
            touchUpdatedAt: note.touchUpdatedAt,
          })
        );
      });
      if (dropped) droppedEdits.push(dropped);
      if (localStorage.getItem(key) === raw) localStorage.removeItem(key);
    } catch (error) {
      // Keep the note for the next open, and never stop the library from opening.
      console.warn('[stanza] could not restore an unsaved edit', error);
    }
  }
}
