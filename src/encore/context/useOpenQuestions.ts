import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { encoreDb, type OpenQuestion } from '../db/encoreDb';
import { askableName } from '../drive/askable';
import { valueAt } from '../drive/mergeThreeWay';

/** An open question, with what a person needs to answer it. */
export interface ShownQuestion {
  question: OpenQuestion;
  /** The value on this device. The one on Drive is `question.others[0]`. */
  here: unknown;
  /** The song that it is about. */
  title: string;
  /** For a performance, its day. */
  date?: string;
  /** What to call the field that both devices changed. */
  field: string;
}

/** The place that a question is about, as one text. */
export const placeOf = ({ kind, rowId, path }: OpenQuestion): string => JSON.stringify([kind, rowId, ...path]);

async function show(question: OpenQuestion): Promise<ShownQuestion | []> {
  const { kind, rowId, path } = question;
  const field = askableName(kind, path) ?? '';
  if (kind === 'song') {
    const song = await encoreDb.songs.get(rowId);
    if (!song) return [];
    const template = path[0] === 'milestoneProgress' ? (await encoreDb.repertoireExtras.get('default'))?.milestoneTemplate : undefined;
    const milestone = (template ?? song.songOnlyMilestones)?.find(({ id }) => id === path[1]);
    return { question, here: valueAt(song, path), title: song.title, field: milestone ? `${field}: ${milestone.label}` : field };
  }
  const performance = await encoreDb.performances.get(rowId);
  if (!performance) return [];
  const { songId, subjectKind, date } = performance;
  const played = await (subjectKind === 'original' ? encoreDb.originals : encoreDb.songs).get(songId);
  return { question, here: valueAt(performance, path), title: played?.title ?? 'Unknown song', date, field };
}

/** The open questions. They live in the database, so an answer in another tab closes them here too. */
export function useOpenQuestions(): ShownQuestion[] {
  // As text, so that an edit which changes no question redraws nothing. A live query must not write, and
  // `getLibraryState` can.
  const asText = useLiveQuery(
    async () => {
      const questions = (await encoreDb.libraryState.get('default'))?.questions ?? [];
      return JSON.stringify((await Promise.all(questions.map(show))).flat());
    },
    [],
    '[]',
  );
  return useMemo(() => JSON.parse(asText) as ShownQuestion[], [asText]);
}
