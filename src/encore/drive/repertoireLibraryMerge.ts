import { keepEveryRow } from '../../shared/drive/labsDriveKeepEveryRow';
import type { OpenQuestion } from '../db/encoreDb';
import { clockAfter, latest } from '../db/rowClock';
import type { EncorePerformance, EncoreSong, RepertoireWirePayload } from '../types';
import { sameJson } from '../utils/sameJson';
import { askableName, changedByPerson, mergeRow } from './askable';
import { mergeThreeWay, pathIn, replaceAt, valueAt } from './mergeThreeWay';
import { askAbout, askWithoutDrive, settle, withDriveValues } from './openQuestions';

/** A version of the whole library: a file from Drive, or what this device holds, in the file's shape. */
export type Library = RepertoireWirePayload;

type Kind = OpenQuestion['kind'];
type Row = EncoreSong | EncorePerformance;
type DeleteRecords = Record<string, string>;

/** The rows of one kind in one version of the library, and when it says that others were deleted. */
interface Side<T extends Row> {
  rows: Map<string, T>;
  deleted: DeleteRecords;
}

const byId = <T extends Row>(rows: readonly T[]) => new Map(rows.map((row) => [row.id, row]));
const songsOf = (library: Library): Side<EncoreSong> => ({
  rows: byId(library.songs),
  deleted: library.deletedSongIds ?? {},
});
const performancesOf = (library: Library): Side<EncorePerformance> => ({
  rows: byId(library.performances),
  deleted: library.deletedPerformanceIds ?? {},
});

/** The versions of one row in `copies`, which are the versions of the library that this device kept, oldest first. */
export const versionsOf = <T extends Row>(copies: readonly Library[], kind: Kind, id: string): T[] =>
  copies.flatMap((library) => (kind === 'song' ? library.songs : library.performances) as readonly Row[]).filter((row) => row.id === id) as T[];

/** The device that wrote a version of the file, if it alone has saved since the version `before`. */
function writerOf({ saves = {} }: Library, before: Library | undefined): string | undefined {
  const writers = Object.keys(saves).filter((device) => (saves[device] ?? 0) > (before?.saves?.[device] ?? 0));
  return writers.length === 1 ? writers[0] : undefined;
}

/** The performances of a song in the newest of `copies` that has the song. */
export const performancesWith = (copies: readonly Library[], songId: string): EncorePerformance[] =>
  copies.filter(({ songs }) => songs.some(({ id }) => id === songId)).at(-1)?.performances.filter((row) => row.songId === songId) ?? [];

/** What to call a row in a message. A performance goes by the title of its song. */
export const titleOf = (row: Row, song: EncoreSong | undefined): string =>
  ('title' in row ? row : song)?.title.trim() || 'a performance';

const sameContent = (a: Row, b: Row) => sameJson({ ...a, updatedAt: '' }, { ...b, updatedAt: '' });

const NOT_SETTINGS = new Set<string>([
  'version', 'exportedAt', 'saves', 'songs', 'performances',
  'deletedSongIds', 'deletedPerformanceIds', 'deletedOriginalIds', 'deletedExerciseRunIds',
] satisfies (keyof Library)[]);

/** Everything that is not a row, a delete record, or about the file itself. */
export const settingsOf = (library: Library): Partial<Library> =>
  Object.fromEntries(Object.entries(library).filter(([key]) => !NOT_SETTINGS.has(key)));

/** Both sides' records, less those of rows that are here. */
function mergeRecords(a: DeleteRecords = {}, b: DeleteRecords = {}, rows: readonly Row[] = []): DeleteRecords | undefined {
  const isHere = new Set(rows.map((row) => row.id));
  const ids = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((id) => !isHere.has(id)).sort();
  return ids.length > 0 ? Object.fromEntries(ids.map((id) => [id, latest(a[id], b[id])])) : undefined;
}

