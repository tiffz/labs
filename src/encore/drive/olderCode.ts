import { reportRowsPutBack } from '../../shared/drive/labsDriveKeepEveryRow';
import { appendLabsCrashLogEntry } from '../../shared/utils/labsCrashLog';
import {
  encoreDb,
  getLibraryState,
  OLDER_TABLES,
  olderTablesNow,
  readOlderTables,
  type OlderCodeSaw,
  type OpenQuestion,
  type Saves,
} from '../db/encoreDb';
import { readCopies, readCopy, readLibrary, writeLibrary } from '../db/libraryWrites';
import { latest } from '../db/rowClock';
import type { EncorePerformance, EncoreSong } from '../types';
import { sameJson } from '../utils/sameJson';
import {
  mergeLibraries,
  NOTHING,
  performancesOf,
  sameLibrary,
  settingsOf,
  songsOf,
  uniteWithFile,
  withEveryRow,
  withNames,
  type Library,
  type Side,
} from './repertoireLibraryMerge';
import { parseRepertoireWire, serializeRepertoireWire } from './repertoireWire';

/*
 * The code before version 8 of the database goes on with tables of its own, in a tab that was still open or
 * after a rollback. To this code it is one more device. Its files carry no `saves`.
 *
 * Once no device runs that code any more, this file can go, with `readOlderTables`, `olderTablesNow` and
 * `OlderCodeSaw` in `encoreDb.ts`, `olderCodeWrote` and `has` in `repertoireSync.ts`, and the `guesses` of
 * `uniteWithFile`. The move to version 8 stays for as long as some browser may still hold the old tables.
 */

/** The name in `saves` for all older code together. Its number is Drive's time for the last file it wrote. */
export const OLDER_CODE = 'older code';

/** True for the saves of a file that older code wrote itself. */
export const isByOlderCode = (saves: Saves) => Object.keys(saves).join() === OLDER_CODE;

/**
 * `copies` in the order in which an old page may have started from them. It reads Drive only when it starts
 * and at "Retry sync", so most likely it knows the last file that older code wrote. If not, the oldest is safe.
 * A device that has never read a file by older code cannot tell what such a page knows: it has no start.
 */
export function startsOfOlderCode(copies: readonly Library[]): Library[] {
  const last = copies.filter(({ saves = {} }) => isByOlderCode(saves)).at(-1);
  return last ? [last, ...copies] : [];
}

/**
 * True when nobody has written the file since older code last read or sent it. That code asked for the time
 * of the file only afterwards, so the time can be that of a save which it never saw. Such a save shows by a
 * clock, a delete record or a setting that older code did not know.
 */
export function isWhatOlderCodeSaw(
  file: Library,
  modifiedTime: string | undefined,
  known: Library,
  saw: OlderCodeSaw | undefined,
): boolean {
  if (!saw?.modifiedTime || saw.modifiedTime !== modifiedTime) return false;
  const hasNoNews = (table: 'songs' | 'performances', records: 'deletedSongIds' | 'deletedPerformanceIds') => {
    const clocks = new Map(known[table].map((row) => [row.id, row.updatedAt]));
    return (
      file[table].every((row) => latest(row.updatedAt) <= (clocks.get(row.id) ?? saw.newestClock)) &&
      Object.keys(file[records] ?? {}).every((id) => known[records]?.[id] !== undefined)
    );
  };
  const settingsWaited = known.exportedAt !== '';
  return (
    file.exportedAt <= latest(saw.newestClock, saw.sentAt) &&
    hasNoNews('songs', 'deletedSongIds') &&
    hasNoNews('performances', 'deletedPerformanceIds') &&
    (settingsWaited || sameJson(settingsOf(file), settingsOf(known)))
  );
}

type Kind = OpenQuestion['kind'];

const clockIn = <T extends EncoreSong | EncorePerformance>({ rows, deleted }: Side<T>, id: string) =>
  latest(rows.get(id)?.updatedAt ?? deleted[id]);

/** The rows and delete records of older code as they were at the last look, but for those that are `news`. */
function sinceLastLook(was: Library, now: Library, isNews: (kind: Kind, id: string, clock: string) => boolean) {
  const pick = <T extends EncoreSong | EncorePerformance>(kind: Kind, before: Side<T>, after: Side<T>) => {
    const ids = new Set([before, after].flatMap(({ rows, deleted }) => [...rows.keys(), ...Object.keys(deleted)]));
    const sides = [...ids].map((id) => ({ id, side: isNews(kind, id, clockIn(after, id)) ? after : before }));
    return {
      rows: sides.flatMap(({ id, side }) => side.rows.get(id) ?? []),
      deleted: Object.fromEntries(sides.flatMap(({ id, side }) => (side.deleted[id] ? [[id, side.deleted[id]]] : []))),
    };
  };
  const songs = pick('song', songsOf(was), songsOf(now));
  const performances = pick('performance', performancesOf(was), performancesOf(now));
  return {
    songs: songs.rows,
    performances: performances.rows,
    deletedSongIds: songs.deleted,
    deletedPerformanceIds: performances.deleted,
  };
}

/** `library` with the rows of `more` that it lacks. */
const withRowsOf = (library: Library, more: Library): Library => {
  const lacking = <T extends { id: string }>(rows: T[], others: T[]) => {
    const ids = new Set(rows.map(({ id }) => id));
    return [...rows, ...others.filter(({ id }) => !ids.has(id))];
  };
  return {
    ...library,
    songs: lacking(library.songs, more.songs),
    performances: lacking(library.performances, more.performances),
  };
};

