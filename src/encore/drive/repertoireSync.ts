import type { Table } from 'dexie';
import { maybePinDailyDriveFileRevision } from '../../shared/drive/driveRevisionPinning';
import { reportRowsPutBack } from '../../shared/drive/labsDriveKeepEveryRow';
import {
  LabsDriveRemoteChangedError,
  labsDriveBaselineAt,
  labsDriveRemoteMovedSinceBaseline,
} from '../../shared/drive/labsDriveWriteBaseline';
import { encoreDb, getLibraryState, type LibraryStateRow, type Saves } from '../db/encoreDb';
import { inLibraryTransaction } from '../db/libraryWrites';
import { clockAfter } from '../db/rowClock';
import { sameJson } from '../utils/sameJson';
import { ensureEncoreDriveLayout, forgetLibraryFile } from './bootstrapFolders';
import { DriveHttpError, driveGetFileMetadata, driveGetMedia, drivePatchJsonMedia } from './driveFetch';
import { keepSafetyCopy } from './encoreDriveUndoSnapshots';
import {
  countChangedRows,
  libraryForDrive,
  mergeLibraries,
  sameLibrary,
  uniteWithFile,
  withEveryRow,
  type Library,
} from './repertoireLibraryMerge';
import { isShardedSyncEnabled, pullChangedShards } from './repertoireSharded';
import {
  buildWireFromTables,
  defaultRepertoireExtrasRow,
  parseRepertoireWire,
  repertoireExtrasFromWire,
  serializeRepertoireWire,
} from './repertoireWire';
import { withinTime } from './withinTime';

/*
 * The library is one file on Drive that every device reads and writes whole.
 *
 * Each version of the file says which saves of which devices it holds (`saves`), and a device keeps the
 * last versions that it sent or read. So it can tell which of them the file on Drive has grown from. What
 * differs from that version here is what this device changed. What differs from it on Drive is what the
 * others changed. No clock and no list of changes has to be right.
 *
 * Two devices can write in the same moment, and an answer from Drive can get lost or come late. Nobody
 * has to notice: the next version of the file does not hold the save that went missing, so to the device
 * that made it, its change is still a change.
 */

const LOOK_OR_READ_MS = 30_000;
const WRITE_MS = 120_000;
/** How often one sync looks at Drive before it leaves the rest to the next one. */
const LOOKS = 12;
const COPIES = 10;

const NOTHING: Library = {
  version: 1, exportedAt: '', songs: [], performances: [], deletedSongIds: undefined, deletedPerformanceIds: undefined,
};

export interface RepertoireSyncOptions {
  /** False once the token is no longer the one in use. The sync then stops before it writes anything. */
  isCurrent?: () => boolean;
  /** The address of the signed-in Google account. */
  account?: string | null;
  /** The small save after an edit. */
  isSmallSave?: boolean;
  /** What the person said to {@link RepertoireSyncResult.ask}. */
  answer?: 'replace the file' | 'add to this account';
}

export interface RepertoireSyncResult {
  /** True when this device and Drive are in step, but for the open questions. */
  ok: boolean;
  error?: string;
  /** Only a person can say how to go on. Nothing was written, here or on Drive. */
  ask?: 'file cannot be read' | 'another account';
  /** Set when both this device and Drive had changes: how many rows each brought. */
  autoMerged?: { localOnlyCount: number; remoteOnlyCount: number };
}

/** This device's library as it would read back from the file, so that only real changes look like one. */
async function readLibrary(): Promise<Library> {
  const extras = (await encoreDb.repertoireExtras.get('default')) ?? defaultRepertoireExtrasRow('');
  const rows = [await encoreDb.songs.toArray(), await encoreDb.performances.toArray()] as const;
  return parseRepertoireWire(serializeRepertoireWire(buildWireFromTables(...rows, extras)));
}

