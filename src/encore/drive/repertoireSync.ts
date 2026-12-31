import { maybePinDailyDriveFileRevision } from '../../shared/drive/driveRevisionPinning';
import { reportRowsPutBack } from '../../shared/drive/labsDriveKeepEveryRow';
import {
  LabsDriveRemoteChangedError,
  labsDriveBaselineAt,
  labsDriveRemoteMovedSinceBaseline,
} from '../../shared/drive/labsDriveWriteBaseline';
import { encoreDb, getLibraryState, newLibraryState, type LibraryStateRow, type Saves } from '../db/encoreDb';
import { inLibraryTransaction, readCopies, readCopy, readLibrary, writeLibrary } from '../db/libraryWrites';
import { clockAfter } from '../db/rowClock';
import { sameJson } from '../utils/sameJson';
import { ensureEncoreDriveLayout, forgetLibraryFile } from './bootstrapFolders';
import { DriveHttpError, driveGetFileMetadata, driveGetMedia, drivePatchJsonMedia } from './driveFetch';
import { keepSafetyCopy } from './encoreDriveUndoSnapshots';
import { isByOlderCode, isWhatOlderCodeSaw, OLDER_CODE, startsOfOlderCode, takeFromOlderCode } from './olderCode';
import {
  askAboutVideos,
  countChangedRows,
  libraryForDrive,
  mergeLibraries,
  NOTHING,
  sameLibrary,
  uniteWithFile,
  withEveryRow,
  withNames,
  type Library,
} from './repertoireLibraryMerge';
import { isShardedSyncEnabled, pullChangedShards } from './repertoireSharded';
import { parseRepertoireWire, serializeRepertoireWire } from './repertoireWire';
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

export interface RepertoireSyncOptions {
  /** False once the token is no longer the one in use. The sync then stops before it writes anything. */
  isCurrent?: () => boolean;
  /** The address of the signed-in Google account. */
  account?: string | null;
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
  /** The titles of what this device had deleted, and what stays because another device changed it. */
  kept?: string[];
}

const holds = (file: Saves, copy: Saves) => Object.entries(copy).every(([device, n]) => (file[device] ?? 0) >= n);

const newestSaves = (a: Saves, b: Saves): Saves =>
  Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((key) => [key, Math.max(a[key] ?? 0, b[key] ?? 0)]));

/**
 * Keep a version of the file. It `has` also what those versions have that it has grown from. The oldest
 * makes room, but never the one that Drive holds. Another device may have started a slow upload from the
 * newest one that is some minutes old, and an old page may still work from the last one that older code
 * wrote. So many small saves in a row do not push those two out either.
 */
async function keepCopy(state: LibraryStateRow, text: string, saves: Saves, has = saves): Promise<string> {
  const grownFrom = state.copies.filter((old) => holds(saves, old.saves));
  const copy = { id: crypto.randomUUID(), saves, has: grownFrom.reduce((all, old) => newestSaves(all, old.has), has), at: Date.now() };
  await encoreDb.driveCopies.put({ id: copy.id, text });
  const startOfUpload = state.copies.filter(({ at }) => at < copy.at - LOOK_OR_READ_MS - WRITE_MS).at(-1);
  const startOfOldPage = [...state.copies, copy].filter(({ saves: by }) => isByOlderCode(by)).at(-1);
  const onDrive = state.copies.find(({ id }) => id === state.onDrive?.copyId);
  const oldest = state.copies.find((old) => ![onDrive, startOfUpload, startOfOldPage].includes(old));
  const others = state.copies.length < COPIES ? state.copies : state.copies.filter((old) => old !== oldest);
  state.copies = [...others, copy];
  return copy.id;
}

type Copies = LibraryStateRow['copies'];

/**
 * What the versions in `shared` say together. Two of them can cross, each without the news of the other, and
 * have grown from another one of `copies`.
 */
