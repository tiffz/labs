import Dexie, { type Table, type Transaction } from 'dexie';
import type {
  EncoreDriveUploadFolderOverrideLabels,
  EncoreDriveUploadFolderOverrides,
  EncoreMilestoneDefinition,
  EncorePerformance,
  EncoreRepertoireSavedSearch,
  EncoreSong,
  EncoreTableUiBundle,
} from '../types';
import type { EncoreOriginalSong } from '../originals/types';
import type { EncoreDriveContentIndex } from '../drive/encoreDriveContentIndex';
import { buildWireFromTables, defaultRepertoireExtrasRow, serializeRepertoireWire } from '../drive/repertoireWire';

export interface SyncMetaRow {
  id: 'default';
  rootFolderId?: string;
  performancesFolderId?: string;
  sheetMusicFolderId?: string;
  /** Optional folder for uploaded song recordings (MP3, MIDI, etc.). */
  recordingsFolderId?: string;
  repertoireFileId?: string;
  snapshotFileId?: string;
  /** ISO timestamp — updated when owner publishes `public_snapshot.json` (guest link content). */
  lastPublishedSnapshotAt?: string;
  /** Drive folderId for the sharded repertoire layout (`Encore_App/repertoire/`). */
  shardedRepertoireFolderId?: string;
  /** Drive fileId of the manifest at `Encore_App/repertoire/manifest.json`. */
  shardedManifestFileId?: string;
  /** Last manifest revision Encore reconciled against (Drive revision id or modified time). */
  shardedManifestRevision?: string;
  /** ISO timestamp Encore last finished a fan-out migration from the monolithic file. */
  shardedMigratedAt?: string;
  /** `Encore_App/Originals/` folder id. */
  originalsFolderId?: string;
  /** `Encore_App/Originals/originals_manifest.json` file id. */
  originalsManifestFileId?: string;
  originalsManifestRevision?: string;
  lastSyncedOriginalsMaxUpdatedAt?: string;
  lastOriginalsPushAt?: string;
  /**
   * Per original, the manifest `updatedAt` of the shard version this device last pulled and merged
   * or wrote itself. A push may overwrite a shard only while the manifest still names that version;
   * otherwise another device saved it since, and the push pulls and merges first. A missing entry
   * means unknown, which counts as moved.
   */
  originalsSyncedClocks?: Record<string, string>;
  /**
   * Per original, Drive's `modifiedTime` for the shard version this device last wrote. A shard
   * newer than the manifest is merged before a push writes over it, unless it is this one: merging
   * this device's own older bytes back would undo every removal made since.
   */
  originalsOwnShardWrites?: Record<string, string>;
}

/**
 * One row per pending shard write. Granular writes mark rows dirty; the background sync drains
 * the table by pushing only the affected shards. Cleared rows mean the shard is up to date.
 */
export interface DirtySyncRow {
  /** Compound id: `<kind>:<rowId>` (e.g. `song:abc123`) — keeps the table cheap to upsert. */
  id: string;
  kind: 'song' | 'performance' | 'extras' | 'original';
  /** The Encore row id this shard mirrors. For `extras`, always `"default"`. */
  rowId: string;
  /**
   * What the dirty entry represents — `upsert` writes the current row, `delete` removes the shard.
   * Lets the background pusher emit `DELETE` requests for rows the user removed locally.
   */
  op: 'upsert' | 'delete';
  /** ISO timestamp of when the row was marked dirty (debug + ordering). */
  markedAt: string;
}