/** Write what differs between two versions of this device's library. */
async function writeLibrary(before: Library, after: Library): Promise<void> {
  const write = async <T extends { id: string }>(table: Table<T, string>, old: T[], now: T[]) => {
    const was = new Map(old.map((row) => [row.id, row]));
    await table.bulkPut(now.filter((row) => !sameJson(was.get(row.id), row)));
    for (const { id } of now) was.delete(id);
    await table.bulkDelete([...was.keys()]);
  };
  await write(encoreDb.songs, before.songs, after.songs);
  await write(encoreDb.performances, before.performances, after.performances);

  const extras = (await encoreDb.repertoireExtras.get('default')) ?? defaultRepertoireExtrasRow('');
  const next = { ...repertoireExtrasFromWire(after), updatedAt: extras.updatedAt };
  if (!sameJson(next, extras)) await encoreDb.repertoireExtras.put({ ...next, updatedAt: clockAfter(extras.updatedAt) });
}

async function readCopy(id: string | undefined): Promise<Library | undefined> {
  const copy = id === undefined ? undefined : await encoreDb.driveCopies.get(id);
  return copy && parseRepertoireWire(copy.text);
}

/** Keep a version of the file. The oldest makes room, but never the one that Drive holds. */
async function keepCopy(state: LibraryStateRow, text: string, saves: Saves): Promise<string> {
  const copy = { id: crypto.randomUUID(), saves };
  await encoreDb.driveCopies.put({ id: copy.id, text });
  const oldest = state.copies.find(({ id }) => id !== state.onDrive?.copyId);
  const others = state.copies.length < COPIES ? state.copies : state.copies.filter((old) => old !== oldest);
  state.copies = [...others, copy];
  return copy.id;
}

const holds = (file: Saves, copy: Saves) => Object.entries(copy).every(([device, n]) => (file[device] ?? 0) >= n);

const newestSaves = (a: Saves, b: Saves): Saves =>
  Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((key) => [key, Math.max(a[key] ?? 0, b[key] ?? 0)]));

/**
 * The newest version that a version with these `saves` has grown from. Two versions can cross, each without
 * the news of the other. What has grown from both has what the two say together.
 */
async function sharedLibrary(copies: LibraryStateRow['copies'], saves: Saves): Promise<Library | undefined> {
  const shared = copies.filter((copy) => holds(saves, copy.saves));
  const isOldNews = (copy: (typeof shared)[number]) =>
    shared.some((other) => holds(other.saves, copy.saves) && !holds(copy.saves, other.saves));
  const newest = shared.filter((copy) => !isOldNews(copy)).at(-1);
  const library = await readCopy(newest?.id);
  if (!newest || !library) return undefined;
  const crossing = shared.filter((copy) => !holds(newest.saves, copy.saves));
  if (crossing.length === 0) return library;
  const theirs = (await sharedLibrary(crossing, saves))!;
  const inBoth = shared.filter((copy) => holds(newest.saves, copy.saves) && crossing.some((other) => holds(other.saves, copy.saves)));
  const base = (await sharedLibrary(inBoth, saves)) ?? NOTHING;
  const both = mergeLibraries({ base, mine: library, theirs, questions: [] });
  // Where the two clash, neither value is what both sides started from. So the merge has to ask.
  return libraryForDrive(both.library, both.questions.map((question) => ({ ...question, others: [undefined] })), undefined);
}

/**
 * What Drive lacks of this device's library. Undefined when it lacks nothing. `held` is what Drive holds.
 * It also counts the edits in `state`, which say whether everything here is backed up.
 */
function findUnsent(state: LibraryStateRow, mine: Library, held: Library | undefined): Library | undefined {
  const library = libraryForDrive(mine, state.questions, held);
  if (held && sameLibrary(library, held)) {
    Object.assign(state, { sentEdits: state.edits, syncedAt: new Date().toISOString() });
    return undefined;
  }
  // A merge can leave something to send though nobody edited anything here.
  if (state.sentEdits === state.edits) state.edits += 1;
  return library;
}

type SeenOnDrive = Pick<LibraryStateRow, 'fileId' | 'onDrive'>;

/** Change what this device knows of the file. False when another tab has done so since `seen`: look again. */
function changeState<T>(seen: SeenOnDrive, change: (state: LibraryStateRow) => Promise<T>): Promise<T | false> {
  const copyIds = ({ copies, onDrive }: LibraryStateRow) => [...copies.map(({ id }) => id), onDrive?.copyId ?? ''];
  return inLibraryTransaction(async () => {
    const state = await getLibraryState();
    if (state.fileId !== seen.fileId || !sameJson(state.onDrive, seen.onDrive)) return false;
    const before = copyIds(state);
    const result = await change(state);
    await encoreDb.libraryState.put(state);
    await encoreDb.driveCopies.bulkDelete(before.filter((id) => !copyIds(state).includes(id)));
    return result;
  });
}