async function readTogether(copies: Copies, shared: Copies): Promise<Library | undefined> {
  const isOldNews = (copy: Copies[number]) =>
    shared.some((other) => holds(other.has, copy.saves) && !holds(copy.has, other.saves));
  const newest = shared.filter((copy) => !isOldNews(copy)).at(-1);
  const library = await readCopy(newest?.id);
  if (!newest || !library) return undefined;
  const crossing = shared.filter((copy) => !holds(newest.has, copy.saves));
  if (crossing.length === 0) return library;
  const theirs = (await readTogether(copies, crossing))!;
  const inBoth = copies.filter((copy) => holds(newest.has, copy.saves) && crossing.some((other) => holds(other.has, copy.saves)));
  const base = (await readTogether(copies, inBoth)) ?? NOTHING;
  const both = mergeLibraries({ base, mine: library, theirs, questions: [] });
  // Where the two clash, neither value is what both sides started from. So the merge has to ask.
  return libraryForDrive(both.library, both.questions.map((question) => ({ ...question, others: [undefined] })), undefined);
}

/**
 * The newest version that a version with these `saves` has grown from. A file that older code wrote is in it
 * only when it is the last one: that older code had written an earlier one says nothing about the later.
 */
const sharedLibrary = (copies: Copies, saves: Saves) =>
  readTogether(
    copies,
    copies.filter((copy) => holds(saves, copy.saves) && (!isByOlderCode(copy.saves) || copy.saves[OLDER_CODE] === saves[OLDER_CODE])),
  );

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

const timeOf = (modifiedTime: string | undefined) => Date.parse(modifiedTime ?? '') || 0;

/**
 * Older code drops the numbers. When it has written since this device last looked, they no longer tell
 * whether the file holds what this device knew.
 */
const olderCodeWrote = ({ copies, onDrive }: LibraryStateRow, { saves }: Library) =>
  !saves || copies.length === 0 || (saves[OLDER_CODE] ?? 0) > timeOf(onDrive?.modifiedTime);

/** The version that this device and the file have both grown from, and what the file says from there. */
async function findBase(state: LibraryStateRow, mine: Library, file: Library, modifiedTime: string | undefined) {
  const { copies, onDrive } = state;
  // Settings from before the first sync give way to those on Drive.
  const held = (await readCopy(onDrive?.copyId)) ?? { ...mine, ...NOTHING };
  // This device has merged all that the file holds: an older upload landed over a newer one, or nobody has
  // written since the older code last saw it.
  const isKnown = file.saves ? holds(state.saves, file.saves) : isWhatOlderCodeSaw(file, modifiedTime, held, onDrive?.olderCodeSaw);
  if (isKnown) return { base: file, theirs: file };

  const shared = file.saves && (await sharedLibrary(copies, file.saves));
  if (olderCodeWrote(state, file)) {
    const known = { ...held, deletedSongIds: mine.deletedSongIds, deletedPerformanceIds: mine.deletedPerformanceIds };
    // Before the first sync, `held` has the rows that older code here last knew of Drive.
    const { songs, performances } = held;
    const starts = copies.length === 0 ? [{ ...NOTHING, songs, performances }] : startsOfOlderCode(await readCopies(state));
    return uniteWithFile(known, file, shared, starts);
  }
  if (shared) return { base: shared, theirs: file };
  // Three devices can cross in such a way that this one never saw what the others started from. Then it
  // cannot tell an old value from a changed one: it asks about what differs, and lets nothing go.
  return uniteWithFile({ ...held, ...NOTHING }, file);
}

/** True when the file has a row that was deleted here or by `base`. Only the kept copies tell more about it. */
function hasRowBack(base: Library, mine: Library, file: Library): boolean {
  const isBack = (table: 'songs' | 'performances', records: Record<string, string> = {}) => {
    const [known, here] = [new Set(base[table].map(({ id }) => id)), new Set(mine[table].map(({ id }) => id))];
    return file[table].some(({ id }) => (here.has(id) ? !known.has(id) : records[id] !== undefined));
  };
  return isBack('songs', mine.deletedSongIds) || isBack('performances', mine.deletedPerformanceIds);
}