/** Single-row table: venue catalog + global milestone template (mirrors `repertoire_data.json` extras). */
export interface RepertoireExtrasRow {
  id: 'default';
  venueCatalog: string[];
  milestoneTemplate: EncoreMilestoneDefinition[];
  /**
   * Optional owner display name override. Defaults to Google profile name when present.
   * Persists locally and syncs through `repertoire_data.json`; mirrored into the public snapshot
   * on publish so guests see "{name}'s repertoire".
   */
  ownerDisplayName?: string;
  /** Spotify playlist id for Practice page “Currently learning” playlist sync. */
  currentlyLearningSpotifyPlaylistId?: string;
  /**
   * Track ids present in the Currently Learning playlist as of the last successful import
   * phase. Drives the "Spotify-side removal flows back" path in {@link runEncoreSpotifyPlaylistSync}.
   */
  lastSyncedLearningPlaylistTrackIds?: string[];
  /**
   * Guest snapshot only: when true, only songs with at least one logged performance are published.
   */
  repertoireSpotifySyncPerformedOnly?: boolean;
  /** Named saved searches with optional Spotify playlist sync. */
  repertoireSavedSearches?: EncoreRepertoireSavedSearch[];
  /** Table column prefs for repertoire / performances (mirrors wire `tableUi`). */
  tableUi?: EncoreTableUiBundle;
  /** Optional Drive folder ids for category uploads; default = Encore `Encore_App` subfolders. */
  driveUploadFolderOverrides?: EncoreDriveUploadFolderOverrides;
  /** Optional labels for override folders (Drive folder titles). */
  driveUploadFolderOverrideLabels?: EncoreDriveUploadFolderOverrideLabels;
  /**
   * Content-hash index for O(1) duplicate detection at upload time (`contentFingerprintGroupKey`
   * → canonical Drive file). Rebuilt during organize; updated after uploads.
   */
  driveContentIndex?: EncoreDriveContentIndex;
  /** The exercises that somebody cleared. One that a side lacks without being in here is lost, and comes back. */
  deletedExerciseRunIds?: string[];
  /** The deleted songs, `id -> deletedAt`. One that a side lacks without a record here is lost, and comes back. */
  deletedSongIds?: Record<string, string>;
  deletedPerformanceIds?: Record<string, string>;
  /**
   * The same for originals. Those have a table and files of their own, but every device merges the
   * settings, so their records travel here. An original that is missing on Drive may only not have been
   * sent yet: without a record, nothing here is deleted.
   */
  deletedOriginalIds?: Record<string, string>;
  laterFields?: Record<string, unknown>;
  updatedAt: string;
}

/**
 * How much a version of the library file holds: per device, the number of its last save that is in it.
 * One version holds another when none of its numbers is lower.
 */
export type Saves = Record<string, number>;

/** A field that two people, or one person twice, changed without seeing the other change. */
export interface OpenQuestion {
  kind: 'song' | 'performance';
  rowId: string;
  /** Leads to the field, as in a `Clash`. The row here holds this device's value. */
  path: string[];
  /** The other values. Drive holds the first until somebody answers; the next is asked after it. */
  others: unknown[];
}

/** What the code before version 8 last knew of the library file. */
export interface OlderCodeSaw {
  /** Drive's time for the file. It asked for that only after it had read or sent the file. */
  modifiedTime?: string;
  /** The newest clock in the library then. */
  newestClock: string;
  /** When it last sent the library. */
  sentAt: string;
}

/** What this device knows of the library file. It changes only together with the rows it describes. */
export interface LibraryStateRow {
  id: 'default';
  /** What this device calls itself in {@link Saves}. */
  device: string;
  /** The highest number known here, for each device. */
  saves: Saves;
  /** The file that the copies are versions of, and the Google account it is in. */
  fileId?: string;
  account?: string;
  /**
   * The last versions that this device sent or read, oldest first, and when. `driveCopies` has their texts.
   * Older code drops the {@link Saves}, so `has` can say more than the file itself: which of them it holds.
   */
  copies: { id: string; saves: Saves; has: Saves; at: number }[];
  /**
   * The version that Drive holds: its copy, and Drive's time for it. Without a copy, Drive holds nothing
   * that can be read. Until the first sync, the copy is what the code before version 8 last knew of Drive.
   */
  onDrive?: { copyId?: string; modifiedTime?: string; olderCodeSaw?: OlderCodeSaw };
  /** What {@link olderTablesNow} said at the last look into the tables of older code. */
  olderTables?: string;
  questions: OpenQuestion[];
  /** Titles of what was deleted here and is back, until a sync that ends well has named them. */
  kept?: string[];
  /** Goes up with every change here. Only for words like "Backed up": a sync compares contents. */
  edits: number;
  /** The last of these edits that Drive holds. */
  sentEdits: number;
  /** When Drive last held all that this device had to send. */
  syncedAt?: string;
}

