import { keepEveryRow } from '../../shared/drive/labsDriveKeepEveryRow';
import type { OpenQuestion } from '../db/encoreDb';
import { clockAfter, latest } from '../db/rowClock';
import type { EncorePerformance, EncoreSong, RepertoireWirePayload } from '../types';
import { sameJson } from '../utils/sameJson';
import { askableName, changedByPerson, mergeRow } from './askable';
import { mergeThreeWay, pathIn, replaceAt, valueAt, type Clash } from './mergeThreeWay';
import { askAbout, askWithoutDrive, settle, withDriveValues } from './openQuestions';

/** A version of the whole library: a file from Drive, or what this device holds, in the file's shape. */
export type Library = RepertoireWirePayload;

export const NOTHING: Library = {
  version: 1, exportedAt: '', songs: [], performances: [], deletedSongIds: undefined, deletedPerformanceIds: undefined,
};

type Kind = OpenQuestion['kind'];
type Row = EncoreSong | EncorePerformance;
type DeleteRecords = Record<string, string>;

/** The rows of one kind in one version of the library, and when it says that others were deleted. */
export interface Side<T extends Row> {
  rows: Map<string, T>;
  deleted: DeleteRecords;
}

const byId = <T extends Row>(rows: readonly T[]) => new Map(rows.map((row) => [row.id, row]));
export const songsOf = (library: Library): Side<EncoreSong> => ({
  rows: byId(library.songs),
  deleted: library.deletedSongIds ?? {},
});
export const performancesOf = (library: Library): Side<EncorePerformance> => ({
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

/** An exercise has a clock of its own. So a song can be the earlier version, and still have later answers. */
const hasLaterAnswers = (song: EncoreSong, other: EncoreSong | undefined): boolean =>
  (song.practiceExerciseRuns ?? []).some((run) =>
    other?.practiceExerciseRuns?.some(({ id, updatedAt }) => id === run.id && latest(run.updatedAt) > latest(updatedAt)),
  );

/** The row without a value where two versions of it clash. The merge then asks. */
const unsureOf = <T extends Row>(row: T, clashes: readonly Clash[]): T =>
  clashes.reduce((next, { path }) => replaceAt(next, path, undefined), row);

/**
 * What a file says that older code has written, seen from `known`, which is what this device last knew of
 * Drive. Such a file has whole rows, and does not tell which version it has grown from. The tables that older
 * code keeps on this device are such a file too.
 *
 * A row gets what each side has changed since `start`, a version that both have grown from. Without one it is
 * the first of `guesses` that is older than both sides: the versions that this device kept, the likeliest
 * first. Then the row also keeps each exercise, answer and video that this device knows of. Without any start
 * every field that differs counts as changed on both sides.
 *
 * Where both sides changed the same thing, `base` has no value for it. So the merge asks.
 */
export function uniteWithFile(
  known: Library,
  file: Library,
  start?: Library,
  guesses: readonly Library[] = [],
): { base: Library; theirs: Library } {
  const unsure = new Map<Row, Row>();
  const clearedHere = new Set(known.deletedExerciseRunIds);
  const clearedThere = file.deletedExerciseRunIds ?? [];
  // A record that this device has read before is no news: the exercise is back here since.
  const clearedSince = new Set(clearedThere.filter((id) => !guesses.some((old) => old.deletedExerciseRunIds?.includes(id))));
  const all = <T>(first: T[] | undefined, second: T[] | undefined) =>
    mergeThreeWay(undefined, first, second, { stands: 'mine' }).merged;
  const [songsHere, songsThere] = [songsOf(known), songsOf(file)];
  // The song in which this device cleared an exercise may not be in `known`, because it was never sent.
  for (const [id, song] of songsThere.rows) if (!songsHere.rows.has(id)) songsThere.rows.set(id, withoutRuns(song, clearedHere));
  const withLaterAnswers = new Set(file.songs.filter((song) => hasLaterAnswers(song, songsHere.rows.get(song.id))).map(({ id }) => id));

  function unite<T extends Row>(
    kind: Kind,
    sideOf: (library: Library) => Side<T>,
    [here, there]: [Side<T>, Side<T>],
    less: (row: T, cleared: ReadonlySet<string>) => T,
    withAll: (row: T, other: T) => T,
    isBackWithSong: (row: T, deletedAt: string, songs: Side<EncoreSong>) => boolean,
  ): T[] {
    const sureRows = start && sideOf(start).rows;
    const guessedRows = guesses.map((library) => sideOf(library).rows);
    return [...new Set([...here.rows.keys(), ...there.rows.keys()])].flatMap((id): T | [] => {
      const [m, t, sure] = [here.rows.get(id), there.rows.get(id), sureRows?.get(id)];
      // Every change gives a row a later clock, so neither side has grown from a version that is later.
      const isOlder = (row: T) => [m, t].every((side) => !side || latest(row.updatedAt) <= latest(side.updatedAt));
      const from = sure ?? guessedRows.flatMap((rows) => rows.get(id) ?? []).find(isOlder);

      if (m && t) {
        // This device has read this very row before, so it is no news.
        if (!sure && guessedRows.some((rows) => sameJson(rows.get(id), t))) return m;
        const isLaterThere = latest(t.updatedAt) > latest(m.updatedAt);
        const isLaterHere = latest(m.updatedAt) > latest(t.updatedAt);
        // Without a sure start the later row tells which exercises were cleared, for an undo makes a row later too.
        // At the same clock it is the file's: a clear and its undo can both have left the clock as it was.
        const mine = sure || isLaterHere ? m : less(m, clearedSince);
        const theirs = !sure && isLaterHere ? less(t, clearedHere) : t;
        // An old page has saved a row over a later one that this device knows from older code. The later one
        // stands, as it does there: a question about every field would nearly always be about an old value.
        const isPutBack = !from && !isLaterThere && guessedRows.some((rows) => rows.has(id));
        if (isPutBack && !withLaterAnswers.has(id)) return withAll(m, theirs);
        // Later, and as it was at the start: somebody took a change back, or saved it again without one. Nobody
        // can tell, so every field counts as changed.
        const isAsAtStart = from !== undefined && !sure && isLaterThere && sameContent(t, from);
        const { merged, clashes } = mergeRow(kind, isAsAtStart ? undefined : from, theirs, mine, { stands: 'mine' });
        // Two uploads crossed, or the row is a version that this device never read. Nobody can tell a change
        // in it from words that somebody has taken back since.
        const isOpen = !sure && !isLaterThere;
        unsure.set(m, unsureOf(m, isOpen ? mergeRow(kind, undefined, merged, m, { stands: 'mine' }).clashes : clashes));
        return sure ? merged : withAll(merged, mine);
      }

      const row = (m ?? t)!;
      const [own, other, otherSongs] = m ? [here, there, songsThere] : [there, here, songsHere];
      // Older code kept its own record of a row that it had put back.
      const deletedAt = own.deleted[id] === undefined ? other.deleted[id] : undefined;
      if (deletedAt === undefined || isBackWithSong(row, deletedAt, otherSongs)) return row;
      const isLater = latest(row.updatedAt) > deletedAt;
      const isChanged = (version: T | undefined) => version !== undefined && changedByPerson(kind, version, row);
      return isChanged(sure) || (isLater && (m !== undefined || !sure)) ? row : [];
    });
  }

  const songs = unite('song', songsOf, [songsHere, songsThere], withoutRuns, (row, other) => ({
    ...row,
    practiceExerciseRuns: all(row.practiceExerciseRuns, other.practiceExerciseRuns),
  }), () => false);
  const stays = byId(songs);
  const performances = unite('performance', performancesOf, [performancesOf(known), performancesOf(file)], (row) => row, (row, other) => ({
    ...row,
    videos: all(row.videos, other.videos),
  }), ({ songId }, deletedAt, { rows, deleted }) => {
    const songDeletedAt = rows.has(songId) ? undefined : deleted[songId];
    return songDeletedAt !== undefined && stays.has(songId) && deletedAt >= songDeletedAt;
  });
  const from = start ?? guesses[0];
  const settings = mergeThreeWay(from && settingsOf(from), settingsOf(known), settingsOf(file), {
    stands: latest(known.exportedAt) > latest(file.exportedAt) ? 'mine' : 'theirs',
  }).merged;
  // Settings have no clock to tell that a guess is too late. So whatever this device has in a list stays.
  const allSettings = start ? settings : mergeThreeWay(undefined, settings, settingsOf(known), { stands: 'mine' }).merged;
  const inBase = <T extends Row>(rows: readonly T[]) => rows.map((row) => (unsure.get(row) as T | undefined) ?? row);
  return {
    base: { ...known, songs: inBase(known.songs), performances: inBase(known.performances) },
    theirs: putTogether(known, file, allSettings, songs, performances),
  };
}

/**
 * Older code let each device keep its own version of a video that both had, with the clock of the later row. So
 * nobody can tell which of two links or names is the later one. `base` gets no value for them: the merge asks.
 */
export function askAboutVideos(start: { base: Library; theirs: Library }, mine: Library, file: Library): typeof start {
  const here = performancesOf(mine).rows;
  const clashes = new Map(
    file.performances.map((row) => {
      const { clashes: all } = mergeRow('performance', undefined, here.get(row.id) ?? row, row, { stands: 'mine' });
      return [row.id, all.filter(({ path }) => path[0] === 'videos')];
    }),
  );
  const withValues = (library: Library, valueOf: (clash: Clash) => unknown): Library => ({
    ...library,
    performances: library.performances.map((row) =>
      (clashes.get(row.id) ?? []).reduce((next, clash) => replaceAt(next, clash.path, valueOf(clash)), row),
    ),
  });
  return { base: withValues(start.base, () => undefined), theirs: withValues(start.theirs, ({ theirs }) => theirs) };
}

/** A clock for a merged row. Older code keeps the copy with the newest one, so a new mix needs a later one. */
function clockOf(row: Row, mine: Row | undefined, theirs: Row | undefined, deletedAt: string): string {
  if (theirs && sameContent(row, theirs) && latest(theirs.updatedAt) > deletedAt) return theirs.updatedAt;
  if (mine && sameContent(row, mine) && latest(mine.updatedAt) > latest(theirs?.updatedAt, deletedAt)) return mine.updatedAt;
  return clockAfter(latest(mine?.updatedAt, theirs?.updatedAt, deletedAt));
}

/** `names` and `more`, each once. Undefined when there are none. */
export function withNames(names: readonly string[] = [], more: readonly string[]): string[] | undefined {
  const all = [...new Set([...names, ...more])];
  return all.length > 0 ? all : undefined;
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
      return unsureOf(start, mergeRow(kind, undefined, start, version, { stands: 'mine' }).clashes);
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
  // A song is back too when another device has logged a performance of it.
  const knownShows = new Set(copies.flatMap((copy) => copy.performances.map(({ id }) => id)));
  const playedSince = new Set(performances.filter(({ id }) => !knownShows.has(id)).map(({ songId }) => songId));
  const isBack = ({ id }: EncoreSong) => playedSince.has(id) && hereSongs.deleted[id] !== undefined && !hereSongs.rows.has(id);
  const kept = [...cameBack, ...songs.filter(isBack)].map((row) => titleOf(row, songById.get('songId' in row ? row.songId : row.id)));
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