/** Merge a version of the file into this device. */
async function mergeFile(state: LibraryStateRow, text: string, file: Library, modifiedTime: string | undefined) {
  const mine = await readLibrary();
  // This device has merged all that the file holds: an older upload landed over a newer one, or nobody has
  // written since the older code last saw it.
  const isKnown = file.saves ? holds(state.saves, file.saves) : modifiedTime && modifiedTime === state.onDrive?.olderCodeSaw;
  const shared = isKnown ? file : file.saves && (await sharedLibrary(state.copies, file.saves));
  // Settings from before the first sync give way to those on Drive.
  const held = (await readCopy(state.onDrive?.copyId)) ?? { ...mine, ...NOTHING };
  // Three devices can cross in such a way that this one never saw what the others started from. Then it
  // cannot tell an old value from a changed one: it asks about what differs, and lets nothing go.
  const isCrossing = file.saves !== undefined && state.copies.length > 0;
  const { deletedSongIds, deletedPerformanceIds } = mine;
  const known = isCrossing ? { ...held, ...NOTHING } : { ...held, deletedSongIds, deletedPerformanceIds };
  const merge = mergeLibraries({
    base: shared ?? known,
    mine,
    theirs: shared ? file : uniteWithFile(known, file),
    questions: state.questions,
  });
  const { library, putBack } = withEveryRow(merge.library, [mine, file]);
  await writeLibrary(mine, library);

  // Older code writes no `saves`. Its versions count by Drive's clock, like the saves of one more device.
  const saves = file.saves ?? { 'older code': Date.parse(modifiedTime ?? '') || 0 };
  // Somebody else saves under this device's name: its data was copied to a new computer, or is a backup.
  if ((saves[state.device] ?? 0) > (state.saves[state.device] ?? 0)) state.device = crypto.randomUUID();
  state.onDrive = { copyId: await keepCopy(state, text, saves), modifiedTime };
  state.saves = newestSaves(state.saves, saves);
  state.questions = merge.questions;
  const hasUnsent = findUnsent(state, library, file) !== undefined;
  return { mine, library, putBack: merge.putBack + putBack, hasUnsent };
}

/** Look at the file. Undefined when this account cannot see it. */
async function lookAtFile(accessToken: string, fileId: string) {
  try {
    return await withinTime(LOOK_OR_READ_MS, (signal) =>
      driveGetFileMetadata(accessToken, fileId, 'id,modifiedTime,size,trashed', signal),
    );
  } catch (e) {
    if (e instanceof DriveHttpError && e.status === 404) return undefined;
    throw e;
  }
}

/** Read the file. `library` is undefined when it arrived whole and still makes no sense. */
async function readFile(accessToken: string, fileId: string, size: string | undefined) {
  const text = await withinTime(LOOK_OR_READ_MS, (signal) => driveGetMedia(accessToken, fileId, signal));
  try {
    return { text, library: parseRepertoireWire(text) };
  } catch {
    if (size && new TextEncoder().encode(text).length !== Number(size)) {
      throw new Error('The library on Drive did not arrive whole.');
    }
    return { text, library: undefined };
  }
}