/** Merge a version of the file into this device. */
async function mergeFile(state: LibraryStateRow, text: string, file: Library, modifiedTime: string | undefined) {
  const mine = await readLibrary();
  const start = await findBase(state, mine, file, modifiedTime);
  const isFirstSync = state.copies.length === 0;
  const { base, theirs } = isFirstSync ? askAboutVideos(start, mine, file) : start;
  const copies = hasRowBack(base, mine, theirs) ? await readCopies(state) : [];
  const merge = mergeLibraries({ base, mine, theirs, questions: state.questions, copies });
  const { library, putBack } = withEveryRow(merge.library, [mine, file]);
  await writeLibrary(mine, library);

  // Older code writes no `saves`. Its versions count by Drive's clock, like the saves of one more device.
  const saves = file.saves ?? { [OLDER_CODE]: timeOf(modifiedTime) };
  // Somebody else saves under this device's name: its data was copied to a new computer, or is a backup.
  if ((saves[state.device] ?? 0) > (state.saves[state.device] ?? 0)) state.device = crypto.randomUUID();
  state.saves = newestSaves(state.saves, saves);
  state.questions = merge.questions;
  state.kept = withNames(state.kept, merge.kept);
  const hasUnsent = findUnsent(state, library, file) !== undefined;
  // A file that lacks nothing of this library holds every save that this device has merged, whatever it says.
  const has = olderCodeWrote(state, file) && !hasUnsent ? state.saves : saves;
  state.onDrive = { copyId: await keepCopy(state, text, saves, has), modifiedTime };
  return { mine, library, putBack: merge.putBack + putBack, hasUnsent };
}

/**
 * Go on in another account, as a new device there. What this device knew of the file in the last account, and
 * what was deleted there, says nothing about this one.
 */
function startInAccount(seen: SeenOnDrive, account: string | null | undefined) {
  return changeState(seen, async (state) => {
    const { questions } = state;
    const nothing = { fileId: undefined, onDrive: undefined, syncedAt: undefined };
    Object.assign(state, newLibraryState(), nothing, { account: account ?? undefined, questions, edits: 1 });
    await encoreDb.repertoireExtras.update('default', {
      deletedSongIds: undefined, deletedPerformanceIds: undefined, deletedOriginalIds: undefined, deletedExerciseRunIds: undefined,
    });
    return true;
  });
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
  { isCurrent = () => true, account, answer }: RepertoireSyncOptions,
): Promise<RepertoireSyncResult> {
  let autoMerged: RepertoireSyncResult['autoMerged'];
  const stopped = { ok: false };
  // What is back waits for this moment, so that an upload that fails leaves no name out.
  const inStep = () =>
    inLibraryTransaction(async (): Promise<RepertoireSyncResult> => {
      const { kept, ...state } = await getLibraryState();
      if (kept) await encoreDb.libraryState.put(state);
      return { ok: true, autoMerged, kept };
    });

  for (let look = 1; look <= LOOKS; look += 1) {
    const { repertoireFileId: fileId } = await ensureEncoreDriveLayout(accessToken);
    const seen = await getLibraryState();
    const mayAdd = answer === 'add to this account' || (await encoreDb.songs.count()) === 0;
    const isAnother = Boolean(seen.account && account && seen.account !== account);
    if (isAnother && !mayAdd) return { ok: false, ask: 'another account' };
    const onDrive = await lookAtFile(accessToken, fileId);
    if (!isCurrent()) return stopped;

    if (!onDrive || onDrive.trashed) {
      // Another account cannot see the file, and that looks the same as a file that is gone for good. Before
      // the first sync there is nothing to ask: the songs here have not been in any account.
      const mayBeAnothers = !onDrive && seen.onDrive !== undefined && (seen.account ?? '') !== (account ?? '');
      if (mayBeAnothers && !mayAdd) return { ok: false, ask: 'another account' };
      if (isAnother || mayBeAnothers) await startInAccount(seen, account);
      await forgetLibraryFile(fileId);
      continue;
    }

    const { modifiedTime, size, etag } = onDrive;
    // An account that sees this very file has a new address, or shares the file. It is read to put that on record.
    if (isAnother || labsDriveRemoteMovedSinceBaseline(labsDriveBaselineAt(seen.onDrive?.modifiedTime), onDrive)) {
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
        await keepSafetyCopy(merge.mine);
        const localOnlyCount = countChangedRows(file.library, merge.library);
        if (localOnlyCount > 0) autoMerged = { localOnlyCount, remoteOnlyCount };
      }
      if (isShardedSyncEnabled()) await pullChangedShards(accessToken);
      // The next look comes right before the upload, so that no other save slips in between.
      if (merge.hasUnsent || (await takeFromOlderCode(true))) continue;
      return inStep();
    }

    await takeFromOlderCode(true);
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
    if (!upload) return inStep();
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
      if (isRecorded) return inStep();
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