function putTogether(
  mine: Library,
  theirs: Library,
  settings: Partial<Library>,
  songs: EncoreSong[],
  performances: EncorePerformance[],
): Library {
  const runs = new Set(songs.flatMap((song) => song.practiceExerciseRuns ?? []).map((run) => run.id));
  const cleared = [...new Set([...(mine.deletedExerciseRunIds ?? []), ...(theirs.deletedExerciseRunIds ?? [])])];
  return {
    ...settings,
    version: 1,
    exportedAt: theirs.exportedAt,
    songs,
    performances,
    deletedSongIds: mergeRecords(mine.deletedSongIds, theirs.deletedSongIds, songs),
    deletedPerformanceIds: mergeRecords(mine.deletedPerformanceIds, theirs.deletedPerformanceIds, performances),
    deletedOriginalIds: mergeRecords(mine.deletedOriginalIds, theirs.deletedOriginalIds),
    deletedExerciseRunIds: cleared.filter((id) => !runs.has(id)).sort(),
  };
}

const withoutRuns = (song: EncoreSong, cleared: ReadonlySet<string>): EncoreSong =>
  song.practiceExerciseRuns?.some(({ id }) => cleared.has(id))
    ? { ...song, practiceExerciseRuns: song.practiceExerciseRuns.filter(({ id }) => !cleared.has(id)) }
    : song;

/**
 * What the file on Drive should hold, when it does not tell whether it has all of `known`, which is what
 * this device last knew of it: at the first sync, or after older code has written it.
 *
 * The newer copy of a row stands whole, and gets the exercises, answers and videos that only the older one
 * has. With `shared`, a version that both have grown from, it gets every change that only the older one has.
 * A delete record counts for a row that its own side lacks, unless the row is newer.
 */
export function uniteWithFile(known: Library, file: Library, shared?: Library): Library {
  const unite = <T extends Row>(kind: Kind, was: Side<T> | undefined, mine: Side<T>, theirs: Side<T>, both: (newer: T, older: T) => T) =>
    [...new Set([...mine.rows.keys(), ...theirs.rows.keys()])].flatMap((id): T | [] => {
      const [m, t, before] = [mine.rows.get(id), theirs.rows.get(id), was?.rows.get(id)];
      if (m && t) {
        const [newer, older]: [T, T] = latest(m.updatedAt) > latest(t.updatedAt) ? [m, t] : [t, m];
        return before ? mergeRow(kind, before, newer, older, { stands: 'mine' }).merged : both(newer, older);
      }
      const [row, here, there]: [T, Side<T>, Side<T>] = m ? [m, mine, theirs] : [t!, theirs, mine];
      // Older code kept its own record of a row that it had put back.
      const deletedAt = here.deleted[id] === undefined ? there.deleted[id] : undefined;
      return deletedAt !== undefined && deletedAt >= latest(row.updatedAt) ? [] : row;
    });
  const clearedHere = new Set(known.deletedExerciseRunIds);
  const cleared = new Set([...clearedHere, ...(file.deletedExerciseRunIds ?? [])]);
  const all = <T>(first: T[] | undefined, second: T[] | undefined) =>
    mergeThreeWay(undefined, first, second, { stands: 'mine' }).merged;
  const knownSongs = songsOf(known);
  // The song in which this device cleared an exercise may not be in `known`, because it was never sent.
  const songs = file.songs.map((song) => (knownSongs.rows.has(song.id) ? song : withoutRuns(song, clearedHere)));

  return putTogether(
    known,
    file,
    mergeThreeWay(undefined, settingsOf(known), settingsOf(file), {
      stands: latest(known.exportedAt) > latest(file.exportedAt) ? 'mine' : 'theirs',
    }).merged,
    unite('song', shared && songsOf(shared), knownSongs, songsOf({ ...file, songs }), (newer, older) => ({
      ...newer,
      practiceExerciseRuns: all(newer.practiceExerciseRuns, withoutRuns(older, cleared).practiceExerciseRuns),
    })),
    unite('performance', shared && performancesOf(shared), performancesOf(known), performancesOf(file), (newer, older) => ({
      ...newer,
      videos: all(newer.videos, older.videos),
    })),
  );
}

