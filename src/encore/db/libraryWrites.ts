import type { Table } from 'dexie';
import { changedByPerson, isByPerson, mergeRow } from '../drive/askable';
import { mergeThreeWay, pathIn, replaceAt, valueAt, type Clash } from '../drive/mergeThreeWay';
import { askAbout, settle } from '../drive/openQuestions';
import { performancesWith, titleOf, versionsOf, type Library } from '../drive/repertoireLibraryMerge';
import { isShardedSyncEnabled } from '../drive/repertoireSharded';
import {
  buildWireFromTables,
  defaultRepertoireExtrasRow,
  parseRepertoireWire,
  repertoireExtrasFromWire,
  serializeRepertoireWire,
} from '../drive/repertoireWire';
import type { EncorePerformance, EncoreSong } from '../types';
import { sameJson } from '../utils/sameJson';
import {
  encoreDb,
  getLibraryState,
  markDirtyRows,
  type LibraryStateRow,
  type OpenQuestion,
  type RepertoireExtrasRow,
} from './encoreDb';
import { clockAfter, latest } from './rowClock';

/*
 * Every change to the library goes through here. A change says what the row was like when the screen, or
 * the job, started from it. Only the difference is written, over the row as it is now, so that nobody
 * puts old values back over somebody else's.
 *
 * The rows, their delete records and what is open about them change in one transaction: a sync in
 * another tab never sees one without the others.
 */

/** A row before and after a change. `null` where there is none: before a new row, after a deleted one. */
export interface RowStep<T> {
  from: T | null;
  to: T | null;
}
export interface LibrarySteps {
  songs?: RowStep<EncoreSong>[];
  performances?: RowStep<EncorePerformance>[];
}

/** Undo and redo return what they had to leave alone, because somebody has changed it since: its title. */
export interface LibraryWrite {
  /** False when the library already was as asked. Then there is nothing to send and nothing to undo. */
  isChange: boolean;
  undo: () => Promise<string[]>;
  redo: () => Promise<string[]>;
}

/** Run `run` as one step: nothing in this tab or another can change the library in the middle of it. */
export function inLibraryTransaction<T>(run: () => Promise<T>): Promise<T> {
  const { songs, performances, repertoireExtras, dirtySync, syncMeta, libraryState, driveCopies } = encoreDb;
  return encoreDb.transaction(
    'rw',
    [songs, performances, repertoireExtras, dirtySync, syncMeta, libraryState, driveCopies],
    run,
  );
}

/** This device's library as it would read back from the file, so that only real changes look like one. */
export async function readLibrary(): Promise<Library> {
  const extras = (await encoreDb.repertoireExtras.get('default')) ?? defaultRepertoireExtrasRow('');
  const rows = [await encoreDb.songs.toArray(), await encoreDb.performances.toArray()] as const;
  return parseRepertoireWire(serializeRepertoireWire(buildWireFromTables(...rows, extras)));
}