export class EncoreDB extends Dexie {
  songs!: Table<EncoreSong, string>;
  performances!: Table<EncorePerformance, string>;
  originals!: Table<EncoreOriginalSong, string>;
  originalTakeBlobs!: Table<import('../originals/originalTakeLocalAudio').OriginalTakeBlobRow, string>;
  syncMeta!: Table<SyncMetaRow, string>;
  repertoireExtras!: Table<RepertoireExtrasRow, string>;
  dirtySync!: Table<DirtySyncRow, string>;
  libraryState!: Table<LibraryStateRow, string>;
  driveCopies!: Table<{ id: string; text: string }, string>;

  constructor() {
    super('encore-repertoire');
    this.version(1).stores({
      songs: 'id, updatedAt, title, artist',
      performances: 'id, songId, date, updatedAt, venueTag',
      syncMeta: 'id',
    });
    this.version(2).stores({
      songs: 'id, updatedAt, title, artist',
      performances: 'id, songId, date, updatedAt, venueTag',
      syncMeta: 'id',
    });
    this.version(3).stores({
      songs: 'id, updatedAt, title, artist, practicing',
      performances: 'id, songId, date, updatedAt, venueTag',
      syncMeta: 'id',
      repertoireExtras: 'id',
    });
    this.version(4).stores({
      songs: 'id, updatedAt, title, artist, practicing',
      performances: 'id, songId, date, updatedAt, venueTag',
      syncMeta: 'id',
      repertoireExtras: 'id',
      dirtySync: 'id, kind, markedAt',
    });
    this.version(5).stores({
      songs: 'id, updatedAt, title, artist, practicing',
      performances: 'id, songId, date, updatedAt, venueTag',
      originals: 'id, updatedAt, title, status',
      syncMeta: 'id',
      repertoireExtras: 'id',
      dirtySync: 'id, kind, markedAt',
    });
    this.version(6).stores({
      songs: 'id, updatedAt, title, artist, practicing',
      performances: 'id, songId, date, updatedAt, venueTag',
      originals: 'id, updatedAt, title',
      syncMeta: 'id',
      repertoireExtras: 'id',
      dirtySync: 'id, kind, markedAt',
    });
    this.version(7).stores({
      songs: 'id, updatedAt, title, artist, practicing',
      performances: 'id, songId, date, updatedAt, venueTag',
      originals: 'id, updatedAt, title',
      originalTakeBlobs: 'id, songId, takeId, updatedAt',
      syncMeta: 'id',
      repertoireExtras: 'id',
      dirtySync: 'id, kind, markedAt',
    });
    // The library moves to tables of its own. A tab that still runs older code would write its old rows
    // over newer ones, and a higher version does not shut it out: Dexie closes the database under it and
    // then opens it again at whatever version it finds. So older code keeps the old tables, in a tab left
    // open or after a rollback. It is one more device, which syncs through Drive. What it has changed
    // comes over at the next start and in every sync (`takeFromOlderCode`).
    this.version(8)
      .stores({
        librarySongs: 'id, updatedAt, title, artist, practicing',
        libraryPerformances: 'id, songId, date, updatedAt, venueTag',
        librarySettings: 'id',
        libraryState: 'id',
        driveCopies: 'id',
      })
      .upgrade(moveLibrary);
    this.songs = this.table('librarySongs');
    this.performances = this.table('libraryPerformances');
    this.repertoireExtras = this.table('librarySettings');
  }
}