/** A clock for a merged row. Older code keeps the copy with the newest one, so a new mix needs a later one. */
function clockOf(row: Row, mine: Row | undefined, theirs: Row | undefined, deletedAt: string): string {
  if (theirs && sameContent(row, theirs) && latest(theirs.updatedAt) > deletedAt) return theirs.updatedAt;
  if (mine && sameContent(row, mine) && latest(mine.updatedAt) > latest(theirs?.updatedAt, deletedAt)) return mine.updatedAt;
  return clockAfter(latest(mine?.updatedAt, theirs?.updatedAt, deletedAt));
}

export interface LibraryMerge {
  /** What this device holds from now on. */
  library: Library;
  questions: OpenQuestion[];
  /** What this device had deleted, and what stays because another device changed it: the titles. */
  kept: string[];
  /** Rows and exercises that were gone on one side though nobody had deleted them. */
  putBack: number;
}

/**
 * Merge the file on Drive into this device's library. `base` is a version that both hold, so whatever
 * differs from it is a change. A field that both changed keeps this device's value here, and becomes a
 * question: until somebody answers it, Drive keeps its own.
 */
export function mergeLibraries(input: {
  base: Library;
  mine: Library;
  theirs: Library;
  questions: readonly OpenQuestion[];
  /** The versions that this device kept, oldest first. They still have a row that was deleted by `base`. */
  copies?: readonly Library[];
}): LibraryMerge {
  const { base, mine, theirs, copies = [] } = input;
  const questions: OpenQuestion[] = [];
  const cameBack: Row[] = [];
  let putBack = 0;

  function mergeBoth<T extends Row>(kind: Kind, was: T | undefined, here: T, there: T, onRow: OpenQuestion[], deletedAt: string): T {
    // The video or link that a question is about may be gone on Drive. This device changed it, so it stays.
    const open = onRow.flatMap((question) =>
      pathIn(here, there, question.path) ? question : askWithoutDrive(question, valueAt(was, question.path)),
    );
    const sent = withDriveValues(here, open);
    // On a tie, this device's: older code sometimes changed a row without a new clock.
    const laterSide = latest(here.updatedAt) >= latest(there.updatedAt) ? 'mine' : 'theirs';
    const { merged, clashes } = mergeRow(kind, was, sent, there, {
      stands: (path) => (askableName(kind, path) ? 'theirs' : laterSide),
    });
    const asked = askAbout(
      { kind, rowId: here.id },
      open.map((question) => {
        const path = pathIn(here, merged, question.path) ?? question.path;
        return { ...question, path, others: [valueAt(merged, path), ...question.others.slice(1)] };
      }),
      clashes,
      (clash, [, ...waiting]) => [clash.theirs, clash.mine, ...waiting],
    );
    const withOwnValues = asked.reduce((row, { path }, i) => {
      const own = open[i] ? valueAt(here, open[i].path) : clashes.find((clash) => sameJson(clash.path, path))?.mine;
      return replaceAt(row, path, own);
    }, merged);
    const settled = settle(withOwnValues, asked);
    questions.push(...settled.questions);
    const updatedAt = clockOf(withDriveValues(settled.row, settled.questions), sent, there, deletedAt);
    return { ...settled.row, updatedAt };
  }

  /**
   * The versions that both rows can have grown from, when somebody had deleted the row by `base`. Either may
   * have missed a later one, so only the oldest is sure. Every change gives a row a later clock.
   */
  const startsOf = <T extends Row>(kind: Kind, here: T, there: T, from = copies): T[] =>
    versionsOf<T>(from, kind, here.id).filter(({ updatedAt }) =>
      [here, there].every((row) => latest(updatedAt) <= latest(row.updatedAt)),
    );

  /** The start of a row that both sides have. Where the versions differ, none is sure, and the merge asks. */
  const startOfBoth = <T extends Row>(kind: Kind, here: T, there: T): T | undefined =>
    startsOf(kind, here, there).reduce<T | undefined>((start, version) => {
      if (!start) return version;
      const { clashes } = mergeRow(kind, undefined, start, version, { stands: 'mine' });
      return clashes.reduce((row, { path }) => replaceAt(row, path, undefined), start);
    }, undefined);

  // Whoever wrote `theirs` has seen what it wrote before.
  const writer = writerOf(theirs, copies.at(-1));
  const byWriter = copies.filter((copy, i) => writer && writerOf(copy, copies[i - 1]) === writer);

  /**
   * A row that this device had deleted, and that stays. What only this device knew of it comes back too, but
   * not over what the other one put there.
   */
  function bringBack<T extends Row>(kind: Kind, before: T | undefined, there: T, deletedAt: string): T {
    const last = versionsOf<T>(copies, kind, there.id).at(-1);
    if (!last || changedByPerson(kind, last, there)) cameBack.push(there);
    const start = last && (before ?? startsOf(kind, last, there, byWriter).at(-1) ?? startsOf(kind, last, there)[0]);
    const row = last ? mergeRow(kind, start, last, there, { stands: 'theirs' }).merged : there;
    return { ...row, updatedAt: clockOf(row, undefined, there, deletedAt) };
  }

  function mergeRows<T extends Row>(kind: Kind, was: Side<T>, here: Side<T>, there: Side<T>, isNeeded: (id: string) => boolean): T[] {
    const ids = new Set([...here.rows.keys(), ...there.rows.keys(), ...was.rows.keys()]);
    return [...ids].flatMap((id): T[] => {
      const before = was.rows.get(id);
      // Gone without a delete record: a fault lost the row, nobody deleted it.
      const rowIn = (side: Side<T>) => {
        const row = side.rows.get(id);
        if (row || !before || side.deleted[id] !== undefined) return row;
        putBack += 1;
        return before;
      };
      const [m, t] = [rowIn(here), rowIn(there)];
      const onRow = input.questions.filter((question) => question.kind === kind && question.rowId === id);
      const deletedAt = latest(here.deleted[id], there.deleted[id]);
      if (m && t) return [mergeBoth(kind, before ?? startOfBoth(kind, m, t), m, t, onRow, deletedAt)];
      const row = m ?? t;
      if (!row) return [];
      const wasDeleted = (m ? there : here).deleted[id] !== undefined;
      if (wasDeleted && before && !isNeeded(id) && !changedByPerson(kind, before, row)) return [];
      if (wasDeleted && t) return [bringBack(kind, before, t, deletedAt)];
      const settled = settle(row, onRow.flatMap((question) => askWithoutDrive(question, valueAt(before, question.path))));
      questions.push(...settled.questions);
      return [{ ...settled.row, updatedAt: clockOf(settled.row, m, t, deletedAt) }];
    });
  }

  /** The same for an exercise: without a record that somebody cleared it, it was lost. */
  function songsWithLostRuns(library: Library): Side<EncoreSong> {
    const cleared = new Set(library.deletedExerciseRunIds);
    const before = songsOf(base).rows;
    const songs = library.songs.map((song) => {
      const runs = song.practiceExerciseRuns ?? [];
      const lost = (before.get(song.id)?.practiceExerciseRuns ?? []).filter(
        ({ id }) => !cleared.has(id) && !runs.some((run) => run.id === id),
      );
      putBack += lost.length;
      return lost.length > 0 ? { ...song, practiceExerciseRuns: [...runs, ...lost] } : song;
    });
    return songsOf({ ...library, songs });
  }

  const [hereShows, thereShows] = [performancesOf(mine), performancesOf(theirs)];
  const [hereSongs, thereSongs] = [songsWithLostRuns(mine), songsWithLostRuns(theirs)];
  const performances = mergeRows('performance', performancesOf(base), hereShows, thereShows, () => false);
  // A performance that stays keeps its song.
  const played = new Set(performances.filter((row) => row.subjectKind !== 'original').map((row) => row.songId));
  const songs = mergeRows('song', songsOf(base), hereSongs, thereSongs, (id) => played.has(id));

  // A song that stays although one side deleted it gets back the performances that went with it, but not one
  // that the other side deleted by itself. That one has a delete record there that is new to this device.
  const songById = byId(songs);
  const showIds = new Set(performances.map((row) => row.id));
  const hadHere = songs
    .filter(({ id }) => !hereSongs.rows.has(id))
    .flatMap(({ id }) => performancesWith(copies, id))
    .filter(({ id }) => [base, ...copies].some((known) => known.deletedPerformanceIds?.[id] === thereShows.deleted[id]));
  for (const [goneSongs, goneShows, rows] of [
    [thereSongs, thereShows, hereShows.rows.values()],
    [hereSongs, hereShows, thereShows.rows.values()],
    [hereSongs, hereShows, hadHere],
  ] as const) {
    for (const row of rows) {
      const songDeletedAt = goneSongs.rows.has(row.songId) ? undefined : goneSongs.deleted[row.songId];
      if (!songById.has(row.songId) || showIds.has(row.id) || songDeletedAt === undefined) continue;
      const deletedAt = goneShows.deleted[row.id] ?? '';
      if (deletedAt < songDeletedAt) continue;
      showIds.add(row.id);
      performances.push({ ...row, updatedAt: clockAfter(latest(row.updatedAt, deletedAt)) });
    }
  }

  const settings = mergeThreeWay(settingsOf(base), settingsOf(mine), settingsOf(theirs), { stands: 'mine' }).merged;
  const kept = cameBack.map((row) => titleOf(row, songById.get('songId' in row ? row.songId : row.id)));
  return { library: putTogether(mine, theirs, settings, songs, performances), questions, kept: [...new Set(kept)], putBack };
}

