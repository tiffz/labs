import type {
  EncoreMediaLink,
  EncoreMiscResource,
  EncorePerformance,
  EncorePerformanceVideo,
  EncorePracticeExerciseRun,
  EncoreSong,
  EncoreSongAttachment,
  EncoreSongMilestoneProgress,
  EncoreSongOnlyMilestone,
} from '../types';
import type { OpenQuestion } from '../db/encoreDb';
import { NO_VIDEO } from '../utils/performanceVideoModel';
import { sameJson } from '../utils/sameJson';
import { isEmpty, itemsByName, mergeThreeWay, type Clash, type MergeRules } from './mergeThreeWay';

/*
 * What a person types or picks, and what to call it when the app has to ask about it. When two devices
 * disagree about anything else (a clock, an id that the app made, cover art), the later row wins.
 *
 * Each table names every field of its type. So a new field does not compile until somebody decides.
 */

type Name = string | null | NameTable;
/** The names of the fields of a row. A nested table is for the items of a list. */
interface NameTable {
  [field: string]: Name;
}
type EveryField<T> = Record<T extends unknown ? keyof T : never, Name>;

const LINK = {
  id: null,
  source: null,
  spotifyTrackId: null,
  youtubeVideoId: null,
  driveFileId: null,
  encoreShortcutDriveFileId: null,
  label: 'Link name',
  notes: 'Link notes',
  youtubeKind: null,
  isPrimaryReference: null,
  isPrimaryBacking: null,
} satisfies EveryField<EncoreMediaLink>;

const RUN = {
  id: null,
  kind: null,
  status: null,
  startedAt: null,
  updatedAt: null,
  completedAt: null,
  drivePracticeExportGoogleDocId: null,
  pastedLyrics: null,
  lines: { original: 'Lyrics line', rewrite: 'Lyrics in your words' },
  sections: {
    title: 'Lyrics section',
    lines: { original: 'Lyrics line', rewrite: 'Lyrics in your words' },
    narrative: 'Section story',
  },
  answers: 'Exercise answer',
} satisfies EveryField<EncorePracticeExerciseRun>;

const SONG = {
  id: null,
  title: 'Title',
  artist: 'Artist',
  albumArtUrl: null,
  spotifyTrackId: 'Spotify track',
  youtubeVideoId: null,
  referenceLinks: LINK,
  backingLinks: LINK,
  performanceKey: 'Key',
  journalMarkdown: 'Notes',
  lyricsSourceGenius: 'Lyrics',
  practiceExerciseRuns: RUN,
  sheetMusicDriveFileId: null,
  backingTrackDriveFileId: null,
  recordingDriveFileIds: null,
  attachments: {
    kind: null,
    driveFileId: null,
    encoreShortcutDriveFileId: null,
    label: 'File name',
    isPrimaryChart: null,
    notes: 'File notes',
  } satisfies EveryField<EncoreSongAttachment>,
  miscResources: {
    id: null,
    kind: null,
    label: 'Resource name',
    url: 'Resource link',
    notes: 'Resource notes',
    driveFileId: null,
    encoreShortcutDriveFileId: null,
    mimeType: null,
    createdAt: null,
  } satisfies EveryField<EncoreMiscResource>,
  instrumental: 'Instrumental',
  practicing: 'Practicing',
  practiceRemovedAt: null,
  milestoneProgress: { state: 'Milestone', doneAt: null } satisfies EveryField<EncoreSongMilestoneProgress>,
  songOnlyMilestones: {
    id: null,
    label: 'Milestone name',
    state: 'Milestone',
    doneAt: null,
  } satisfies EveryField<EncoreSongOnlyMilestone>,
  tags: 'Tags',
  createdAt: null,
  updatedAt: null,
} satisfies EveryField<EncoreSong>;

const PERFORMANCE = {
  id: null,
  songId: null,
  subjectKind: null,
  date: 'Date',
  venueTag: 'Venue',
  videoShortcutDriveFileId: null,
  videoTargetDriveFileId: null,
  externalVideoUrl: null,
  videos: {
    id: null,
    videoShortcutDriveFileId: null,
    videoTargetDriveFileId: null,
    externalVideoUrl: 'Video link',
    label: 'Video name',
    createdAt: null,
  } satisfies EveryField<EncorePerformanceVideo>,
  primaryVideoId: null,
  notes: 'Notes',
  role: 'Your role',
  accompanimentTags: 'Accompanied by',
  createdAt: null,
  updatedAt: null,
} satisfies EveryField<EncorePerformance>;

type Kind = OpenQuestion['kind'];
const FIELDS: Record<Kind, NameTable> = { song: SONG, performance: PERFORMANCE };

/** The name at the end of `path`: a text for a field that a person fills, a table for a row, a list or an item. */
function nameAt(names: NameTable, [field, item, ...rest]: readonly string[]): Name | undefined {
  if (field === undefined) return names;
  const name = names[field];
  if (item === undefined) return name;
  return typeof name === 'string' ? `${name} ${item.replace('#', '')}` : name && nameAt(name, rest);
}

/** What to call the field at the end of `path` in a question. Without a name, the app does not ask. */
export function askableName(kind: Kind, path: readonly string[]): string | undefined {
  const name = nameAt(FIELDS[kind], path);
  return typeof name === 'string' ? name : undefined;
}

/** True when a person fills what is at the end of `path`: a field, or a whole item of a list. */
export const isByPerson = (kind: Kind, path: readonly string[]): boolean => Boolean(nameAt(FIELDS[kind], path));

function differ(names: NameTable, before: unknown, after: unknown): boolean {
  const [was, is] = [before ?? {}, after ?? {}] as [Record<string, unknown>, Record<string, unknown>];
  return Object.entries(names).some(([field, name]) => {
    const [old, now] = [was[field], is[field]];
    if (name === null || sameJson(old, now) || (isEmpty(old) && isEmpty(now))) return false;
    if (typeof name === 'string') return true;
    const [oldItems, items] = [itemsByName(old, field), itemsByName(now, field)];
    return (
      items.size !== oldItems.size ||
      [...items].some(([id, item]) => !oldItems.has(id) || differ(name, oldItems.get(id), item))
    );
  });
}

/** True when a person changed something in a row, or in the item at `path`. What the app adds does not count. */
export function changedByPerson(kind: Kind, before: unknown, after: unknown, path: readonly string[] = []): boolean {
  const names = nameAt(FIELDS[kind], path);
  return typeof names === 'object' && names !== null ? differ(names, before, after) : true;
}

/** {@link mergeThreeWay} for a song or a performance. */
export function mergeRow<T extends EncoreSong | EncorePerformance>(
  kind: Kind,
  was: T | null | undefined,
  mine: T,
  theirs: T,
  rules: Pick<MergeRules, 'stands' | 'emptyCounts'>,
): { merged: T; clashes: Clash[] } {
  const { merged, clashes } = mergeThreeWay(was, mine, theirs, {
    ...rules,
    counts: (path, before, after) => changedByPerson(kind, before, after, path),
  });
  // The app can make a video from the fields that repeat the main one. So they go with the last video.
  const hadVideos = [was, mine, theirs].some((row) => row && 'videos' in row && row.videos?.length);
  const hasVideos = 'videos' in merged && merged.videos?.length;
  return { merged: hadVideos && !hasVideos ? { ...merged, ...NO_VIDEO } : merged, clashes };
}
