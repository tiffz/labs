import { appendLabsCrashLogEntry } from '../../shared/utils/labsCrashLog';
import { encoreDb, getLibraryState, OLDER_TABLES, olderTablesNow, readOlderTables, type OlderCodeSaw } from '../db/encoreDb';
import { readCopies, readCopy, readLibrary, writeLibrary } from '../db/libraryWrites';
import { latest } from '../db/rowClock';
import { sameJson } from '../utils/sameJson';
import { mergeLibraries, sameLibrary, settingsOf, type Library } from './repertoireLibraryMerge';
import { parseRepertoireWire, serializeRepertoireWire } from './repertoireWire';

/*
 * The code before version 8 of the database goes on with tables of its own, in a tab that was still open or
 * after a rollback. To this code it is one more device. Its files carry no `saves`.
 *
 * Once no device runs that code any more, this file can go, with `readOlderTables`, `olderTablesNow` and
 * `OlderCodeSaw` in `encoreDb.ts`, and `OLDER_CODE`, `olderCodeWrote` and `has` in `repertoireSync.ts`. The
 * move to version 8 stays for as long as some browser may still hold the old tables.
 */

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

/**
 * Merge in what older code has saved since the last look and has not sent. Nothing else reads its tables.
 * What it has sent or read is on Drive, and comes from there.
 */
function takeFromOlderCode(): Promise<void> {
  return encoreDb.transaction('rw', encoreDb.tables, async (tx) => {
    const state = await getLibraryState();
    const olderTables = await olderTablesNow(tx);
    if (olderTables === state.olderTables) return;

    const { library, settings, isUnsent } = await readOlderTables(tx);
    const text = serializeRepertoireWire(library);
    const [was, now, mine] = [await readCopy(OLDER_TABLES), parseRepertoireWire(text), await readLibrary()];
    const unsentIds = (kind: 'song' | 'performance', rows: readonly { id: string; updatedAt: string }[], records = {}) =>
      new Set(
        [...rows.map((row) => [row.id, row.updatedAt]), ...Object.entries<string>(records)].flatMap(([id, clock]) =>
          isUnsent(kind, id!, clock) ? id! : [],
        ),
      );
    const songIds = unsentIds('song', now.songs, now.deletedSongIds);
    const performanceIds = unsentIds('performance', now.performances, now.deletedPerformanceIds);

    /** This library, but what older code has not sent is as in `version`, one of its own. */
    const withUnsent = (version: Partial<Library>): Library => {
      const rows = <T extends { id: string }>(own: T[], older: T[] = [], ids: Set<string>) => [
        ...own.filter(({ id }) => !ids.has(id)),
        ...older.filter(({ id }) => ids.has(id)),
      ];
      const records = (own = {}, older = {}, isMeant: (id: string) => boolean) => ({
        ...own,
        ...Object.fromEntries(Object.entries<string>(older).filter(([id]) => isMeant(id))),
      });
      return {
        ...mine,
        ...(isUnsent('extras', 'default', settings?.updatedAt) && settingsOf({ ...mine, ...version })),
        songs: rows(mine.songs, version.songs, songIds),
        performances: rows(mine.performances, version.performances, performanceIds),
        deletedSongIds: records(mine.deletedSongIds, version.deletedSongIds, (id) => songIds.has(id)),
        deletedPerformanceIds: records(mine.deletedPerformanceIds, version.deletedPerformanceIds, (id) => performanceIds.has(id)),
        // An original has no clock here, so a record counts once: when it is new.
        deletedOriginalIds: records(mine.deletedOriginalIds, version.deletedOriginalIds, (id) => !was?.deletedOriginalIds?.[id]),
        deletedExerciseRunIds: [...(mine.deletedExerciseRunIds ?? []), ...(version.deletedExerciseRunIds ?? [])],
      };
    };
    const { library: merged, questions } = mergeLibraries({
      base: withUnsent(was ?? {}),
      mine,
      theirs: withUnsent(now),
      questions: state.questions,
      copies: await readCopies(state),
    });
    await writeLibrary(mine, merged);
    await encoreDb.driveCopies.put({ id: OLDER_TABLES, text });
    const edits = state.edits + (sameLibrary(mine, merged) ? 0 : 1);
    await encoreDb.libraryState.put({ ...state, olderTables, questions, edits });
  });
}

// Every start looks, before anything else reads the library. A fault here must not keep the library shut:
// the next start looks again.
const report = () =>
  appendLabsCrashLogEntry({
    appId: 'encore',
    route: '/encore/',
    message: 'Encore could not read what older code saved.',
    source: 'window-error',
  });
encoreDb.on('ready', () => takeFromOlderCode().catch(report), true);