export function newLibraryState(): LibraryStateRow {
  return { id: 'default', device: crypto.randomUUID(), saves: {}, copies: [], questions: [], edits: 0, sentEdits: 0 };
}

/** The library in the tables of the code before version 8, and which rows of it that code has not sent. */
export async function readOlderTables(tx: Transaction) {
  const songs: EncoreSong[] = await tx.table('songs').toArray();
  const performances: EncorePerformance[] = await tx.table('performances').toArray();
  const settings: RepertoireExtrasRow | undefined = await tx.table('repertoireExtras').get('default');
  const meta: Record<string, string | undefined> = (await tx.table('syncMeta').get('default')) ?? {};
  const saw: OlderCodeSaw = {
    modifiedTime: meta.lastRemoteModified,
    newestClock: meta.lastSyncedLocalMaxUpdatedAt ?? '',
    sentAt: meta.lastSuccessfulPushAt ?? '',
  };
  const marks: DirtySyncRow[] = await tx.table('dirtySync').where('kind').notEqual('original').toArray();
  const marked = new Set(marks.filter((mark) => mark.markedAt > saw.sentAt).map((mark) => mark.id));
  /** `clock` is that of the row, or of its delete record. */
  const isUnsent = (kind: DirtySyncRow['kind'], rowId: string, clock = '') =>
    marked.has(dirtySyncRowKey(kind, rowId)) || clock > saw.newestClock;
  const library = buildWireFromTables(songs, performances, settings ?? defaultRepertoireExtrasRow(''));
  return { library, settings, saw, isUnsent, hasMarks: marked.size > 0 };
}

/** Another text as soon as older code has saved or synced something. Every sync asks for it, so it reads five rows. */
export async function olderTablesNow(tx: Transaction): Promise<string> {
  const newest = async (table: string, clock: string) =>
    (await tx.table(table).orderBy(clock).reverse().filter((row) => row.kind !== 'original').first())?.[clock];
  const meta = await tx.table('syncMeta').get('default');
  return JSON.stringify([
    await newest('songs', 'updatedAt'),
    await newest('performances', 'updatedAt'),
    await newest('dirtySync', 'markedAt'),
    (await tx.table('repertoireExtras').get('default'))?.updatedAt,
    meta?.lastSuccessfulPullAt,
    meta?.lastSuccessfulPushAt,
  ]);
}

/** The copy of the older tables as they were at the last look. */
export const OLDER_TABLES = 'older tables';

async function moveLibrary(tx: Transaction): Promise<void> {
  const { library, settings, saw, isUnsent, hasMarks } = await readOlderTables(tx);
  await tx.table('librarySongs').bulkPut(library.songs);
  await tx.table('libraryPerformances').bulkPut(library.performances);
  if (settings) await tx.table('librarySettings').put(settings);
  // Older code sends this with its next write, and Drive would refuse that for good.
  await tx.table('syncMeta').update('default', { lastRemoteEtag: undefined });

  // What Drive holds, as far as the older code knew: this library, less the rows that it had not sent.
  const songs = library.songs.filter((row) => !isUnsent('song', row.id, row.updatedAt));
  const performances = library.performances.filter((row) => !isUnsent('performance', row.id, row.updatedAt));
  // Where two versions of the settings differ, the later one stands. Those that wait to be sent come after
  // any on Drive, and all others before. Only a mark tells, because a delete gave them a new clock too.
  const exportedAt = saw.newestClock && isUnsent('extras', 'default') ? '9999' : '';
  const copyId = 'before version 8';
  await tx.table('driveCopies').bulkPut([
    { id: copyId, text: serializeRepertoireWire({ ...library, songs, performances, exportedAt }) },
    { id: OLDER_TABLES, text: serializeRepertoireWire(library) },
  ]);
  const hasUnsent = hasMarks || songs.length < library.songs.length || performances.length < library.performances.length;
  await tx.table('libraryState').put({
    ...newLibraryState(),
    onDrive: { copyId, olderCodeSaw: saw },
    olderTables: await olderTablesNow(tx),
    edits: hasUnsent ? 1 : 0,
  });
}