/** Save the outcome of a merge: what differs between two versions of this device's library. */
export async function writeLibrary(before: Library, after: Library): Promise<void> {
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

export async function readCopy(id: string | undefined): Promise<Library | undefined> {
  const copy = id === undefined ? undefined : await encoreDb.driveCopies.get(id);
  return copy && parseRepertoireWire(copy.text);
}

/** The versions of the library that this device sent or read, oldest first. */
export async function readCopies({ copies }: LibraryStateRow): Promise<Library[]> {
  return (await Promise.all(copies.map(({ id }) => readCopy(id)))).flatMap((library) => library ?? []);
}

type Kind = OpenQuestion['kind'];
type Row = EncoreSong | EncorePerformance;

const goesAway = <T extends Row>(steps: RowStep<T>[] = []) => steps.flatMap(({ from, to }) => (from && !to ? from.id : []));

/** Take `steps`, and return the steps that take them back. An undo leaves alone what has changed since. */
function takeSteps(steps: LibrarySteps, isUndo: boolean) {
  return inLibraryTransaction(async () => {
    const settings = (await encoreDb.repertoireExtras.get('default')) ?? defaultRepertoireExtrasRow('');
    const state = await getLibraryState();
    const records = { song: { ...settings.deletedSongIds }, performance: { ...settings.deletedPerformanceIds } };
    const clearedRuns = new Set(settings.deletedExerciseRunIds);
    const kept: Row[] = [];
    const changes: { kind: Kind; rowId: string; op: 'upsert' | 'delete' }[] = [];
    let copies: Library[] | undefined;
    const versions = async <T extends Row>(kind: Kind, id: string) => versionsOf<T>((copies ??= await readCopies(state)), kind, id);

    // A song takes its performances with it, at one time. A merge knows by that time that they went together.
    const goneSongs = goesAway(steps.songs);
    const ofGoneSongs = await encoreDb.performances.where('songId').anyOf(isUndo ? [] : goneSongs).toArray();
    const performanceSteps: RowStep<EncorePerformance>[] = [
      ...(steps.performances ?? []),
      ...ofGoneSongs.map((from) => ({ from, to: null })),
    ];
    const goingRows = [
      ...(await encoreDb.songs.bulkGet(goneSongs)),
      ...(await encoreDb.performances.bulkGet(goesAway(performanceSteps))),
    ];
    const deletedAt = clockAfter(latest(...goingRows.map((row) => row?.updatedAt)));

    async function takeRows<T extends Row>(kind: Kind, table: Table<T, string>, rowSteps: RowStep<T>[], needed: Set<string>) {
      const rows = new Map<string, T>();
      for (const row of await table.bulkGet(rowSteps.map(({ from, to }) => (to ?? from)!.id))) if (row) rows.set(row.id, row);
      const put = new Map<string, T>();
      const back: RowStep<T>[] = [];
      for (const { from, to } of rowSteps) {
        const { id } = (to ?? from)!;
        const now = rows.get(id);
        const [open, elsewhere] = [true, false].map((ofRow) =>
          state.questions.filter((question) => (question.kind === kind && question.rowId === id) === ofRow),
        ) as [OpenQuestion[], OpenQuestion[]];

        if (!to) {
          if (now && isUndo && (needed.has(id) || open.length > 0 || changedByPerson(kind, from, now))) kept.push(now);
          else if (now) {
            rows.delete(id);
            put.delete(id);
            records[kind][id] = deletedAt;
            state.questions = elsewhere;
            changes.push({ kind, rowId: id, op: 'delete' });
            back.push({ from: null, to: now });
          }
          continue;
        }
        if (from && !now) {
          // Somebody has deleted the row. Only a change that a person made meanwhile brings it back.
          if (isUndo) kept.push(to);
          if (isUndo || !changedByPerson(kind, from, to)) continue;
        }
        // A row that is gone was changed before it went, maybe. One that is back after a delete lacks what only
        // the deleted one had, and the oldest version is the one that both started from.
        const last = from && !now ? (await versions<T>(kind, id)).at(-1) : undefined;
        const there = now ?? (last && latest(last.updatedAt) > latest(from?.updatedAt) ? last : undefined);
        const was = from ?? (isUndo && now ? (await versions<T>(kind, id))[0] : null);
        const { merged, clashes }: { merged: T; clashes: Clash[] } = there
          ? mergeRow(kind, was, to, there, { stands: isUndo ? 'theirs' : 'mine', emptyCounts: isUndo && from !== null })
          : { merged: to, clashes: [] };
        // A clash in a clock, or in an id that the app made, is nobody's change.
        if (isUndo && clashes.some(({ path }) => isByPerson(kind, path))) kept.push(merged);
        const moved = open.flatMap((question) => {
          const path = pathIn(now, merged, question.path);
          return path ? { ...question, path } : [];
        });
        const { row, questions } = settle(
          merged,
          isUndo ? moved : askAbout({ kind, rowId: id }, moved, clashes, (clash, others) => [...others, clash.theirs]),
        );
        const isSame = now && sameJson({ ...row, updatedAt: '' }, { ...now, updatedAt: '' });
        if (isSame && sameJson(questions, open)) continue;
        const next = { ...row, updatedAt: clockAfter(latest(there?.updatedAt, records[kind][id])) };
        rows.set(id, next);
        put.set(id, next);
        delete records[kind][id];
        for (const run of runsIn(there)) clearedRuns.add(run.id);
        for (const run of runsIn(next)) clearedRuns.delete(run.id);
        state.questions = [...elsewhere, ...questions];
        changes.push({ kind, rowId: id, op: 'upsert' });
        back.push({ from: next, to: now ?? null });
      }
      await table.bulkPut([...put.values()]);
      await table.bulkDelete(back.flatMap(({ from, to }) => (!from && to && !rows.has(to.id) ? to.id : [])));
      return { back, stored: rowSteps.flatMap(({ to }) => (to ? (rows.get(to.id) ?? to) : [])) };
    }

    // A song that somebody has deleted meanwhile comes back when a person types in it or logs a performance
    // of it. The performances that went with it come back too. An undo is older than the delete, so it leaves
    // all of them alone.
    const isGone = async (songId: string) => records.song[songId] !== undefined && !(await encoreDb.songs.get(songId));
    const songSteps = [...(steps.songs ?? [])];
    const performancesToTake: typeof performanceSteps = [];
    const songsBack: string[] = [];
    for (const { from, to } of isUndo ? [] : songSteps) {
      if (from && to && changedByPerson('song', from, to) && (await isGone(to.id))) songsBack.push(to.id);
    }
    for (const step of performanceSteps) {
      const { songId } = step.to ?? step.from!;
      const isAlone = step.to && !songSteps.some(({ to }) => to?.id === songId) && (await isGone(songId));
      const song = isAlone && !isUndo && (await versions<EncoreSong>('song', songId)).at(-1);
      if (song) {
        songSteps.push({ from: null, to: song });
        songsBack.push(songId);
      }
      if (isAlone && isUndo) kept.push(step.to!);
      else performancesToTake.push(step);
    }
    for (const songId of songsBack) {
      for (const to of performancesWith((copies ??= await readCopies(state)), songId)) {
        const wentWithIt = (records.performance[to.id] ?? '') >= records.song[songId]!;
        if (wentWithIt && !performancesToTake.some((step) => step.to?.id === to.id)) performancesToTake.push({ from: null, to });
      }
    }

    const performances = await takeRows('performance', encoreDb.performances, performancesToTake, new Set());
    const played = await encoreDb.performances.where('songId').anyOf(goneSongs).toArray();
    const songs = await takeRows('song', encoreDb.songs, songSteps, new Set(played.map((row) => row.songId)));

    if (changes.length > 0) {
      await encoreDb.repertoireExtras.put({
        ...settings,
        deletedSongIds: records.song,
        deletedPerformanceIds: records.performance,
        deletedExerciseRunIds: [...clearedRuns],
      });
      await encoreDb.libraryState.put({ ...state, edits: state.edits + 1 });
      if (isShardedSyncEnabled()) await markDirtyRows(changes);
    }
    const titles = await Promise.all(
      kept.map(async (row) => titleOf(row, await encoreDb.songs.get('songId' in row ? row.songId : row.id))),
    );
    return {
      back: { songs: songs.back, performances: performances.back },
      kept: titles,
      songs: songs.stored,
      performances: performances.stored,
    };
  });
}

const runsIn = (row: Row | undefined) => (row && 'practiceExerciseRuns' in row && row.practiceExerciseRuns) || [];

/** Undo and redo of a change. Each is the way back from what the last one did. */
function backAndForth<Steps>(back: Steps, take: (steps: Steps) => Promise<{ back: Steps; kept: string[] }>) {
  let next = back;
  const swap = async () => {
    const { back: way, kept } = await take(next);
    next = way;
    return [...new Set(kept)];
  };
  return { undo: swap, redo: swap };
}

/** Returns the rows as they are stored now, with what others have changed meanwhile. */
export async function saveLibraryRows(
  steps: LibrarySteps,
): Promise<LibraryWrite & { songs: EncoreSong[]; performances: EncorePerformance[] }> {
  const { back, songs, performances } = await takeSteps(steps, false);
  const isChange = back.songs.length + back.performances.length > 0;
  return { isChange, songs, performances, ...backAndForth(back, (next) => takeSteps(next, true)) };
}

/** Deleting a song deletes its performances too. */
export function deleteLibraryRows(ids: { songIds?: string[]; performanceIds?: string[] }): Promise<LibraryWrite> {
  return inLibraryTransaction(async () => {
    const rowsOf = async <T,>(table: Table<T, string>, rowIds: string[] = []) =>
      (await table.bulkGet(rowIds)).flatMap((from) => (from ? { from, to: null } : []));
    return saveLibraryRows({
      songs: await rowsOf(encoreDb.songs, ids.songIds),
      performances: await rowsOf(encoreDb.performances, ids.performanceIds),
    });
  });
}

/** Save what a job in the background found out. A row that somebody has deleted meanwhile stays deleted. */
export function updateLibraryRows({ songs, performances }: LibrarySteps): Promise<void> {
  const stillHere = async <T extends Row>(table: Table<T, string>, steps: RowStep<T>[] = []) => {
    const rows = await table.bulkGet(steps.map(({ to }) => to!.id));
    return steps.filter((_step, i) => rows[i]);
  };
  return inLibraryTransaction(async () => {
    await saveLibraryRows({
      songs: await stillHere(encoreDb.songs, songs),
      performances: await stillHere(encoreDb.performances, performances),
    });
  });
}

/** What somebody decided about a question. `here` is the value of this device that the screen showed. */
export interface QuestionAnswer {
  question: OpenQuestion;
  here: unknown;
  keep: 'here' | 'drive';
}

/**
 * Do what somebody decided. An answer holds for the two values that the screen showed. False when one of
 * them has changed since: then that question stays open, with the new value.
 */
export function answerQuestions(answers: readonly QuestionAnswer[]): Promise<boolean> {
  return inLibraryTransaction(async () => {
    const state = await getLibraryState();
    let holdAll = true;
    for (const { question: shown, here, keep } of answers) {
      const { kind, rowId, path } = shown;
      const at = state.questions.findIndex((open) => sameJson([open.kind, open.rowId, open.path], [kind, rowId, path]));
      const table: Table<Row, string> = kind === 'song' ? encoreDb.songs : encoreDb.performances;
      const [question, row] = [state.questions[at], await table.get(rowId)];
      // Gone when both sides came to say the same.
      if (!question || !row) continue;
      if (!sameJson(question.others[0], shown.others[0]) || !sameJson(valueAt(row, path), here)) {
        holdAll = false;
        continue;
      }
      const answered = keep === 'drive' ? replaceAt(row, path, question.others[0]) : row;
      const next = settle(answered, [{ ...question, others: question.others.slice(1) }]);
      state.questions.splice(at, 1, ...next.questions);
      await table.put({ ...next.row, updatedAt: clockAfter(row.updatedAt) });
    }
    await encoreDb.libraryState.put({ ...state, edits: state.edits + 1 });
    return holdAll;
  });
}

export type RepertoireSettings = Partial<
  Omit<
    RepertoireExtrasRow,
    'id' | 'updatedAt' | 'deletedSongIds' | 'deletedPerformanceIds' | 'deletedOriginalIds' | 'deletedExerciseRunIds'
  >
>;
type SettingsStep = { from: RepertoireSettings; to: RepertoireSettings };

function takeSettingsStep({ from, to }: SettingsStep, isUndo: boolean): Promise<{ back: SettingsStep; kept: string[] }> {
  return inLibraryTransaction(async () => {
    const current = (await encoreDb.repertoireExtras.get('default')) ?? defaultRepertoireExtrasRow('');
    const keys = Object.keys(to) as (keyof RepertoireSettings)[];
    const only = (settings: RepertoireSettings): RepertoireSettings => Object.fromEntries(keys.map((key) => [key, settings[key]]));
    const before = only(current);
    const { merged, clashes } = mergeThreeWay(only(from), only(to), before, {
      stands: isUndo ? 'theirs' : 'mine',
      emptyCounts: isUndo,
    });
    const after = only(merged);
    if (!sameJson(after, before)) {
      await encoreDb.repertoireExtras.put({ ...current, ...after, updatedAt: clockAfter(current.updatedAt) });
      const state = await getLibraryState();
      await encoreDb.libraryState.put({ ...state, edits: state.edits + 1 });
      if (isShardedSyncEnabled()) await markDirtyRows([{ kind: 'extras', rowId: 'default' }]);
    }
    return { back: { from: after, to: before }, kept: clashes.length > 0 ? ['your settings'] : [] };
  });
}

/** Change the settings named in `to`. `from` is what the screen showed. */
export async function saveRepertoireSettings(from: RepertoireSettings, to: RepertoireSettings): Promise<LibraryWrite> {
  const { back } = await takeSettingsStep({ from, to }, false);
  return { isChange: !sameJson(back.from, back.to), ...backAndForth(back, (step) => takeSettingsStep(step, true)) };
}