/** The last check on a merge. `sides` are what it was made from. */
export function withEveryRow(merged: Library, sides: readonly Library[]): { library: Library; putBack: number } {
  const wasDeleted = (key: 'deletedSongIds' | 'deletedPerformanceIds') => (row: Row) =>
    sides.some((side) => side[key]?.[row.id] !== undefined);
  const songs = keepEveryRow(merged.songs, sides.flatMap((side) => side.songs), wasDeleted('deletedSongIds'));
  const performances = keepEveryRow(merged.performances, sides.flatMap((side) => side.performances), wasDeleted('deletedPerformanceIds'));
  return {
    library: { ...merged, songs: songs.rows, performances: performances.rows },
    putBack: songs.putBack + performances.putBack,
  };
}

/**
 * What Drive should hold now: this device's library, with Drive's value for each open question. A row
 * that says the same as in `held`, what Drive holds, keeps Drive's clock. Then a new clock alone is no change.
 */
export function libraryForDrive(library: Library, questions: readonly OpenQuestion[], held: Library | undefined): Library {
  const forDrive = <T extends Row>(kind: Kind, rows: T[], onDrive: T[] = []): T[] => {
    const before = byId(onDrive);
    return rows.map((row) => {
      const next = withDriveValues(row, questions.filter((question) => question.kind === kind && question.rowId === row.id));
      const old = before.get(row.id);
      return old && sameContent(next, old) ? old : next;
    });
  };
  return {
    ...library,
    songs: forDrive('song', library.songs, held?.songs),
    performances: forDrive('performance', library.performances, held?.performances),
  };
}

/** The rows that one version has and the other lacks or holds differently, and those that it lacks. */
export function countChangedRows(before: Library, after: Library): number {
  const changed = <T extends Row>(old: Map<string, T>, now: Map<string, T>) =>
    [...now].filter(([id, row]) => old.get(id) !== row && !sameJson(old.get(id), row)).length +
    [...old.keys()].filter((id) => !now.has(id)).length;
  return changed(byId(before.songs), byId(after.songs)) + changed(byId(before.performances), byId(after.performances));
}

/** True when two versions say the same, whatever the order of their rows. */
export function sameLibrary(a: Library, b: Library): boolean {
  const about = (library: Library) => ({
    ...settingsOf(library),
    records: [library.deletedSongIds, library.deletedPerformanceIds, library.deletedOriginalIds],
    cleared: [...(library.deletedExerciseRunIds ?? [])].sort(),
  });
  return countChangedRows(a, b) === 0 && sameJson(about(a), about(b));
}