async function bringInStep(
  accessToken: string,
  { isCurrent = () => true, account, isSmallSave = false, answer }: RepertoireSyncOptions,
): Promise<RepertoireSyncResult> {
  let autoMerged: RepertoireSyncResult['autoMerged'];
  const stopped = { ok: false };
  const mayAdd = answer === 'add to this account';

  for (let look = 1; look <= LOOKS; look += 1) {
    const { repertoireFileId: fileId } = await ensureEncoreDriveLayout(accessToken);
    const seen = await getLibraryState();
    const isAnother = seen.account && account && seen.account !== account;
    if (isAnother && !mayAdd) return { ok: false, ask: 'another account' };
    const onDrive = await lookAtFile(accessToken, fileId);
    if (!isCurrent()) return stopped;

    if (!onDrive || onDrive.trashed) {
      // Another account cannot see the file, and that looks the same as a file that is gone for good. Before
      // the first sync there is nothing to ask: the songs here have not been in any account.
      const mayBeAnothers = !onDrive && seen.onDrive !== undefined && (seen.account ?? '') !== (account ?? '');
      if (mayBeAnothers && !mayAdd && (await encoreDb.songs.count()) > 0) return { ok: false, ask: 'another account' };
      await forgetLibraryFile(fileId);
      continue;
    }

    const { modifiedTime, size, etag } = onDrive;
    const hasMoved = labsDriveRemoteMovedSinceBaseline(labsDriveBaselineAt(seen.onDrive?.modifiedTime), onDrive);
    if (hasMoved || seen.fileId !== fileId) {
      const file = await readFile(accessToken, fileId, size);
      if (!isCurrent()) return stopped;
      if (!file.library && answer !== 'replace the file') return { ok: false, ask: 'file cannot be read' };
      const merge = await changeState(seen, async (state) => {
        if (state.fileId !== fileId) state.copies = [];
        state.fileId = fileId;
        state.account = account ?? state.account;
        if (file.library) return mergeFile(state, file.text, file.library, modifiedTime);
        state.onDrive = { modifiedTime };
        return undefined;
      });
      if (!merge || !file.library) continue;
      reportRowsPutBack('encore', merge.putBack);
      const remoteOnlyCount = countChangedRows(merge.mine, merge.library);
      if (remoteOnlyCount > 0) {
        await keepSafetyCopy(merge.mine, isSmallSave);
        const localOnlyCount = countChangedRows(file.library, merge.library);
        if (localOnlyCount > 0) autoMerged = { localOnlyCount, remoteOnlyCount };
      }
      if (isShardedSyncEnabled()) await pullChangedShards(accessToken);
      // The next look comes right before the upload, so that no other save slips in between.
      if (merge.hasUnsent) continue;
      return { ok: true, autoMerged };
    }

    const next = await changeState(seen, async (state) => {
      const held = await readCopy(state.onDrive?.copyId);
      const mine = await readLibrary();
      // No merge ran, so nothing else would notice a row that a fault has dropped here.
      const { library: whole, putBack } = withEveryRow(mine, held ? [mine, held] : [mine]);
      if (putBack > 0) await writeLibrary(mine, whole);
      const library = findUnsent(state, whole, held);
      if (!library) return { putBack };
      state.saves = { ...state.saves, [state.device]: (state.saves[state.device] ?? 0) + 1 };
      const text = serializeRepertoireWire({
        ...library,
        exportedAt: clockAfter(held?.exportedAt ?? ''),
        saves: state.saves,
      });
      return { putBack, upload: { text, copyId: await keepCopy(state, text, state.saves), edits: state.edits } };
    });
    if (!next) continue;
    reportRowsPutBack('encore', next.putBack);
    const { upload } = next;
    if (!upload) return { ok: true, autoMerged };
    if (!isCurrent()) return stopped;
    try {
      const written = await withinTime(WRITE_MS, (signal) =>
        drivePatchJsonMedia(accessToken, fileId, upload.text, etag, signal),
      );
      void maybePinDailyDriveFileRevision(accessToken, fileId);
      const isRecorded = await changeState(seen, async (state) => {
        state.onDrive = { copyId: upload.copyId, modifiedTime: written.modifiedTime };
        Object.assign(state, { sentEdits: upload.edits, syncedAt: new Date().toISOString() });
        return true;
      });
      if (isRecorded) return { ok: true, autoMerged };
    } catch (e) {
      // Another device was faster, or somebody deleted the file. The next look tells.
      if (!(e instanceof DriveHttpError && (e.status === 412 || e.status === 404))) throw e;
    }
  }
  throw new LabsDriveRemoteChangedError('Encore');
}

/** Bring this device and Drive in step: merge what others saved, then send what Drive lacks. */
export async function syncRepertoire(
  accessToken: string,
  options: RepertoireSyncOptions = {},
): Promise<RepertoireSyncResult> {
  try {
    return await bringInStep(accessToken, options);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