export const encoreDb = new EncoreDB();

export async function getLibraryState(): Promise<LibraryStateRow> {
  const state = await encoreDb.libraryState.get('default');
  if (state) return state;
  const fresh = newLibraryState();
  await encoreDb.libraryState.put(fresh);
  return fresh;
}

export async function getSyncMeta(): Promise<SyncMetaRow> {
  const row = await encoreDb.syncMeta.get('default');
  if (row) return row;
  const initial: SyncMetaRow = { id: 'default' };
  await encoreDb.syncMeta.put(initial);
  return initial;
}

export async function patchSyncMeta(patch: Partial<Omit<SyncMetaRow, 'id'>>): Promise<void> {
  const cur = await getSyncMeta();
  const defined = Object.fromEntries(
    Object.entries(patch as Record<string, unknown>).filter(([, v]) => v !== undefined),
  ) as Partial<Omit<SyncMetaRow, 'id'>>;
  await encoreDb.syncMeta.put({ ...cur, ...defined, id: 'default' });
}

/** Compose the compound id used by the {@link DirtySyncRow} table. */
export function dirtySyncRowKey(kind: DirtySyncRow['kind'], rowId: string): string {
  return `${kind}:${rowId}`;
}

/** Mark a row dirty for the next sharded sync push. Safe to call repeatedly — it upserts. */
let lastDirtyMarkedMs = 0;

function nextDirtyMarkedAt(): string {
  const now = Date.now();
  lastDirtyMarkedMs = now > lastDirtyMarkedMs ? now : lastDirtyMarkedMs + 1;
  return new Date(lastDirtyMarkedMs).toISOString();
}

export async function markDirtyRow(
  kind: DirtySyncRow['kind'],
  rowId: string,
  op: DirtySyncRow['op'] = 'upsert',
): Promise<void> {
  await encoreDb.dirtySync.put({
    id: dirtySyncRowKey(kind, rowId),
    kind,
    rowId,
    op,
    markedAt: nextDirtyMarkedAt(),
  });
}

/** Bulk-mark variant; combined with `markDirtyRow` for single-row writes. */
export async function markDirtyRows(
  rows: Array<{ kind: DirtySyncRow['kind']; rowId: string; op?: DirtySyncRow['op'] }>,
): Promise<void> {
  if (rows.length === 0) return;
  const now = nextDirtyMarkedAt();
  await encoreDb.dirtySync.bulkPut(
    rows.map((r) => ({
      id: dirtySyncRowKey(r.kind, r.rowId),
      kind: r.kind,
      rowId: r.rowId,
      op: r.op ?? 'upsert',
      markedAt: now,
    })),
  );
}

/** Drain dirty entries; used by the sharded background sync to know what to push. */
export async function takeDirtyRows(): Promise<DirtySyncRow[]> {
  return encoreDb.dirtySync.toArray();
}

export type DirtyRowClearTarget = string | Pick<DirtySyncRow, 'id' | 'markedAt'>;

/**
 * Clear specific dirty entries after a successful push.
 *
 * When a caller passes `{ id, markedAt }` from the snapshot it read before pushing, the row is
 * deleted only if its stored `markedAt` still matches — an edit made while the push was in flight
 * wrote a newer `markedAt` and stays dirty for the next push.
 */
export async function clearDirtyRows(entries: DirtyRowClearTarget[]): Promise<void> {
  if (entries.length === 0) return;
  await encoreDb.transaction('rw', encoreDb.dirtySync, async () => {
    const toDelete: string[] = [];
    for (const entry of entries) {
      if (typeof entry === 'string') {
        toDelete.push(entry);
        continue;
      }
      const current = await encoreDb.dirtySync.get(entry.id);
      if (current && current.markedAt === entry.markedAt) {
        toDelete.push(entry.id);
      }
    }
    if (toDelete.length > 0) {
      await encoreDb.dirtySync.bulkDelete(toDelete);
    }
  });
}