/**
 * Merge in what older code has saved here since the last look. Every start looks, and every sync once this
 * device is in step with Drive. So nothing that an old tab has sent counts as new later on.
 *
 * What older code calls not sent is news. What it calls sent may never have reached Drive: after a save that
 * Drive refused, "Retry sync" could forget what waited. If it is later than what Drive has, it is news too.
 * If Drive has something later, the old tab has either typed it or read it from Drive. Nobody can tell, so
 * it stays here with a question, and Drive keeps its own.
 *
 * Returns true when the library has changed.
 */
function lookAtOlderCode(isInStep: boolean): Promise<{ isChange: boolean; putBack: number }> {
  return encoreDb.transaction('rw', encoreDb.tables, async (tx) => {
    const state = await getLibraryState();
    const olderTables = await olderTablesNow(tx);
    if (olderTables === state.olderTables) return { isChange: false, putBack: 0 };

    const { library, settings, isUnsent } = await readOlderTables(tx);
    // Settings count by the clock that older code gave them, not by that of this look.
    const now = { ...parseRepertoireWire(serializeRepertoireWire(library)), exportedAt: settings?.updatedAt ?? '' };
    const copies = await readCopies(state);
    const was = (await readCopy(OLDER_TABLES)) ?? NOTHING;
    const mine = await readLibrary();
    const held = state.onDrive?.copyId ? ((await readCopy(state.onDrive.copyId)) ?? mine) : mine;
    const { deletedSongIds, deletedPerformanceIds, deletedOriginalIds, deletedExerciseRunIds } = mine;
    // What Drive lacks is as it is here.
    const known = { ...withRowsOf(held, mine), deletedSongIds, deletedPerformanceIds, deletedOriginalIds, deletedExerciseRunIds };

    const starts = startsOfOlderCode(copies);
    const onDrive = { song: songsOf(known), performance: performancesOf(known) };
    const isLaterThanDrive = (kind: Kind, id: string, clock: string) =>
      clock > (kind === 'song' ? clockIn(onDrive.song, id) : clockIn(onDrive.performance, id));
    const areSettingsNews =
      isUnsent('extras', 'default', settings?.updatedAt) ||
      (isInStep && !copies.some((copy) => sameJson(settingsOf(copy), settingsOf(now))));
    const news = {
      ...(areSettingsNews ? now : was),
      ...sinceLastLook(was, now, (kind, id, clock) => isUnsent(kind, id, clock) || (isInStep && isLaterThanDrive(kind, id, clock))),
      deletedOriginalIds: now.deletedOriginalIds,
      deletedExerciseRunIds: now.deletedExerciseRunIds,
    };
    // An original has no clock here, so a record counts once: when it is new.
    const newOriginals = Object.entries(now.deletedOriginalIds ?? {}).filter(([id]) => !was.deletedOriginalIds?.[id]);
    const file = { ...news, deletedOriginalIds: Object.fromEntries(newOriginals) };
    const { base, theirs } = uniteWithFile(known, file, was, starts);
    const sure = mergeLibraries({ base, mine, theirs, questions: state.questions, copies });

    const rowsIn = ({ songs, performances }: Library) => [...songs, ...performances];
    const nameOf = ({ id, updatedAt }: EncoreSong | EncorePerformance) => `${id} ${updatedAt}`;
    const seen = new Set([news, known, ...copies].flatMap(rowsIn).map(nameOf));
    const here = new Set(rowsIn(sure.library).map(({ id }) => id));
    const maybe = new Set(isInStep ? rowsIn(now).flatMap((row) => (here.has(row.id) && !seen.has(nameOf(row)) ? row.id : [])) : []);
    const more = { ...sure.library, ...sinceLastLook(was, now, (_kind, id) => maybe.has(id)) };
    const isSure = ({ id }: EncoreSong | EncorePerformance) => !maybe.has(id);
    const merge = mergeLibraries({
      base: { ...sure.library, songs: sure.library.songs.filter(isSure), performances: sure.library.performances.filter(isSure) },
      mine: uniteWithFile(sure.library, more, was, starts).theirs,
      theirs: sure.library,
      questions: sure.questions,
    });

    const { library: whole, putBack } = withEveryRow(merge.library, [mine, theirs]);
    const isChange = !sameLibrary(mine, whole);
    await writeLibrary(mine, whole);
    await encoreDb.driveCopies.put({ id: OLDER_TABLES, text: serializeRepertoireWire(isInStep ? now : news) });
    await encoreDb.libraryState.put({
      ...state,
      olderTables: isInStep ? olderTables : state.olderTables,
      questions: merge.questions,
      kept: withNames(state.kept, sure.kept),
      edits: state.edits + (isChange ? 1 : 0),
    });
    return { isChange, putBack };
  });
}

/** A fault in the tables of older code must not keep the library shut, nor stop a sync: the next one looks again. */
export const takeFromOlderCode = (isInStep = false): Promise<boolean> =>
  lookAtOlderCode(isInStep).then(
    ({ isChange, putBack }) => {
      reportRowsPutBack('encore', putBack);
      return isChange;
    },
    () => {
      appendLabsCrashLogEntry({
        appId: 'encore',
        route: '/encore/',
        message: 'Encore could not read what older code saved.',
        source: 'window-error',
      });
      return false;
    },
  );

// Every start looks, before anything else reads the library.
encoreDb.on('ready', () => takeFromOlderCode(), true);
