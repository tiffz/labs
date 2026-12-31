import type { Change, Kinds, View } from '../../../shared/drive/test/deviceHistories';
import type { RepertoireExtrasRow } from '../../db/encoreDb';
import { syncSongLegacyMediaIds } from '../../repertoire/songMediaLinks';
import type { EncoreCharacterNineQuestionsExerciseRun, EncorePerformance, EncoreSong } from '../../types';
import { syncPerformanceLegacyVideoFields } from '../../utils/performanceVideoModel';

/*
 * Encore's library as the history player sees it: texts at places like `song:1/show:4/notes`. A thing's
 * own part of its place is its id, so `song:1` is the song with that id.
 */

export const ENCORE_KINDS: Kinds = {
  '': { texts: ['name'], holds: ['song', 'venue'] },
  song: { texts: ['title', 'notes'], holds: ['show', 'show', 'tag', 'link', 'exercise'] },
  show: { texts: ['notes'], holds: ['video'] },
  video: { texts: ['label'], holds: [] },
  link: { texts: ['label'], holds: [] },
  // The app shows one exercise of each kind, so nobody starts a second one.
  exercise: { texts: ['answer 1', 'answer 2'], holds: [], single: true },
  tag: { texts: [], holds: [] },
  venue: { texts: [], holds: [] },
};

type Settings = Partial<Pick<RepertoireExtrasRow, 'ownerDisplayName' | 'venueCatalog'>>;
type Library = { songs: EncoreSong[]; performances: EncorePerformance[]; settings: Settings };

export function viewOf({ songs, performances, settings }: Library): View {
  const view = new Map<string, string>();
  const text = (place: string, value: string | undefined) => void (value && view.set(place, value));
  const thing = (place: string) => text(place, place.split('/').at(-1));

  text('name', settings.ownerDisplayName);
  for (const venue of settings.venueCatalog ?? []) thing(venue);
  for (const song of songs) {
    thing(song.id);
    text(`${song.id}/title`, song.title);
    text(`${song.id}/notes`, song.journalMarkdown);
    for (const tag of song.tags ?? []) thing(`${song.id}/${tag}`);
    for (const link of song.referenceLinks ?? []) {
      thing(`${song.id}/${link.id}`);
      text(`${song.id}/${link.id}/label`, link.label);
    }
    for (const run of song.practiceExerciseRuns ?? []) {
      thing(`${song.id}/${run.id}`);
      if (run.kind === 'characterNineQuestions') {
        run.answers.forEach((answer, i) => text(`${song.id}/${run.id}/answer ${i + 1}`, answer));
      }
    }
  }
  for (const show of performances) {
    const place = `${show.songId}/${show.id}`;
    thing(place);
    text(`${place}/notes`, show.notes);
    for (const video of show.videos ?? []) {
      thing(`${place}/${video.id}`);
      text(`${place}/${video.id}/label`, video.label);
    }
  }
  return view;
}

/** Put `change` in the item of `list` with this id. A new item goes last. */
function inList<T extends { id: string }>(list: T[] | undefined, id: string, change: Change, isItem: boolean, make: () => T, edit: (item: T) => T): T[] {
  const items = list ?? [];
  if (!isItem) return items.map((item) => (item.id === id ? edit(item) : item));
  return change.do === 'add' ? [...items, make()] : items.filter((item) => item.id !== id);
}

const textOf = (change: Change) => ('text' in change ? change.text : '');

export function changeSong(song: EncoreSong, change: Change): EncoreSong {
  const now = new Date().toISOString();
  const [, part = '', inside] = change.place.split('/');
  const [text, whole] = [textOf(change), inside === undefined];
  if (part === 'title') return { ...song, title: text };
  if (part === 'notes') return { ...song, journalMarkdown: text };
  if (part.startsWith('tag:')) {
    const others = (song.tags ?? []).filter((tag) => tag !== part);
    return { ...song, tags: change.do === 'add' ? [...others, part] : others };
  }
  if (part.startsWith('link:')) {
    const referenceLinks = inList(
      song.referenceLinks,
      part,
      change,
      whole,
      () => ({ id: part, source: 'youtube' as const, youtubeVideoId: part.replace(/\W/g, '').padStart(11, 'x'), label: text }),
      (link) => ({ ...link, label: text }),
    );
    // The app forgets the mirrored id with the last link.
    return syncSongLegacyMediaIds({ ...song, referenceLinks, ...(referenceLinks.length ? {} : { youtubeVideoId: undefined }) });
  }
  const answers = (run: EncoreCharacterNineQuestionsExerciseRun, n: number) =>
    run.answers.map((answer, i) => (i === n ? text : answer));
  return {
    ...song,
    practiceExerciseRuns: inList(
      song.practiceExerciseRuns,
      part,
      change,
      whole,
      () => {
        const empty = { id: part, kind: 'characterNineQuestions' as const, status: 'draft' as const, startedAt: now, updatedAt: now };
        return { ...empty, answers: [text, ...Array<string>(8).fill('')] };
      },
      (run) =>
        run.kind === 'characterNineQuestions'
          ? { ...run, updatedAt: now, answers: answers(run, Number(inside?.replace('answer ', '')) - 1) }
          : run,
    ),
  };
}

export function changeShow(show: EncorePerformance, change: Change): EncorePerformance {
  const [, , part = '', inside] = change.place.split('/');
  if (part === 'notes') return { ...show, notes: textOf(change) };
  const now = new Date().toISOString();
  return syncPerformanceLegacyVideoFields({
    ...show,
    // The app forgets the mirrored fields with the last video.
    ...{ videoTargetDriveFileId: undefined, videoShortcutDriveFileId: undefined, externalVideoUrl: undefined },
    videos: inList(
      show.videos,
      part,
      change,
      inside === undefined,
      () => ({ id: part, externalVideoUrl: `https://example.com/${part}`, label: textOf(change), createdAt: now }),
      (video) => ({ ...video, label: textOf(change) }),
    ),
  });
}

export function changeSettings(settings: Settings, change: Change): Settings {
  if (change.place === 'name') return { ownerDisplayName: textOf(change) };
  const others = (settings.venueCatalog ?? []).filter((venue) => venue !== change.place);
  return { venueCatalog: change.do === 'add' ? [...others, change.place] : others };
}
